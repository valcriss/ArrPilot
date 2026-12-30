"""Periodic maintenance must diagnose, not publish or mutate release state."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / ".github/scripts"
spec = importlib.util.spec_from_file_location("published_review", SCRIPTS / "published-image-review.py")
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)
A = "sha256:" + "a" * 64
B = "sha256:" + "b" * 64
C = "sha256:" + "c" * 64


def release(tag, draft=False, published="2026-01-01T00:00:00Z"):
    return {"tag_name": tag, "draft": draft, "published_at": published}


def index(first=A, second=B):
    return {"schemaVersion": 2, "mediaType": "application/vnd.oci.image.index.v1+json",
            "manifests": [
                {"platform": {"os": "linux", "architecture": "amd64"}, "digest": first,
                 "mediaType": "application/vnd.oci.image.manifest.v1+json"},
                {"platform": {"os": "linux", "architecture": "arm64"}, "digest": second,
                 "mediaType": "application/vnd.oci.image.manifest.v1+json"},
                {"platform": {"os": "unknown", "architecture": "unknown"},
                 "annotations": {"vnd.docker.reference.type": "attestation-manifest"},
                 "digest": C},
            ]}


class PublishedReviewTests(unittest.TestCase):
    def test_inventory_only_exact_published_numeric_versions(self):
        values = [release("1.0.0"), release("0.9.0"), release("1.0.0"),
                  release("v1.0.0"), release("01.2.3"), release("latest"),
                  release("sha-candidate-run-1"), release("1.1.0", draft=True),
                  release("1.2.0", published=None)]
        self.assertEqual(review.release_tags(lambda _: values), ["0.9.0", "1.0.0"])

    def test_inventory_never_truncates(self):
        first = [release(f"0.0.{n}") for n in range(100)]
        self.assertEqual(len(review.release_tags(lambda p: first if p == 1 else [release("1.0.0")])), 101)
        with self.assertRaises(ValueError):
            review.release_tags(lambda _: first)
        with self.assertRaises(ValueError):
            review.release_tags(lambda _: {"message": "rate limit"})
        with self.assertRaises(ValueError):
            review.release_tags(lambda _: [{"tag_name": "1.0.0"}])

    def test_index_requires_two_distinct_platforms(self):
        self.assertEqual(review.platform_digests(index()), {"amd64": A, "arm64": B})
        for altered in (
            index(A, A),
            index("sha256:mistyped", B),
            {**index(), "manifests": index()["manifests"][:1]},
            {**index(), "manifests": index()["manifests"] + index()["manifests"][:1]},
            {**index(), "manifests": index()["manifests"][:2] + [{"platform": {"os": "unknown", "architecture": "unknown"}}]},
        ):
            with self.subTest(altered=altered), self.assertRaises(ValueError):
                review.platform_digests(altered)

    def test_exact_images_are_deduplicated_and_findings_are_not_hidden(self):
        calls = []
        def scan(digest):
            calls.append(digest)
            return {"high": int(digest == A), "critical": 0, "withFix": 0}
        result = review.review(["1.0.0", "1.0.1"], lambda _: index(), scan)
        self.assertEqual(calls, [A, B])
        self.assertEqual(result["status"], "review-required")
        self.assertEqual(len(result["releases"]), 2)
        self.assertEqual(len(result["scans"]), 2)
        self.assertEqual(review.review([], lambda _: self.fail("unexpected inspect"), scan)["status"], "no-official-release")

    def test_partial_inventory_or_failed_scan_is_incomplete_not_green(self):
        def broken_scan(digest):
            if digest == A:
                raise subprocess.TimeoutExpired("scanner", 300)
            return {"high": 0, "critical": 0, "withFix": 0}
        result = review.review(["1.0.0"], lambda _: index(), broken_scan)
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["errors"], [{"stage": "scan", "digest": A}])
        self.assertEqual(len(result["scans"]), 1)
        result = review.review(["1.0.0"], lambda _: {"invalid": True}, broken_scan)
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["scans"], [])

    def test_vulnerabilities_deduplicate_exact_package_version_and_cve(self):
        high = {"VulnerabilityID": "CVE-test", "PkgName": "demo", "InstalledVersion": "1",
                "Severity": "HIGH", "FixedVersion": ""}
        critical = {**high, "Severity": "CRITICAL", "VulnerabilityID": "CVE-other"}
        report = {"SchemaVersion": 2, "Results": [
            {"Vulnerabilities": [high, critical]},
            {"Vulnerabilities": [{**high, "FixedVersion": "2"}]},
        ]}
        self.assertEqual(review.count_findings(report), {"high": 1, "critical": 1, "withFix": 1})
        with self.assertRaises(ValueError):
            review.count_findings({"SchemaVersion": 2})
        with self.assertRaises(ValueError):
            review.count_findings({"SchemaVersion": 2, "Results": [{"Vulnerabilities": [{}]}]})

    def test_scanner_uses_public_digest_and_no_github_token(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"GH_TOKEN": "fixture"}):
            output = Path(tmp)
            def scanner(command, **kwargs):
                self.assertEqual(command[-1], f"{review.IMAGE}@{A}")
                self.assertIn("remote", command)
                self.assertNotIn("GH_TOKEN", kwargs["env"])
                Path(command[command.index("--output") + 1]).write_text('{"SchemaVersion":2,"Results":[]}')
            with patch.object(review.subprocess, "run", side_effect=scanner):
                self.assertEqual(review.scan_digest("scanner", output, A)["high"], 0)

    def test_cross_version_architecture_conflict_never_reports_completed(self):
        def inspect(tag):
            return index() if tag == "1.0.0" else index(C, A)
        result = review.review(["1.0.0", "1.0.1"], inspect,
                               lambda _: {"high": 0, "critical": 0, "withFix": 0})
        self.assertEqual(result["status"], "incomplete")
        self.assertIn("architecture-conflict", [entry["stage"] for entry in result["errors"]])


class ShellReviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.bin = self.directory / "bin"
        self.bin.mkdir()
        self.env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}"}

    def fake(self, name, body):
        path = self.bin / name
        path.write_text("#!/usr/bin/env bash\nset -euo pipefail\n" + body + "\n")
        path.chmod(0o700)

    def run_script(self, script, output):
        return subprocess.run(["bash", str(SCRIPTS / script), str(output)], cwd=ROOT,
                              env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)

    def test_outdated_report_distinguishes_no_findings_findings_and_failure(self):
        self.fake("pnpm", "printf '%s' '{}'")
        output = self.directory / "clean.json"
        self.assertEqual(self.run_script("outdated-review.sh", output).returncode, 0)
        self.assertEqual(json.loads(output.read_text()), {})
        payload = {"demo": {"latest": "2", "current": "1", "isDeprecated": False,
                            "dependentPackages": [{"name": "server", "location": "/private/runner"},
                                                  {"name": "server", "location": "/private/runner"}]}}
        self.fake("pnpm", f"printf '%s' '{json.dumps(payload)}'\nexit 1")
        output = self.directory / "outdated.json"
        self.assertEqual(self.run_script("outdated-review.sh", output).returncode, 0)
        self.assertEqual(json.loads(output.read_text())["demo"]["dependentPackages"], [{"name": "server"}])
        self.fake("pnpm", "printf '%s' '{}'\nexit 1")
        output = self.directory / "failed.json"
        self.assertNotEqual(self.run_script("outdated-review.sh", output).returncode, 0)
        self.assertEqual(json.loads(output.read_text())["status"], "not-analyzed")

    def test_schema_review_runs_actual_comparator_and_rejects_bad_tag_without_download(self):
        self.fake("gh", "printf 'v4.0.0.1234\\n'")
        self.fake("curl", """
