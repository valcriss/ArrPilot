import argparse
import contextlib
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
BUILDER = ROOT / "docker/build-private-read-kit.py"
REVISION = "a3" * 20


class PrivateReadKit(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.work = Path(workspace.name)

    def package(self, name, revision=REVISION):
        return subprocess.run(
            [sys.executable, str(BUILDER), name, "--revision", revision],
            cwd=self.work, capture_output=True, timeout=5,
        )

    def test_exact_reproducible_kit_from_outside_checkout(self):
        (self.work / ".env").write_text("UNRELATED_SECRET=not-for-kit\n")
        self.assertEqual(self.package("one.zip").returncode, 0)
        self.assertEqual(self.package("two.zip").returncode, 0)
        first = self.work / "one.zip"
        self.assertEqual(first.read_bytes(), (self.work / "two.zip").read_bytes())
        sources = {
            ".env.example": "docker/installation-rehearsal.env.example",
            "arrpilot-local.py": "docker/private-read-kit/arrpilot-local.py",
            "arrpilot-mcp-check.py": "docker/private-read-kit/arrpilot-mcp-check.py",
            "README.md": "docker/private-read-kit/README.md",
            "docker-compose.yml": "docker/installation-rehearsal.compose.yml",
            "private-read.compose.yaml": "docker/private-read.compose.yaml",
        }
        with ZipFile(first) as kit:
            self.assertEqual(kit.namelist(), sorted([*sources, "REVISION", "SHA256SUMS"]))
            for entry, source in sources.items():
                self.assertEqual(kit.read(entry), (ROOT / source).read_bytes())
            self.assertEqual(kit.read("REVISION").decode(), REVISION + "\n")
            checksums = {}
            for line in kit.read("SHA256SUMS").decode().splitlines():
                digest, entry = line.split("  ", 1)
                self.assertNotIn(entry, checksums)
                checksums[entry] = digest
            self.assertEqual(set(checksums), {*sources, "REVISION"})
            for entry, digest in checksums.items():
                self.assertEqual(hashlib.sha256(kit.read(entry)).hexdigest(), digest)
            self.assertNotIn(b"UNRELATED_SECRET", first.read_bytes())

    def test_documented_first_read_commands_match_extracted_kit(self):
        result = self.package("kit.zip")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.extract("kit.zip", "received").returncode, 0)
        received = self.work / "received"
        guide = (received / "README.md").read_text()
        commands = [shlex.split(line) for line in guide.splitlines()
                    if line.startswith("python3 arrpilot-local.py review-first-reads ")]
        prefix = ["python3", "arrpilot-local.py", "review-first-reads"]
        cases = [
            (["--sonarr", "sonarr.json", "--radarr", "radarr.json"], None),
            (["--sonarr", "sonarr.json"], "radarr"),
            (["--radarr", "radarr.json"], "sonarr"),
        ]
        self.assertEqual(commands, [prefix + args for args, _ in cases])
        for kind in ("sonarr", "radarr"):
            (received / f"{kind}.json").write_text(json.dumps({
                "mode": "catalogue", "state": "observed", "page": 1,
                "rowCount": 0, "hasNextPage": False, "sourceKind": kind,
            }))
        for args, missing in cases:
            with self.subTest(missing=missing):
                result = subprocess.run(
                    [sys.executable, *prefix[1:], *args], cwd=received,
                    env={"PATH": ""}, capture_output=True, timeout=5,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                summary = json.loads(result.stdout)
                self.assertEqual(summary.get("nextRead"), missing)
                for kind in ("sonarr", "radarr"):
                    expected = ({"state": "not-supplied"} if kind == missing else
                                {"state": "observed", "rowCount": 0, "hasNextPage": False})
                    self.assertEqual(summary["sources"][kind], expected)

    def test_review_compares_current_extracted_directory_to_receiver(self):
        older_revision = "b2" * 20
        for archive, directory, revision in (
            ("current.zip", "current", REVISION), ("older.zip", "older", older_revision),
        ):
            self.assertEqual(self.package(archive, revision).returncode, 0)
            self.assertEqual(self.extract(archive, directory, revision).returncode, 0)
        receiver = self.work / "private-receiver.json"
        receiver.write_text(json.dumps({
            "status": "private-kit-preflight-passed", "platform": "linux/arm64",
            "revision": REVISION, "next": "resume-extracted",
        }))

        def run(directory, *args):
            return subprocess.run(
                [sys.executable, str(self.work / directory / "arrpilot-local.py"),
                 "review-first-reads", "--check-local-kit", *args],
                cwd=self.work / "older", env={"PATH": ""}, capture_output=True, timeout=5,
            )

        missing = run("current")
        self.assertEqual(missing.returncode, 2)
        self.assertEqual(missing.stdout, b"")
        for directory, status, next_check in (
            ("current", "matches", "verify-transferred-kit-resume"),
            ("older", "mismatch", "verify-local-kit-revision"),
        ):
            with self.subTest(directory=directory):
                result = run(directory, "--transfer", str(receiver))
                self.assertEqual(result.returncode, 0, result.stderr)
                summary = json.loads(result.stdout)
                self.assertEqual(summary["nextCheck"], next_check)
                self.assertEqual(summary["localKitComparison"], {
                    "files": "match-local-manifest", "transferRevision": status,
                })
                self.assertIn("same-installation", summary["notChecked"])
                self.assertNotIn(REVISION.encode(), result.stdout)
                self.assertNotIn(older_revision.encode(), result.stdout)
        (self.work / "current" / "README.md").write_text("modified")
        edited = run("current", "--transfer", str(receiver))
        self.assertEqual(edited.returncode, 2)
        self.assertEqual(edited.stdout, b"")
        self.assertNotIn(str(self.work).encode(), edited.stderr)

    def test_review_compares_producer_and_receiver_before_installation(self):
        self.assertEqual(self.package("kit.zip").returncode, 0)
        self.assertEqual(self.extract("kit.zip", "received").returncode, 0)
        producer = self.work / "private-producer.json"
        transfer = self.work / "private-receiver.json"
        receipt = {"status": "producer-preflight-only", "platform": "linux/arm64",
                   "revision": REVISION, "built": False, "exported": False}
        producer.write_text(json.dumps(receipt))

        def run(*extra):
            return subprocess.run(
                [sys.executable, str(self.work / "received/arrpilot-local.py"),
                 "review-first-reads", "--producer", str(producer), *extra],
                cwd=self.work, env={"PATH": ""}, capture_output=True, timeout=5,
            )

        result = run()
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual(summary["nextCheck"], "prepare-private-export")
        self.assertEqual(summary["producer"], {"platform": "linux/arm64", "state": "preflight-only"})
        self.assertEqual(set(v["state"] for v in summary["sources"].values()), {"not-supplied"})
        receiver = {"status": "private-kit-preflight-passed", "platform": receipt["platform"],
                    "revision": REVISION, "next": "destination-occupied"}
        for platform, revision, mismatches in (
            ("linux/arm64", REVISION, []),
            ("linux/amd64", REVISION, ["platform"]),
            ("linux/arm64", "e" * 40, ["revision"]),
            ("linux/amd64", "e" * 40, ["revision", "platform"]),
        ):
            with self.subTest(platform=platform, mismatches=mismatches):
                transfer.write_text(json.dumps(dict(receiver, platform=platform, revision=revision)))
                result = run("--transfer", str(transfer))
                self.assertEqual(result.returncode, 0, result.stderr)
                summary = json.loads(result.stdout)
                self.assertEqual(summary["handoffComparison"], {
                    "state": "mismatch" if mismatches else "matching-metadata-only",
                    "mismatches": mismatches,
                })
                self.assertEqual(summary["nextCheck"], "verify-producer-and-transfer-metadata"
                                 if mismatches else "inspect-transfer-destination")
                self.assertNotIn(revision.encode(), result.stdout)
                self.assertNotIn(REVISION.encode(), result.stdout)
                self.assertNotIn(str(transfer).encode(), result.stdout)

        for bad in (dict(receipt, exported=True), dict(receipt, built=0),
                    dict(receipt, destination="/private/path"), dict(receipt, revision="bad")):
            producer.write_text(json.dumps(bad))
            result = run()
            self.assertEqual(result.returncode, 2)
            self.assertEqual(result.stdout, b"")
            self.assertIn(b"--check-export", result.stderr)
            self.assertNotIn(b"/private/path", result.stderr)

    def test_review_first_reads_works_from_extracted_kit_without_docker(self):
        self.assertEqual(self.package("kit.zip").returncode, 0)
        self.assertEqual(self.extract("kit.zip", "received").returncode, 0)
        sonarr = self.work / "private-sonarr.json"
        radarr = self.work / "private-radarr.json"
        def summary(kind, rows=0, more=False):
            return {"mode": "catalogue", "state": "observed", "page": 1,
                    "rowCount": rows, "hasNextPage": more, "sourceKind": kind}

        sonarr.write_text(json.dumps(summary("sonarr", 20, True)))
        good_radarr = summary("radarr")
        radarr.write_text(json.dumps(good_radarr))
        def run_review(*flags):
            return subprocess.run(
                [sys.executable, str(self.work / "received/arrpilot-local.py"),
                 "review-first-reads", *flags],
                cwd=self.work, env={"PATH": ""}, capture_output=True, timeout=5,
            )

        def review(*extra):
            return run_review("--sonarr", str(sonarr), "--radarr", str(radarr), *extra)

        valid = review()
        self.assertEqual(valid.returncode, 0, valid.stderr)
        report = json.loads(valid.stdout)
        self.assertEqual(report, {
            "schemaVersion": 1, "mode": "first-read-review",
            "evidence": "supplied-summaries-only",
            "sources": {"sonarr": {"state": "observed", "rowCount": 20, "hasNextPage": True},
                        "radarr": {"state": "observed", "rowCount": 0, "hasNextPage": False}},
            "notChecked": ["same-installation", "web", "denied-source", "docker-desktop", "external-clients"],
        })
        for have, absent, path in (("sonarr", "radarr", sonarr), ("radarr", "sonarr", radarr)):
            partial = run_review("--" + have, str(path))
            self.assertEqual(partial.returncode, 0, partial.stderr)
            expected = dict(report, sources={have: report["sources"][have],
                                             absent: {"state": "not-supplied"}}, nextRead=absent)
            self.assertEqual(json.loads(partial.stdout), expected)
        missing = run_review()
        self.assertEqual(missing.returncode, 2)
        self.assertEqual(missing.stdout, b"")
        transfer = self.work / "private-transfer.json"
        transfer_receipt = {"status": "private-kit-preflight-passed", "platform": "linux/arm64",
                            "revision": REVISION, "next": "destination-occupied"}
        transfer.write_text(json.dumps(transfer_receipt))
        transferred = run_review("--sonarr", str(sonarr), "--transfer", transfer.name)
        self.assertEqual(transferred.returncode, 0, transferred.stderr)
        self.assertEqual(json.loads(transferred.stdout)["transfer"], {
            "platform": "linux/arm64", "next": "destination-occupied",
        })
        self.assertNotIn(REVISION.encode(), transferred.stdout)
        before_reads = dict(report, stage="before-source-reads", sources={
            "sonarr": {"state": "not-supplied"}, "radarr": {"state": "not-supplied"},
        })
        only_transfer = run_review("--transfer", transfer.name)
        self.assertEqual(only_transfer.returncode, 0, only_transfer.stderr)
        self.assertEqual(json.loads(only_transfer.stdout), dict(before_reads,
            nextCheck="inspect-transfer-destination",
            transfer={"platform": "linux/arm64", "next": "destination-occupied"}))
        self.assertNotIn(REVISION.encode(), only_transfer.stdout)
        for state, check in (
            ("receive-new", "verify-transfer-reception"),
            ("resume-extracted", "verify-transferred-kit-resume"),
            (None, "collect-installation-status"),
        ):
            receipt = dict(transfer_receipt)
            if state is None:
                del receipt["next"]
            else:
                receipt["next"] = state
            transfer.write_text(json.dumps(receipt))
            with self.subTest(transfer=state):
                result = run_review("--transfer", transfer.name)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout)["nextCheck"], check)
        for bad in (dict(transfer_receipt, destination="private"),
                    dict(transfer_receipt, next=None), dict(transfer_receipt, platform="Linux"),
                    dict(transfer_receipt, revision="private")):
            transfer.write_text(json.dumps(bad))
            refused_transfer = run_review("--transfer", transfer.name)
            self.assertEqual(refused_transfer.returncode, 2)
            self.assertEqual(refused_transfer.stdout, b"")
            self.assertNotIn(b"private-transfer", refused_transfer.stderr)
        installation = self.work / "private-installation.json"
        status = {
            "schemaVersion": 1, "architecture": "amd64", "kit": "verified",
            "images": "verified", "compose": "verified", "volume": "recognized",
            "container": "running", "next": "use-active-session",
            "files": {"key": "format-verified", "approvals": "not-supplied", "ca": "not-supplied"},
            "notChecked": ["mounts", "account", "second-factor", "approvals-active", "source-read"],
        }
        installation.write_text(json.dumps(status))
        joined = review("--installation", installation.name)
        self.assertEqual(joined.returncode, 0, joined.stderr)
        self.assertEqual(json.loads(joined.stdout), dict(report, installation={
            "architecture": "amd64", "volume": "recognized", "container": "running",
            "next": "use-active-session",
        }))
        for volume, container, next_step, check in (
            ("missing", "not-running", "initialize-new-trial", "verify-first-installation"),
            ("recognized", "not-running", "resume-existing-trial", "verify-existing-installation"),
            ("recognized", "running", "use-active-session", "verify-web-first-reads"),
        ):
            with self.subTest(stage=next_step):
                installation.write_text(json.dumps(dict(
                    status, volume=volume, container=container, next=next_step,
                )))
                result = run_review("--installation", installation.name)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout), dict(
                    before_reads, nextCheck=check, installation={
                        "architecture": "amd64", "volume": volume,
                        "container": container, "next": next_step,
                    },
                ))
        for platform, next_step, check in (
            ("linux/arm64", "destination-occupied", "verify-diagnostic-platforms"),
            ("linux/amd64", "destination-occupied", "inspect-transfer-destination"),
            ("linux/amd64", "resume-extracted", "verify-web-first-reads"),
        ):
            transfer.write_text(json.dumps(dict(transfer_receipt, platform=platform, next=next_step)))
            with self.subTest(platform=platform, transfer=next_step):
                result = run_review("--installation", installation.name, "--transfer", transfer.name)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout)["nextCheck"], check)
                self.assertNotIn(REVISION.encode(), result.stdout)
        hidden = self.work / "private-hidden.json"
        receipt = {"schemaVersion": 1, "mode": "hidden-source-check", "state": "not-visible"}
        hidden.write_text(json.dumps(receipt))
        only_hidden = run_review("--hidden-source", hidden.name)
        self.assertEqual(only_hidden.returncode, 2)
        self.assertEqual(only_hidden.stdout, b"")
        with_hidden = review("--hidden-source", hidden.name)
        self.assertEqual(with_hidden.returncode, 0, with_hidden.stderr)
        self.assertEqual(json.loads(with_hidden.stdout), dict(
            report, hiddenSource={"state": "not-visible", "cause": "not-confirmed"},
            notChecked=["same-installation", "web", "docker-desktop", "external-clients", "hidden-source-cause"],
        ))
        for raw in ("", "x" * 513, '{"schemaVersion":1,' + json.dumps(receipt)[1:],
                    json.dumps(dict(receipt, schemaVersion=True)),
                    json.dumps(dict(receipt, state="unavailable")),
                    json.dumps(dict(receipt, id="never-show-this"))):
            hidden.write_text(raw)
            refused = review("--hidden-source", hidden.name)
            self.assertEqual(refused.returncode, 2)
            self.assertEqual(refused.stdout, b"")
            self.assertNotIn(b"never-show-this", refused.stderr)
            self.assertNotIn(b"private-hidden", refused.stderr)

        for invalid_status in (
            dict(status, endpoint="never-show-this"), dict(status, schemaVersion=True),
            dict(status, volume="missing"), dict(status, files={**status["files"], "ca": "never-show-this"}),
            dict(status, next=[]), dict(status, volume=[]),
        ):
            installation.write_text(json.dumps(invalid_status))
            invalid = run_review("--installation", installation.name)
            self.assertEqual(invalid.returncode, 2)
            self.assertEqual(invalid.stdout, b"")
            self.assertNotIn(b"never-show-this", invalid.stderr)
            self.assertNotIn(b"private-installation", invalid.stderr)

        for raw in (
            json.dumps(summary("sonarr")), json.dumps(dict(good_radarr, page=2)),
            json.dumps(dict(good_radarr, rowCount=True)), json.dumps(dict(good_radarr, page=True)),
            json.dumps(dict(good_radarr, hasNextPage=True)),
            json.dumps(dict(good_radarr, state="unavailable")),
            json.dumps(dict(good_radarr, authorizationUrl="never-show-this")),
            json.dumps(dict(good_radarr, mode="agenda")),
            json.dumps(good_radarr)[:-1] + ', "mode":"catalogue"}',
            "never-show-this", "x" * 1025,
        ):
            with self.subTest(raw=raw[:90]):
                radarr.write_text(raw)
                bad = review()
                self.assertEqual(bad.returncode, 2)
                self.assertEqual(bad.stdout, b"")
                self.assertNotIn(b"never-show-this", bad.stderr)
                self.assertNotIn(b"private-radarr", bad.stderr)

    def test_refuses_missing_revision_and_does_not_replace_files(self):
        bad = self.package("bad.zip", "not-a-revision")
        self.assertNotEqual(bad.returncode, 0)
        self.assertFalse((self.work / "bad.zip").exists())
        existing = self.work / "existing.zip"
        existing.write_bytes(b"keep")
        self.assertNotEqual(self.package(existing.name).returncode, 0)
        self.assertEqual(existing.read_bytes(), b"keep")

    def extract(self, name, target, revision=REVISION, digest=None):
        if digest is None:
            digest = hashlib.sha256((self.work / name).read_bytes()).hexdigest()
        return subprocess.run(
            [sys.executable, str(BUILDER), name, "--revision", revision,
             "--sha256", digest, "--extract-to", target],
            cwd=self.work, capture_output=True, timeout=5,
        )

    def test_extracts_only_the_verified_pair_revision_into_a_new_directory(self):
        self.assertEqual(self.package("kit.zip").returncode, 0)
        self.assertEqual(self.extract("kit.zip", "received").returncode, 0)
        with ZipFile(self.work / "kit.zip") as zipped:
            for name in zipped.namelist():
                self.assertEqual((self.work / "received" / name).read_bytes(), zipped.read(name))
        self.assertNotEqual(self.extract("kit.zip", "received").returncode, 0)
        self.assertNotEqual(self.extract("kit.zip", "wrong", "b3" * 20).returncode, 0)
        self.assertFalse((self.work / "wrong").exists())
        self.assertNotEqual(self.extract("kit.zip", "bad-sha", digest="b3" * 32).returncode, 0)
        self.assertFalse((self.work / "bad-sha").exists())

    def test_verify_only_checks_digest_revision_and_writes_nothing(self):
        self.assertEqual(self.package("kit.zip").returncode, 0)
        archive = self.work / "kit.zip"
        before = archive.read_bytes()
        digest = hashlib.sha256(before).hexdigest()

        def verify(revision, expected, *extra):
            return subprocess.run(
                [sys.executable, str(BUILDER), "kit.zip", "--revision", revision,
                 "--sha256", expected, "--verify-only", *extra],
                cwd=self.work, capture_output=True, timeout=5,
            )

        good = verify(REVISION, digest)
        self.assertEqual(good.returncode, 0)
        self.assertEqual(good.stdout, b"")
        self.assertNotEqual(verify("b3" * 20, digest).returncode, 0)
        self.assertNotEqual(verify(REVISION, "0" * 64).returncode, 0)
        self.assertNotEqual(verify(REVISION, digest, "--extract-to", "bad").returncode, 0)
        self.assertEqual(list(self.work.iterdir()), [archive])
        self.assertEqual(archive.read_bytes(), before)

    def test_resume_verifies_exact_private_extract_without_writing(self):
        self.assertEqual(self.package("kit.zip").returncode, 0)
        self.assertEqual(self.extract("kit.zip", "received").returncode, 0)
        destination = self.work / "received"
        digest = hashlib.sha256((self.work / "kit.zip").read_bytes()).hexdigest()
        def verify(path):
            return subprocess.run(
                [sys.executable, str(BUILDER), "kit.zip", "--revision", REVISION,
                 "--sha256", digest, "--verify-existing", path],
                cwd=self.work, capture_output=True, timeout=5,
            )
        self.assertEqual(verify("received").returncode, 0)
        self.assertFalse((destination / ".env").exists())
        (destination / ".env").write_text("keep")
        self.assertNotEqual(verify("received").returncode, 0)
        self.assertEqual((destination / ".env").read_text(), "keep")
        (destination / ".env").unlink()
        (self.work / "symlink").symlink_to(destination)
        self.assertNotEqual(verify("symlink").returncode, 0)
        readme = destination / "README.md"
        original = readme.read_bytes()
        readme.write_bytes(b"X" + original[1:])
        self.assertNotEqual(verify("received").returncode, 0)
        self.assertEqual(readme.read_bytes(), b"X" + original[1:])
        readme.unlink()
        (self.work / "same-readme").write_bytes(original)
        readme.symlink_to(self.work / "same-readme")
        self.assertNotEqual(verify("received").returncode, 0)

    def test_refuses_unexpected_entries_and_internal_checksum_mismatch(self):
        self.assertEqual(self.package("kit.zip").returncode, 0)
        with ZipFile(self.work / "kit.zip") as zipped:
            original = {name: zipped.read(name) for name in zipped.namelist()}
        for name, changes in [
            ("extra", {"not-in-kit.txt": b"unexpected"}),
            ("edited", {"README.md": b"edited without recomputing checksums"}),
        ]:
            with ZipFile(self.work / (name + ".zip"), "w") as archive:
                for entry, payload in (original | changes).items():
                    archive.writestr(entry, payload)
            self.assertNotEqual(self.extract(name + ".zip", name).returncode, 0)
            self.assertFalse((self.work / name).exists())