url=${@: -3:1}
[[ "$url" =~ ^https://raw.githubusercontent.com/(Sonarr|Radarr)/(Sonarr|Radarr)/v4.0.0.1234/src/(Sonarr|Radarr).Api.V3/openapi.json$ ]]
printf '%s' '{"openapi":"3.1.0","paths":{}}' > "${@: -1}"
""")
        output = self.directory / "review"
        result = self.run_script("upstream-openapi-review.sh", output)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        for kind in ("sonarr", "radarr"):
            item = json.loads((output / f"{kind}.json").read_text())
            self.assertEqual(item["status"], "review-needed")
            self.assertEqual(item["releaseTag"], "v4.0.0.1234")
            self.assertEqual(len(item["schemaSha256"]), 64)
        self.fake("gh", "printf '%s' '../malicious'")
        self.fake("curl", f"touch '{self.directory / 'unexpected'}'\nexit 1")
        output = self.directory / "invalid"
        self.assertNotEqual(self.run_script("upstream-openapi-review.sh", output).returncode, 0)
        self.assertFalse((self.directory / "unexpected").exists())

    def test_schema_no_difference_success_is_distinct_from_failed_comparison(self):
        self.fake("gh", "printf 'v4.0.0.1234\\n'")
        self.fake("curl", """printf '%s' '{"openapi":"3.1.0","paths":{}}' > "${@: -1}" """)
        self.fake("node", """printf '%s' '{"status":"no-difference-found","observations":[]}'""")
        output = self.directory / "same"
        self.assertEqual(self.run_script("upstream-openapi-review.sh", output).returncode, 0)
        self.fake("node", """printf '%s' '{"status":"not-analyzed"}'; exit 2""")
        output = self.directory / "failed"
        self.assertNotEqual(self.run_script("upstream-openapi-review.sh", output).returncode, 0)
        self.assertEqual(json.loads((output / "radarr.json").read_text())["status"], "not-analyzed")


class WorkflowReviewTests(unittest.TestCase):
    def test_browser_setup_is_bounded_without_starving_mandatory_evidence(self):
        ci = (ROOT / ".github/workflows/ci.yml").read_text()
        acceptance = ci.split("\n  acceptance-evidence:\n", 1)[1].split("\n  dependency-audit:\n", 1)[0]
        setup = acceptance.split("Install all pinned Playwright browsers and system dependencies", 1)[1]
        job_timeout = int(acceptance.split("    timeout-minutes: ", 1)[1].splitlines()[0])
        setup_timeout = int(setup.split("        timeout-minutes: ", 1)[1].splitlines()[0])
        self.assertGreaterEqual(setup_timeout, 20)
        self.assertGreaterEqual(job_timeout - setup_timeout, 10)
        self.assertIn("run: pnpm exec playwright install --with-deps chromium firefox webkit", setup)
        self.assertIn("run: pnpm test:accessibility --workers=2", setup)
        self.assertNotIn("continue-on-error", acceptance)
        self.assertIn("ACCEPTANCE_EVIDENCE: ${{ needs.acceptance-evidence.result }}", ci)
        self.assertIn('test "$ACCEPTANCE_EVIDENCE" = success', ci)

    def test_periodic_jobs_do_not_publish_and_never_cancel_candidate_release(self):
        workflows = ROOT / ".github/workflows"
        daily = (workflows / "published-image-review.yml").read_text()
        upstream = (workflows / "upstream-review.yml").read_text()
        for contents in (daily, upstream):
            self.assertIn("schedule:", contents)
            self.assertIn("contents: read", contents)
            self.assertIn("persist-credentials: false", contents)
            self.assertIn("cancel-in-progress: false", contents)
            for forbidden in ("packages: write", "contents: write", "issues: write", "docker push", "gh release create"):
                self.assertNotIn(forbidden, contents)
        for workflow in ("ci.yml", "sonarr-compat.yml"):
            contents = (workflows / workflow).read_text()
            self.assertIn("schedule:", contents)
            self.assertIn("cancel-in-progress: ${{ github.event_name == 'pull_request' }}", contents)
        candidate = (workflows / "candidate.yml").read_text()
        self.assertNotIn("\n  schedule:", candidate)
        self.assertIn("cancel-in-progress: false", candidate)


if __name__ == "__main__":
    unittest.main()