class PrivateReadLauncher(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.work = Path(workspace.name)
        archive = self.work / "kit.zip"
        subprocess.run(
            [sys.executable, str(BUILDER), str(archive), "--revision", REVISION],
            check=True, capture_output=True, timeout=5,
        )
        self.kit = self.work / "extracted"
        subprocess.run(
            [sys.executable, str(BUILDER), str(archive), "--revision", REVISION,
             "--extract-to", str(self.kit), "--sha256", hashlib.sha256(archive.read_bytes()).hexdigest()],
            check=True, capture_output=True, timeout=5,
        )
        self.project = "arrpilot-essai-launcher"
        self.volume = self.project + "_installation-data"
        (self.kit / ".env").write_text(
            "ARRPILOT_INSTALL_SERVER_IMAGE=arrpilot-local:smoke\n"
            "ARRPILOT_INSTALL_INIT_IMAGE=arrpilot-local:init\n"
        )
        runner = self.kit / "arrpilot-local.py"
        spec = importlib.util.spec_from_file_location("private_read_launcher", runner)
        self.launcher = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.launcher)
        self.key = self.work / "private key"
        self.approvals = self.work / "approval.json"
        self.ca = self.work / "ca.pem"
        for path in (self.key, self.approvals, self.ca):
            path.write_text("test-only-never-in-arguments")
            path.chmod(0o600)
        self.running = ""
        self.found = self.volume
        self.approved_volume = f"local {self.project} installation-data null"
        self.runtime_rev = REVISION
        self.addCleanup(patch.stopall)
        patch.object(self.launcher.platform, "machine", return_value="x86_64").start()
        patch.object(self.launcher.sys, "platform", "linux").start()
        patch.object(self.launcher.sys.stdin, "isatty", return_value=True).start()
        patch.dict(os.environ, {"DOCKER_HOST": "unix:///var/run/docker.sock",
                               "DOCKER_CONTEXT": "", "COMPOSE_FILE": "/not-this-kit",
                               "ARRPILOT_INSTALL_SERVER_IMAGE": "not:our-image",
                               "DOCKER_DEFAULT_PLATFORM": "linux/arm64"}, clear=True).start()
        self.process = patch.object(self.launcher.subprocess, "run", side_effect=self.docker).start()
        self.exec = patch.object(self.launcher.os, "execvpe").start()

    def docker(self, argv, **kwargs):
        self.assertEqual(argv[0], "docker")
        self.assertNotIn("COMPOSE_FILE", kwargs["env"])
        self.assertNotIn("ARRPILOT_INSTALL_SERVER_IMAGE", kwargs["env"])
        tail = argv[1:]
        if tail[0] == "info":
            result = "linux/x86_64"
        elif tail == ["compose", "version", "--short"]:
            result = "2.32.0"
        elif tail[:2] == ["image", "inspect"]:
            result = (f"sha256:{'a' * 64} linux amd64 {self.runtime_rev} server"
                      if tail[-1] == "arrpilot-local:smoke"
                      else f"sha256:{'b' * 64} linux amd64 {REVISION} initializer")
        elif tail[0] == "run":
            return subprocess.CompletedProcess(argv, getattr(self, "mount_probe_exit", 0))
        elif tail[:2] == ["volume", "ls"]:
            result = self.found
        elif tail[:2] == ["volume", "inspect"]:
            result = self.approved_volume
        elif tail[0] == "ps":
            result = self.running
        elif tail[0] == "compose" and tail[-2:] == ["config", "--quiet"]:
            result = ""
        else:
            self.fail(f"Unexpected Docker call: {tail!r}")
        return subprocess.CompletedProcess(argv, 0, stdout=result)

    def invoke(self, step, **kwargs):
        options = dict(step=step, project=self.project, key=None, approvals=None, ca=None)
        return self.launcher.launch(argparse.Namespace(**(options | kwargs)), self.kit)

    def prepare(self, answers, *, keys=(), count=2):
        destination = self.work / "new-approvals.json"
        prompts = iter(answers)
        secrets = iter(keys)
        with patch.object(self.launcher.sys.stderr, "isatty", return_value=True):
            with contextlib.redirect_stdout(io.StringIO()) as output:
                self.launcher.prepare_approvals(
                    argparse.Namespace(count=count, output=str(destination)),
                    self.kit, ask=lambda _: next(prompts),
                    ask_key=lambda _: next(secrets),
                )
        return destination, output.getvalue()

    def test_prepare_approvals_writes_exact_hashes_and_never_uses_docker(self):
        sonarr = "arr-34bc3a32-b283-40a1-88c4-48b2811c9da1"
        radarr = "arr-44bc3a32-b283-40a1-88c4-48b2811c9da1"
        secret_one = "secret-sonarr-test-key"
        secret_two = "secret-radarr-test-key"
        path, out = self.prepare([
            sonarr, "https://sonarr.fixture.invalid:9876/my_path/", "192.168.10.11", "OUI",
            radarr, "https://[fd12::2]/", "fd12:0:0:0::2", "OUI",
        ], keys=[secret_one, secret_two])
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(path.stat().st_nlink, 1)
        self.assertNotIn(secret_one, out + path.read_text())
        self.assertNotIn(secret_two, out + path.read_text())
        self.assertEqual(json.loads(path.read_text()), {"version": 1, "sources": [
            {"draftId": sonarr, "baseUrl": "https://sonarr.fixture.invalid:9876/my_path/",
             "address": "192.168.10.11", "keySha256": hashlib.sha256(secret_one.encode()).hexdigest()},
            {"draftId": radarr, "baseUrl": "https://[fd12::2]/",
             "address": "fd12::2", "keySha256": hashlib.sha256(secret_two.encode()).hexdigest()},
        ]})
        with self.assertRaisesRegex(self.launcher.Refused, "existe déjà"):
            self.prepare([])
        self.process.assert_not_called()
        self.exec.assert_not_called()

    def test_prepare_approvals_fails_closed_before_writing(self):
        draft = "arr-34bc3a32-b283-40a1-88c4-48b2811c9da1"
        valid = [draft, "https://sonarr.fixture.invalid/", "192.168.10.11", "OUI"]
        for answers, keys, count in (
            (valid[:3] + ["NON"], [], 1),
            (valid + [draft], ["first-key"], 2),
            (valid, ["not a safe key"], 1),
            ([draft, "https://192.168.10.20/", "192.168.10.11"], [], 1),
            ([draft, "https://sonarr.fixture.invalid/", "8.8.8.8"], [], 1),
            ([draft, "https://[fd00:ec2::ff]/", "fd00:ec2::ff"], [], 1),
            ([draft, "https://192.168.10.11:0443/", "192.168.10.11"], [], 1),
            ([draft, "https://sonarr.fixture.invalid/../", "192.168.10.11"], [], 1),
        ):
            with self.subTest(answers=answers):
                with self.assertRaises(self.launcher.Refused):
                    self.prepare(answers, keys=keys, count=count)
                self.assertFalse((self.work / "new-approvals.json").exists())
        self.process.assert_not_called()
        self.exec.assert_not_called()

    def test_hidden_key_refuses_echo_fallback(self):
        import warnings
        def failing(prompt):
            warnings.warn("would otherwise echo", self.launcher.getpass.GetPassWarning)
            self.fail("echo fallback continued")
        with patch.object(self.launcher.getpass, "getpass", side_effect=failing):
            with self.assertRaisesRegex(self.launcher.Refused, "masquer"):
                self.launcher.read_hidden_key("test")

    def test_check_files_validates_without_printing_secrets_or_using_docker(self):
        key = "a3" * 32
        self.key.write_bytes((key + "\r\n").encode())
        addr = "192.168.10.11"
        approval = dict(version=1, sources=[dict(
            draftId="arr-34bc3a32-b283-40a1-88c4-48b2811c9da1",
            baseUrl="https://sonarr.fixture.invalid:9876/my_path/",
            address=addr, keySha256="b4" * 32,
        )])
        self.approvals.write_text(json.dumps(approval))
        args = argparse.Namespace(key=str(self.key), approvals=str(self.approvals), ca=None)
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.launcher.check_files(args, self.kit)
        for hidden in (key, addr, "b4" * 32, str(self.key), "sonarr.fixture.invalid"):
            self.assertNotIn(hidden, output.getvalue())
        self.assertIn("1 source(s)", output.getvalue())
        self.process.assert_not_called()
        self.exec.assert_not_called()

    def test_approval_check_binds_to_exact_explicit_draft_set_offline(self):
        sonarr = "arr-34bc3a32-b283-40a1-88c4-48b2811c9da1"
        radarr = "arr-34bc3a32-b283-40a1-88c4-48b2811c9da2"
        other = "arr-34bc3a32-b283-40a1-88c4-48b2811c9da3"
        self.approvals.write_text(json.dumps(dict(version=1, sources=[
            dict(draftId=sonarr, baseUrl="https://sonarr.fixture.invalid/",
                 address="192.168.10.11", keySha256="a3" * 32),
            dict(draftId=radarr, baseUrl="https://radarr.fixture.invalid/",
                 address="192.168.10.12", keySha256="b4" * 32),
        ])))
        args = argparse.Namespace(key=None, approvals=str(self.approvals), ca=None)
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.launcher.check_files(argparse.Namespace(
                **vars(args), expect_draft=[radarr, sonarr],
            ), self.kit)
        self.assertIn("sélection exacte", output.getvalue())
        for hidden in (sonarr, radarr, "a3" * 32, "192.168.10.11", str(self.approvals)):
            self.assertNotIn(hidden, output.getvalue())
        for requested in ([sonarr], [sonarr, other], [sonarr, radarr, other]):
            with self.assertRaisesRegex(self.launcher.Refused, "ne correspond pas exactement") as error:
                self.launcher.check_files(argparse.Namespace(
                    **vars(args), expect_draft=requested,
                ), self.kit)
            self.assertNotIn(other, str(error.exception))
        for requested in ([sonarr, sonarr], [sonarr, "secret-invalid"]):
            with self.assertRaisesRegex(self.launcher.Refused, "valides et distincts") as error:
                self.launcher.check_files(argparse.Namespace(
                    **vars(args), expect_draft=requested,
                ), self.kit)
            self.assertNotIn("secret-invalid", str(error.exception))
        with self.assertRaisesRegex(self.launcher.Refused, "indique le fichier"):
            self.launcher.check_files(argparse.Namespace(
                key=str(self.key), approvals=None, ca=None, expect_draft=[sonarr],
            ), self.kit)
        self.process.assert_not_called()
        self.exec.assert_not_called()

    def test_check_files_rejects_bad_shapes_and_untrusted_file_types(self):
        args = argparse.Namespace(key=str(self.key), approvals=None, ca=None)
        self.key.write_text("A" * 64)
        with self.assertRaisesRegex(self.launcher.Refused, "Clé d’installation : format"):
            self.launcher.check_files(args, self.kit)
        self.key.chmod(0o644)
        with self.assertRaisesRegex(self.launcher.Refused, "mode privé"):
            self.launcher.check_files(args, self.kit)
        link = self.work / "unsafe-approval-file"
        link.symlink_to(self.approvals)
        with self.assertRaisesRegex(self.launcher.Refused, "lien refusé"):
            self.launcher.check_files(argparse.Namespace(key=None, approvals=str(link), ca=None), self.kit)
        link.unlink()
        os.mkfifo(link)
        with self.assertRaisesRegex(self.launcher.Refused, "fichier régulier"):
            self.launcher.check_files(argparse.Namespace(key=None, approvals=str(link), ca=None), self.kit)
        for bad in (
            '{"version": 1, "version": 1, "sources": []}',
            '{"version": true, "sources": []}',
            '{"version": 1, "sources": [{"draftId": "arr-34bc3a32-b283-40a1-88c4-48b2811c9da1", '
            '"baseUrl": "https://sonarr.fixture.invalid/", "address": "8.8.8.8", "keySha256": "' + "a" * 64 + '"}]}',
        ):
            self.approvals.write_text(bad)
            with self.assertRaisesRegex(self.launcher.Refused, "Approbations : format"):
                self.launcher.check_files(argparse.Namespace(key=None, approvals=str(self.approvals), ca=None), self.kit)
        self.ca.write_text("-----BEGIN PRIVATE KEY-----\nZmFrZQ==\n-----END PRIVATE KEY-----\n")
        with self.assertRaisesRegex(self.launcher.Refused, "certificats publics uniquement"):
            self.launcher.check_files(argparse.Namespace(key=None, approvals=None, ca=str(self.ca)), self.kit)
        self.process.assert_not_called()
        self.exec.assert_not_called()

    def test_check_is_read_only_and_refuses_changed_kit_or_remote_engine(self):
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.invoke("check")
        self.assertIn("Aucun service lancé.", output.getvalue())
        self.exec.assert_not_called()
        self.process.reset_mock()
        with patch.dict(os.environ, {"DOCKER_HOST": "ssh://example.invalid"}):
            with self.assertRaisesRegex(self.launcher.Refused, "socket Unix local"):
                self.invoke("check")
        self.process.assert_not_called()
        (self.kit / "private-read.compose.yaml").write_text("modified")
        with self.assertRaisesRegex(self.launcher.Refused, "manifeste"):
            self.invoke("check")
        self.process.assert_not_called()

    def test_check_diagnoses_prerequisites_without_disclosing_docker_output(self):
        for command, failure, expected in (
            (["context", "show"], subprocess.TimeoutExpired("docker", 15), "Contexte Docker illisible"),
            (["info"], FileNotFoundError("test-only-secret"), "Commande docker introuvable"),
            (["info"], subprocess.CalledProcessError(1, "docker", stderr="test-only-secret"), "Moteur Docker inaccessible"),
            (["compose", "version"], subprocess.CalledProcessError(1, "docker"), "Plugin Docker Compose indisponible"),
            (["image", "inspect"], subprocess.CalledProcessError(1, "docker"), "Image locale (serveur) inaccessible"),
            (["volume", "ls"], subprocess.TimeoutExpired("docker", 15), "État du projet Docker illisible"),
        ):
            with self.subTest(command=command, failure=type(failure).__name__):
                calls = []

                def fail_stage(argv, **kwargs):
                    calls.append(argv[1:])
                    if argv[1:1 + len(command)] == command:
                        raise failure
                    return self.docker(argv, **kwargs)

                self.process.side_effect = fail_stage
                with patch.dict(os.environ, {"DOCKER_HOST": "" if command[0] == "context" else "unix:///var/run/docker.sock"}):
                    with self.assertRaises(self.launcher.Refused) as refused:
                        self.invoke("check")
                self.assertIn(expected, str(refused.exception))
                self.assertNotIn("test-only-secret", str(refused.exception))
                self.assertEqual(calls[-1][:len(command)], command)
        self.exec.assert_not_called()

    def test_check_distinguishes_new_trusted_and_foreign_volume(self):
        for found, expected in ((self.volume, "Volume d’essai existant"), ("", "Aucun volume d’essai")):
            self.found = found
            with contextlib.redirect_stdout(io.StringIO()) as output:
                self.invoke("check")
            self.assertIn(expected, output.getvalue())
        self.found = self.volume
        self.approved_volume = "foreign volume metadata"
        with self.assertRaisesRegex(self.launcher.Refused, "volume d’essai"):
            self.invoke("check")
        (self.kit / ".env").unlink()
        self.process.reset_mock()
        with self.assertRaisesRegex(self.launcher.Refused, "Configuration .env absente"):
            self.invoke("check")
        self.process.assert_not_called()
        self.exec.assert_not_called()

    def test_status_distinguishes_fresh_stopped_and_running_without_actions(self):
        for found, running, volume, project in (
            ("", "", "Volume d’essai : absent.", "lance init uniquement"),
            (self.volume, "", "Volume d’essai : reconnu.", "Ne relance pas init."),
            (self.volume, "container-not-for-output", "Volume d’essai : reconnu.",
             "Ne lance pas un second conteneur."),
        ):
            with self.subTest(found=found, running=running):
                self.found, self.running = found, running
                self.key.write_text("a3" * 32)
                with patch.object(self.launcher.sys.stdin, "isatty", return_value=False):
                    with contextlib.redirect_stdout(io.StringIO()) as output:
                        self.invoke("status", key=str(self.key))
                result = output.getvalue()
                for expected in (volume, project, "Clé d’installation : format vérifié.",
                                 "Approbations : fichier non fourni", "lecture des sources"):
                    self.assertIn(expected, result)
                for secret in ("container-not-for-output", str(self.key), "a3" * 32):
                    self.assertNotIn(secret, result)
        self.exec.assert_not_called()

    def test_json_status_is_shareable_and_never_starts_a_container(self):
        self.key.write_text("a3" * 32)
        for self.found, self.running, volume, container, step in (
            ("", "", "missing", "not-running", "initialize-new-trial"),
            (self.volume, "", "recognized", "not-running", "resume-existing-trial"),
            (self.volume, "container-not-for-output", "recognized", "running", "use-active-session"),
        ):
            with self.subTest(step=step), contextlib.redirect_stdout(io.StringIO()) as output:
                self.invoke("status", key=str(self.key), json_status=True)
            data = json.loads(output.getvalue())
            self.assertEqual(data, {
                "schemaVersion": 1, "architecture": "amd64",
                "kit": "verified", "images": "verified", "compose": "verified",
                "volume": volume, "container": container, "next": step,
                "files": {"key": "format-verified", "approvals": "not-supplied", "ca": "not-supplied"},
                "notChecked": ["mounts", "account", "second-factor", "approvals-active", "source-read"],
            })
            for private in (str(self.key), self.volume, "container-not-for-output"):
                self.assertNotIn(private, output.getvalue())
        with self.assertRaisesRegex(self.launcher.Refused, "--json est réservé"):
            self.invoke("init", json_status=True)
        self.approvals.write_text("{}")
        with contextlib.redirect_stdout(io.StringIO()) as output:
            with self.assertRaisesRegex(self.launcher.Refused, "Approbations : format invalide"):
                self.invoke("status", approvals=str(self.approvals), json_status=True)
        self.assertEqual(output.getvalue(), "")
        self.exec.assert_not_called()

    def test_status_refuses_unrecognized_trial_and_invalid_input(self):
        self.running, self.found = "unexpected-container", ""
        with self.assertRaisesRegex(self.launcher.Refused, "volume d’essai"):
            self.invoke("status")
        self.running, self.found = "", self.volume
        self.approvals.write_text("{}")
        with contextlib.redirect_stdout(io.StringIO()) as output:
            with self.assertRaisesRegex(self.launcher.Refused, "Approbations : format invalide"):
                self.invoke("status", approvals=str(self.approvals))
        self.assertNotIn("Suite :", output.getvalue())
        self.exec.assert_not_called()

    def test_rotate_totp_is_offline_operator_only_with_key(self):
        with self.assertRaisesRegex(self.launcher.Refused, "clé"):
            self.invoke("rotate-totp")
        self.exec.assert_not_called()
        self.found, self.running = self.volume, "running-fixture"
        with self.assertRaisesRegex(self.launcher.Refused, "Arrête"):
            self.invoke("rotate-totp", key=str(self.key))
        self.exec.assert_not_called()
        self.running=""
        with self.assertRaisesRegex(self.launcher.Refused, "pas utilisés"):
            self.invoke("rotate-totp", key=str(self.key), approvals=str(self.approvals))
        self.exec.assert_not_called()
        with patch.object(self.launcher.sys.stdin, "isatty", return_value=True):
            self.invoke("rotate-totp", key=str(self.key))
        argv=self.exec.call_args.args[1]
        self.assertEqual(argv[-2:], ["operator", "totp-rotate-terminal"])
        self.assertIn(f"{self.key}:/run/arrpilot-key:ro",argv)
        self.assertIn("ARRPILOT_ENCRYPTION_KEY_FILE=/run/arrpilot-key",argv)
        self.assertIn("--no-deps",argv)
        self.assertNotIn("--publish",argv)

    def test_account_admin_requires_stopped_project_and_only_private_key(self):
        for step,command in (("create-account","account-create-terminal"),("disable-account","account-disable-terminal"),("reset-password","password-reset-terminal"),("issue-invitation","invitation-issue-terminal"),("cancel-invitation","invitation-cancel-terminal"),("issue-password-reset","password-reset-issue-terminal"),("cancel-password-reset","password-reset-cancel-terminal"),("recovery-codes","recovery-codes-terminal"),("accept-invitation","invitation-accept-terminal")):
            with self.subTest(step=step):
                self.exec.reset_mock()
                with self.assertRaisesRegex(self.launcher.Refused,"clé"):
                    self.invoke(step)
                self.found,self.running=self.volume,"running-fixture"
                with self.assertRaisesRegex(self.launcher.Refused,"Arrête"):
                    self.invoke(step,key=str(self.key))
                self.exec.assert_not_called()
                self.running=""
                with self.assertRaisesRegex(self.launcher.Refused,"pas utilisés"):
                    self.invoke(step,key=str(self.key),approvals=str(self.approvals))
                with patch.object(self.launcher.sys.stdin,"isatty",return_value=True):
                    self.invoke(step,key=str(self.key))
                argv=self.exec.call_args.args[1]
                self.assertEqual(argv[-2:],["operator",command])
                self.assertIn(f"{self.key}:/run/arrpilot-key:ro",argv)
                self.assertNotIn("--publish",argv)

    def test_check_mounts_uses_verified_image_and_no_network_or_project_volume(self):
        with patch.object(self.launcher.sys.stdin, "isatty", return_value=False):
            with contextlib.redirect_stdout(io.StringIO()) as output:
                self.invoke("check-mounts", key=str(self.key), approvals=str(self.approvals))
        calls = [call.args[0] for call in self.process.call_args_list]
        cmd = calls[-1]
        self.assertEqual(cmd[:2], ["docker", "run"])
        for flag, value in (("--network", "none"), ("--user", "10001:10001"), ("--pull", "never")):
            self.assertEqual(cmd[cmd.index(flag) + 1], value)
        for flag in ("--rm", "--read-only", "--no-healthcheck"):
            self.assertIn(flag, cmd)
        self.assertEqual(cmd.count("--mount"), 2)
        self.assertIn(f"type=bind,source={self.key},target=/run/arrpilot-key,readonly", cmd)
        self.assertIn(f"sha256:{'a' * 64}", cmd)
        self.assertNotIn("--volume", cmd)
        self.assertNotIn(self.volume, str(calls))
        self.assertIn("Clé d’installation : montage lisible", output.getvalue())
        self.assertNotIn(str(self.key), output.getvalue())
        self.exec.assert_not_called()

    def test_check_mounts_reports_only_role_and_never_uses_unsafe_input(self):
        for code, expected in ((21, "Approbations : montage illisible"), (125, "Docker n’a pas pu lancer")):
            self.mount_probe_exit = code
            with self.assertRaisesRegex(self.launcher.Refused, expected):
                self.invoke("check-mounts", approvals=str(self.approvals))
        path = self.work / 'path,with-comma'
        path.write_text("test-only")
        path.chmod(0o600)
        self.process.reset_mock()
        with self.assertRaisesRegex(self.launcher.Refused, "virgule"):
            self.invoke("check-mounts", approvals=str(path))
        self.assertFalse(any(call.args[0][1] == "run" for call in self.process.call_args_list))
        with self.assertRaisesRegex(self.launcher.Refused, "au moins un fichier"):
            self.invoke("check-mounts")
        self.exec.assert_not_called()

    def test_steps_keep_explicit_mounts_and_no_pull_or_forwarded_flags(self):
        self.found = ""
        self.invoke("init")
        cmd = self.exec.call_args.args[1]
        self.assertEqual(cmd[-6:], ["run", "--rm", "--no-deps", "--pull", "never", "first-run"])
        self.found = self.volume
        self.invoke("setup", key=str(self.key))
        setup = self.exec.call_args.args[1]
        self.assertEqual(setup[-2:], ["private-web", "source-setup-serve"])
        self.assertIn(f"{self.key}:/run/arrpilot-key:ro", setup)
        self.assertNotIn("ARRPILOT_PRIVATE_ARR_APPROVAL_FILE=/run/arrpilot-approvals.json", setup)
        self.invoke("read", key=str(self.key), approvals=str(self.approvals), ca=str(self.ca))
        read = self.exec.call_args.args[1]
        self.assertEqual(read[-2:], ["private-web", "source-setup-serve"])
        self.assertIn(f"{self.approvals}:/run/arrpilot-approvals.json:ro", read)
        self.assertIn(f"{self.ca}:/run/arrpilot-source-ca.pem:ro", read)
        self.assertNotIn("test-only-never-in-arguments", repr(self.exec.call_args))
        for flag in ("--service-ports", "--publish", "--privileged"):
            self.assertNotIn(flag, read)

    def test_mcp_trial_is_an_explicit_loopback_only_kit_step(self):
        draft = "arr-34bc3a32-b283-40a1-88c4-48b2811c9da1"
        args = dict(key=str(self.key), approvals=str(self.approvals),
                    account="local-operator", client="private-test", draft=[draft],
                    callback="http://127.0.0.1:48900/return")
        self.invoke("mcp", **args)
        cmd = self.exec.call_args.args[1]
        self.assertEqual(cmd[-2:], ["private-web", "mcp-trial-serve"])
        self.assertIn(f"ARRPILOT_PRIVATE_MCP_DRAFTS={draft}", cmd)
        self.assertIn("ARRPILOT_PRIVATE_MCP_CALLBACK=" + args["callback"], cmd)
        self.assertNotIn("test-only-never-in-arguments", repr(self.exec.call_args))
        for flag in ("--service-ports", "--publish", "--privileged"):
            self.assertNotIn(flag, cmd)
        self.exec.reset_mock()
        with self.assertRaisesRegex(self.launcher.Refused, "retour IPv4 local"):
            self.invoke("mcp", **(args | {"callback": "https://example.invalid/return"}))
        with self.assertRaisesRegex(self.launcher.Refused, "brouillons approuvés distincts"):
            self.invoke("mcp", **(args | {"draft": [draft, draft]}))
        with self.assertRaisesRegex(self.launcher.Refused, "réservés"):
            self.invoke("read", **args)
        self.exec.assert_not_called()

    def test_refuses_untrusted_inputs_and_wrong_project_before_launch(self):
        for step, options, pattern in (
            ("init", dict(project="production"), "nouveau projet"),
            ("init", {}, "volume existe"),
            ("setup", dict(key=str(self.key), approvals=str(self.approvals)), "pas utilisés"),
            ("read", dict(key=str(self.key)), "approbation"),
        ):
            with self.subTest(step=step, options=options):
                with self.assertRaisesRegex(self.launcher.Refused, pattern):
                    self.invoke(step, **options)
        self.approvals.chmod(0o644)
        with self.assertRaisesRegex(self.launcher.Refused, "fichier requis"):
            self.invoke("read", key=str(self.key), approvals=str(self.approvals))
        self.runtime_rev = "b3" * 20
        with self.assertRaisesRegex(self.launcher.Refused, "révision"):
            self.invoke("check")
        self.exec.assert_not_called()

    def test_refuses_running_service_and_nonlocal_or_adopted_volume(self):
        self.running = "container-id"
        with self.assertRaisesRegex(self.launcher.Refused, "Arrête"):
            self.invoke("setup", key=str(self.key))
        self.running = ""
        self.approved_volume = f"local {self.project} installation-data {{\"type\":\"nfs\"}}"
        with self.assertRaisesRegex(self.launcher.Refused, "volume d’essai"):
            self.invoke("setup", key=str(self.key))
        self.exec.assert_not_called()


class PrivateReadBuild(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.work = Path(workspace.name)
        self.repo = self.work / "repo"
        self.repo.mkdir()
        (self.repo / "docker").mkdir()
        self.script = self.repo / "docker" / "build-private-read-images.sh"
        self.script.write_bytes((ROOT / "docker/build-private-read-images.sh").read_bytes())
        (self.repo / "docker/test-kit").mkdir()
        self.exporter = self.repo / "docker/test-kit/offline-images.mjs"
        self.exporter.write_text("committed exporter\n")
        (self.repo / "docker/build-private-read-kit.py").write_text("committed packager\n")
        dockerfile = self.repo / "Dockerfile"
        dockerfile.write_text("committed\n")
        (self.repo / "app").mkdir()
        (self.repo / "app/package.json").write_text("{}")
        for path in ("docker/release/prepare-version-fixture.py", "docker/release/release-build-evidence.py",
                     "packages/core/package.json", "apps/server/package.json"):
            target = self.repo / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((ROOT / path).read_bytes())
        for cmd in (["init", "-q"], ["add", "."],
                    ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "snapshot"]):
            subprocess.run(["git", *cmd], cwd=self.repo, check=True, capture_output=True)
        dockerfile.write_text("not committed\n")
        (self.repo / ".env").write_text("NOT_FOR_BUILD=1\n")
        fake = self.work / "docker"
        fake.write_text("""#!/usr/bin/env python3
import json, os, pathlib, sys
args = sys.argv[1:]
if args[0] == "info":
    if os.environ.get("TEST_ENGINE_FAILURE") == "1":
        sys.exit("private-engine-diagnostic")
    print("linux/" + os.uname().machine)
elif args[:2] == ["image", "ls"]:
    print(os.environ.get("TEST_IMAGE_EXISTS", ""))
elif args[0] == "build":
    root = pathlib.Path(args[-1])
    assert (root / "Dockerfile").read_text().splitlines() == ["committed"]
    assert root.stat().st_mode & 0o777 == 0o700
    assert (root / "app").stat().st_mode & 0o777 == 0o755
    assert (root / "app/package.json").stat().st_mode & 0o777 == 0o644
    assert not (root / ".env").exists() and not (root / ".git").exists()
    assert "--push" not in args
    if "org.arrpilot.kit.version-fixture=true" in args:
        version = next(x.split("=", 1)[1] for x in args if x.startswith("org.opencontainers.image.version="))
        assert version == "1.10.2"
        for path in ("packages/core/package.json", "apps/server/package.json"):
            assert json.loads((root / path).read_text())["version"] == version
    else:
        for path in ("packages/core/package.json", "apps/server/package.json"):
            assert json.loads((root / path).read_text())["version"] == "0.0.0"
    with open(os.environ["TEST_BUILD_LOG"], "a") as out:
        print(args[args.index("--target")+1], file=out)
elif args[:2] == ["image", "inspect"]:
    arch = {"x86_64": "amd64", "aarch64": "arm64"}[os.uname().machine]
    if "org.arrpilot.kit.version-fixture" in args[args.index("--format")+1]:
        print("1.10.2", "true")
    else:
        role = "server" if args[-1].endswith((":smoke", "-server")) else "initializer"
        print("linux/" + arch, os.environ["TEST_REVISION"], role)
else:
    raise AssertionError(args)
""")
        fake.chmod(0o700)
        self.log = self.work / "build.log"
        self.env = os.environ | {
            "PATH": f"{self.work}:{os.environ['PATH']}",
            "DOCKER_HOST": "unix:///var/run/docker.sock",
            "DOCKER_CONTEXT": "",
            "TEST_REVISION": subprocess.check_output(
                ["git", "rev-parse", "HEAD"], cwd=self.repo, text=True,
            ).strip(),
            "TEST_BUILD_LOG": str(self.log),
        }

    def invoke(self, *options, umask=-1, **overrides):
        return subprocess.run(
            ["bash", str(self.script), *options, "arrpilot-local:smoke", "arrpilot-local:init"],
            cwd=self.work, env=self.env | overrides, capture_output=True, timeout=10, umask=umask,
        )

    def test_builds_two_roles_from_committed_snapshot_only(self):
        result = self.invoke()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.log.read_text().splitlines(), ["runtime", "local-init"])
        self.assertIn(b"Built and verified the private trial pair", result.stdout)

    def test_version_fixture_uses_only_disposable_snapshot_and_distinct_local_labels(self):
        result = subprocess.run(
            ["bash", str(self.script), "--version-fixture", "1.10.2",
             "arrpilot-local:version-fixture-server", "arrpilot-local:version-fixture-init"],
            cwd=self.work, env=self.env, capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.log.read_text().splitlines(), ["runtime", "local-init"])
        for path in ("packages/core/package.json", "apps/server/package.json"):
            self.assertEqual(json.loads((self.repo / path).read_text())["version"], "0.0.0")

    def test_version_fixture_rejects_nonfixture_names_and_export_before_build(self):
        for options in (("--version-fixture", "01.2.3"), ("--version-fixture", "1.10.2"),
                        ("--version-fixture", "1.10.2", "--export-to", str(self.work / "export"))):
            result = self.invoke(*options)
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertFalse(self.log.exists())

    def test_refuses_remote_engine_or_existing_second_tag_before_build(self):
        for overrides in ({"DOCKER_HOST": "ssh://example.invalid"},
                          {"TEST_IMAGE_EXISTS": "arrpilot-local:init"}):
            result = self.invoke(**overrides)
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertFalse(self.log.exists())

    def test_producer_preflight_checks_export_without_building_or_creating_target(self):
        target = self.work / "private export"
        revision = self.env["TEST_REVISION"]
        result = self.invoke("--check-export", str(target), "--revision", revision)
        self.assertEqual(result.returncode, 0, result.stderr)
        receipt = json.loads(result.stdout)
        self.assertEqual(receipt["status"], "producer-preflight-only")
        self.assertEqual(receipt["revision"], revision)
        self.assertIn(receipt["platform"], ("linux/amd64", "linux/arm64"))
        self.assertFalse(receipt["built"])
        self.assertFalse(receipt["exported"])
        self.assertFalse(target.exists())
        self.assertFalse(self.log.exists())

    def test_producer_preflight_refuses_inaccessible_engine_without_revealing_diagnostic(self):
        target = self.work / "private export"
        result = self.invoke("--check-export", str(target), "--revision", self.env["TEST_REVISION"],
                             TEST_ENGINE_FAILURE="1")
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertEqual(result.stdout, b"")
        self.assertIn(b"local Docker Engine is not reachable", result.stderr)
        self.assertNotIn(b"private-engine-diagnostic", result.stderr)
        self.assertFalse(target.exists())
        self.assertFalse(self.log.exists())

    def test_producer_preflight_refuses_wrong_revision_remote_engine_and_existing_image(self):
        revision = self.env["TEST_REVISION"]
        target = self.work / "private export"
        for expected, overrides in [
            ("0" * 40, {}),
            (revision, {"DOCKER_HOST": "ssh://example.invalid"}),
            (revision, {"TEST_IMAGE_EXISTS": "arrpilot-local:init"}),
        ]:
            with self.subTest(expected=expected, overrides=overrides):
                result = self.invoke("--check-export", str(target), "--revision", expected, **overrides)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertEqual(result.stdout, b"")
                self.assertFalse(self.log.exists())
                self.assertFalse(target.exists())

    def test_build_export_keeps_receipt_separate_and_passes_exact_snapshot(self):
        node = self.work / "node"
        node.write_text(r"""#!/usr/bin/env python3
import json, os, pathlib, sys
tool, mode, destination, platform, server, initializer, revision = sys.argv[1:]
assert pathlib.Path(tool).read_text() == "committed exporter\n"
assert mode == "export-private-kit"
assert server == "arrpilot-local:smoke" and initializer == "arrpilot-local:init"
assert revision == os.environ["TEST_REVISION"]
assert platform in ("linux/amd64", "linux/arm64")
assert pathlib.Path(os.environ["TEST_BUILD_LOG"]).read_text().splitlines() == ["runtime", "local-init"]
pathlib.Path(destination).mkdir()
print(json.dumps({"status": "private-kit-exported", "revision": revision}))
""")
        node.chmod(0o700)
        target = self.work / "private export"
        result = self.invoke("--export-to", str(target), "--revision", self.env["TEST_REVISION"], umask=0o077)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {"status": "private-kit-exported",
                                                    "revision": self.env["TEST_REVISION"]})
        self.assertIn(b"Built and verified", result.stderr)
        self.assertTrue(target.is_dir())

    def test_build_export_refuses_wrong_revision_occupied_destination_and_modified_tool(self):
        target = self.work / "target"
        revision = self.env["TEST_REVISION"]
        cases = []
        cases.append(self.invoke("--export-to", str(target), "--revision", "0" * 40))
        target.mkdir()
        (target / "untouched").write_text("keep")
        cases.append(self.invoke("--export-to", str(target), "--revision", revision))
        self.assertEqual((target / "untouched").read_text(), "keep")
        self.exporter.write_text("changed")
        cases.append(self.invoke("--export-to", str(self.work / "other"), "--revision", revision))
        for result in cases:
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertEqual(result.stdout, b"")
        self.assertFalse(self.log.exists())

class CiNodeMirror(unittest.TestCase):
    def test_only_the_approved_base_reference_changes(self):
        recipe = (ROOT / "Dockerfile").read_text()
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            context = work / "archived snapshot"
            context.mkdir()
            source = context / "Dockerfile"
            wrapper = work / "docker"
            wrapper.write_text(
                '#!/bin/sh\nset -eu\n'
                'test "$1:$2:$3:$4" = build:--platform:linux/arm64:-f\n'
                'test "$6" = "$SNAPSHOT"\n'
                'printf "%s\\n" "$5" > "$RESULT.path"\n'
                'cp "$5" "$RESULT"\n'
            )
            wrapper.chmod(0o700)
            result_file = work / "recipe"
            cmd = ["bash", str(ROOT / "docker/build-ci-node-mirror.sh"),
                   str(context), "--platform", "linux/arm64"]
            env = os.environ | {"PATH": f"{work}:{os.environ['PATH']}",
                                "SNAPSHOT": str(context), "RESULT": str(result_file)}
            source.write_text(recipe)
            result = subprocess.run(cmd, env=env, capture_output=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(source.read_text(), recipe)
            self.assertEqual(result_file.read_text(), recipe.replace(
                "\nFROM node:", "\nFROM public.ecr.aws/docker/library/node:", 1
            ))
            self.assertFalse(Path((work / "recipe.path").read_text().strip()).exists())
            # The exact prior Bookworm fixture remains usable for schema-boundary
            # tests; a mixed or unapproved reference is never silently rewritten.
            current_line = next(line for line in recipe.splitlines(keepends=True)
                                if line.startswith("FROM node:"))
            historical_line = ("FROM node:24.22.3-bookworm-slim@sha256:"
                               "873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS base\n")
            historical = recipe.replace(current_line, historical_line, 1)
            source.write_text(historical)
            result = subprocess.run(cmd, env=env, capture_output=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result_file.read_text(), historical.replace(
                "\nFROM node:", "\nFROM public.ecr.aws/docker/library/node:", 1
            ))
            result_file.unlink()
            for rejected in (recipe.replace("alpine3.24", "trixie-slim"),
                             recipe + current_line, recipe + historical_line):
                source.write_text(rejected)
                result = subprocess.run(cmd, env=env, capture_output=True, timeout=10)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertFalse(result_file.exists())


    def test_only_exact_manifest_rate_limit_falls_back_to_original_pin(self):
        recipe = (ROOT / "Dockerfile").read_text()
        pin = next(line.split()[1] for line in recipe.splitlines()
                   if line.startswith("FROM node:"))
        mirror = "public.ecr.aws/docker/library/" + pin
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            context = work / "snapshot"
            context.mkdir()
            (context / "Dockerfile").write_text(recipe)
            wrapper = work / "docker"
            wrapper.write_text(
                '#!/bin/sh\nset -eu\n'
                'test "$1:$2:$3:$4" = build:--platform:linux/amd64:-f\n'
                'test "$6" = "$SNAPSHOT"\n'
                'if [ "$5" = "$SNAPSHOT/Dockerfile" ]; then\n'
                '  echo original >> "$CALLS"\n'
                '  exit "$FALLBACK_STATUS"\n'
                'fi\n'
                'grep -Fq "FROM $MIRROR AS base" "$5"\n'
                'echo mirror >> "$CALLS"\n'
                'printf "%s\n" "$FAILURE" >&2\n'
                'exit 9\n'
            )
            wrapper.chmod(0o700)
            calls = work / "calls"
            cmd = ["bash", str(ROOT / "docker/build-ci-node-mirror.sh"),
                   str(context), "--platform", "linux/amd64"]
            base_env = os.environ | {"PATH": f"{work}:{os.environ['PATH']}",
                                     "SNAPSHOT": str(context), "CALLS": str(calls),
                                     "MIRROR": mirror}
            exact = f"ERROR: failed to resolve source metadata for {mirror}: 429 Too Many Requests"
            examples = (
                (exact, "0", ["mirror", "original"], 0),
                (exact, "8", ["mirror", "original"], 8),
                (exact.replace("429 Too Many Requests", "500 Server Error"), "0", ["mirror"], 9),
                (exact.replace(pin, pin[:-1] + "1"), "0", ["mirror"], 9),
                ("ERROR: npm registry 429 Too Many Requests", "0", ["mirror"], 9),
                ("ERROR: compilation failed", "0", ["mirror"], 9),
            )
            for failure, fallback, expected_calls, expected_code in examples:
                with self.subTest(failure=failure, fallback=fallback):
                    calls.unlink(missing_ok=True)
                    result = subprocess.run(cmd, env=base_env | {"FAILURE": failure, "FALLBACK_STATUS": fallback},
                                            capture_output=True, timeout=10)
                    self.assertEqual(result.returncode, expected_code, result.stderr)
                    self.assertEqual(calls.read_text().splitlines(), expected_calls)
                    self.assertEqual((context / "Dockerfile").read_text(), recipe)

if __name__ == "__main__":
    unittest.main()
