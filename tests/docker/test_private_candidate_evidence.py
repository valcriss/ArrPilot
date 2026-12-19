import gzip
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("private-candidate-evidence.py")
SPEC = importlib.util.spec_from_file_location("private_candidate_evidence", SCRIPT)
EVIDENCE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(EVIDENCE)
REV = "1" * 40


def manifest(arch, server, initializer, archive):
    return {"revision": REV, "platform": f"linux/{arch}",
            "server": {"id": f"sha256:{server * 64}", "ref": "excluded"},
            "initializer": {"id": f"sha256:{initializer * 64}"},
            "archive": {"sha256": archive * 64}}


def evidence(arch, server, initializer, archive, attempt="1"):
    data = manifest(arch, server, initializer, archive)
    return EVIDENCE.record(data, REV, data["platform"], "123", attempt,
                           initializer * 64, "f" * 64)


class PrivateCandidateEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.amd = evidence("amd64", "a", "b", "c")
        self.arm = evidence("arm64", "d", "e", "0", "2")

    def test_order_is_stable_and_failed_job_retry_does_not_invalidate_other_arch(self):
        paired = EVIDENCE.compare(REV, "123", self.arm, self.amd)
        self.assertEqual(paired["records"], [self.amd, self.arm])
        self.assertEqual(paired["status"], "matching-native-private-rehearsals")
        self.assertFalse(paired["releaseReady"])
        self.assertNotIn("ref", self.amd)

    def test_rejects_mixed_scope_and_reused_identities(self):
        for other in (self.amd, dict(self.arm, runId="124"),
                      dict(self.arm, revision="2" * 40),
                      dict(self.arm, serverId=self.amd["initializerId"]),
                      dict(self.arm, archiveSha256=self.amd["archiveSha256"]),
                      dict(self.arm, manifestSha256=self.amd["manifestSha256"]),
                      dict(self.arm, platform="windows/arm64"),
                      dict(self.arm, unexpected="private")):
            with self.subTest(other=other), self.assertRaises(ValueError):
                EVIDENCE.compare(REV, "123", self.amd, other)

    def test_rejects_unexpected_transfer_manifest(self):
        with self.assertRaisesRegex(ValueError, "does not match"):
            EVIDENCE.record(manifest("amd64", "a", "b", "c"), REV, "linux/arm64",
                            "123", "1", "4" * 64, "5" * 64)

    def test_unknown_duplicate_and_oversized_input_are_rejected_generically(self):
        with tempfile.TemporaryDirectory() as root:
            a = Path(root) / "amd.json"
            b = Path(root) / "arm.json"
            a.write_text(json.dumps(self.amd), encoding="utf-8")
            for invalid in ('{"key":"private","key":"private"}', "8" * 16385,
                            json.dumps(dict(self.arm, url="private"))):
                b.write_text(invalid, encoding="utf-8")
                result = subprocess.run([sys.executable, SCRIPT, "compare", REV, "123", a, b],
                                        capture_output=True, check=False)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, b"")
                self.assertNotIn(b'"private"', result.stderr)

    def test_record_command_creates_once_and_does_not_overwrite(self):
        with tempfile.TemporaryDirectory() as root:
            data = Path(root) / "manifest.json"
            result = Path(root) / "receipt.json"
            data.write_text(json.dumps(manifest("amd64", "a", "b", "c")), encoding="utf-8")
            argv = [sys.executable, SCRIPT, "record", data, REV, "linux/amd64",
                    "123", "1", "b" * 64, "f" * 64, result]
            subprocess.run(argv, capture_output=True, check=True)
            self.assertEqual(json.loads(result.read_text(encoding="utf-8")), self.amd)
            self.assertEqual(subprocess.run(argv, capture_output=True).returncode, 2)
            self.assertEqual(json.loads(result.read_text(encoding="utf-8")), self.amd)


class OciCandidateEvidenceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.blob_dir = self.root / "blobs" / "sha256"
        self.blob_dir.mkdir(parents=True)
        (self.root / "oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}', encoding="utf-8")
        self.amd, a = self.fixture("amd64", "a", "b", "c")
        self.arm, b = self.fixture("arm64", "d", "e", "0")
        self.index = {"schemaVersion": 2, "mediaType": EVIDENCE.OCI_INDEX,
                      "manifests": [b, a]}

    def saved_proofs(self):
        rows = {"linux/amd64": self.amd, "linux/arm64": self.arm}
        proofs = []
        for item in self.index["manifests"]:
            arch = item["platform"]["architecture"]
            row = rows["linux/" + arch]
            proof = {key: row[key] for key in
                     ("platform", "revision", "runId", "runAttempt", "archiveSha256")}
            proofs.append(dict(proof, status="tested-runtime-verified-in-docker-save",
                               releaseReady=False, verifiedLayers=1, manifestSize=item["size"],
                               manifestDigest=item["digest"], testedConfigDigest=row["serverId"]))
        return proofs

    def test_assemble_saved_index_is_reproducible_and_matches_local_metadata(self):
        proofs = self.saved_proofs()
        args = (REV, "123", self.amd, self.arm)
        raw = EVIDENCE.assemble_saved_index(*args, proofs)
        self.assertEqual(raw, EVIDENCE.assemble_saved_index(*args, list(reversed(proofs))))
        (self.root / "index.json").write_bytes(raw)
        checked = EVIDENCE.verify_oci(*args, self.root, EVIDENCE.content_digest(raw))
        self.assertFalse(checked["releaseReady"])
        self.assertEqual([x["platform"] for x in checked["platforms"]], ["linux/amd64", "linux/arm64"])

    def test_assemble_saved_index_refuses_mixed_or_duplicate_proofs(self):
        a, b = self.saved_proofs()
        for other in (a, dict(b, runAttempt="3"), dict(b, archiveSha256="0" * 64),
                      dict(b, testedConfigDigest=a["testedConfigDigest"]),
                      dict(b, manifestDigest=a["manifestDigest"]), dict(b, manifestSize=True),
                      dict(b, releaseReady=True)):
            with self.subTest(other=other), self.assertRaises(ValueError):
                EVIDENCE.assemble_saved_index(REV, "123", self.amd, self.arm, [a, other])

    def test_ci_uses_latest_complete_pair_per_arch_and_rejects_partial_retry(self):
        receipts = {"amd64": self.amd, "arm64": self.arm}
        proofs = {item["platform"].split("/")[1]: item for item in self.saved_proofs()}
        root = self.root / "artifacts"
        root.mkdir()

        def save(kind, arch, attempt, data):
            folder = root / f"arrpilot-{kind}-{arch}-{attempt}"
            folder.mkdir()
            (folder / f"arrpilot-{kind}.json").write_text(json.dumps(data), encoding="utf-8")

        for arch in receipts:
            save("private-candidate", arch, 1, receipts[arch])
            save("saved-oci", arch, 1, proofs[arch])
        save("private-candidate", "amd64", 2, dict(self.amd, runAttempt="2"))
        args = (REV, "123", "2", root)
        with self.assertRaisesRegex(ValueError, "missing a receipt or proof"):
            EVIDENCE.assemble_ci_index(*args)
        save("saved-oci", "amd64", 2, dict(proofs["amd64"], runAttempt="2"))
        expected = EVIDENCE.assemble_saved_index(REV, "123", self.amd, self.arm, self.saved_proofs())
        output = self.root / "candidate.json"
        result = subprocess.run([sys.executable, SCRIPT, "assemble-ci-index", *args, output],
                                capture_output=True, check=True)
        self.assertEqual(expected, output.read_bytes())
        self.assertEqual(json.loads(result.stdout)["indexDigest"], EVIDENCE.content_digest(expected))
        self.assertFalse(json.loads(result.stdout)["releaseReady"])

    def blob(self, content, media):
        raw = json.dumps(content, sort_keys=True).encode()
        digest = EVIDENCE.content_digest(raw)
        (self.blob_dir / digest[7:]).write_bytes(raw)
        return {"mediaType": media, "digest": digest, "size": len(raw)}

    def fixture(self, arch, role, init, archive, revision=REV):
        desc = self.blob({
            "architecture": arch, "os": "linux",
            "rootfs": {"type": "layers", "diff_ids": ["sha256:" + role * 64]},
            "config": {"Labels": {"org.opencontainers.image.revision": revision}},
        }, EVIDENCE.OCI_CONFIG)
        entry = self.blob({
            "schemaVersion": 2, "mediaType": EVIDENCE.OCI_MANIFEST, "config": desc,
            "layers": [{"size": 20, "digest": "sha256:" + init * 64,
                        "mediaType": EVIDENCE.OCI_LAYERS[1]}],
        }, EVIDENCE.OCI_MANIFEST)
        platform = {"os": "linux", "architecture": arch}
        if arch == "arm64":
            platform["variant"] = "v8"
        return dict(evidence(arch, role, init, archive), serverId=desc["digest"]), dict(
            entry, platform=platform)

    def write_index(self):
        raw = json.dumps(self.index).encode()
        (self.root / "index.json").write_bytes(raw)
        return EVIDENCE.content_digest(raw)

    def verify(self, expected=None, arm=None):
        actual = self.write_index()
        return EVIDENCE.verify_oci(REV, "123", self.amd, arm or self.arm,
                                   self.root, expected or actual)

    def test_retains_exact_runtime_manifest_and_config_for_each_native_platform(self):
        result = self.verify()
        self.assertEqual(result["status"], "matching-native-runtime-oci-descriptors")
        self.assertFalse(result["releaseReady"])
        self.assertEqual(result["platforms"], [
            {"platform": "linux/amd64", "manifestDigest": self.index["manifests"][1]["digest"],
             "testedConfigDigest": self.amd["serverId"]},
            {"platform": "linux/arm64", "manifestDigest": self.index["manifests"][0]["digest"],
             "testedConfigDigest": self.arm["serverId"]},
        ])

    def test_declines_wrong_index_or_corrupt_manifest(self):
        with self.assertRaisesRegex(ValueError, "index digest"):
            self.verify("sha256:" + "0" * 64)
        digest = self.index["manifests"][0]["digest"]
        (self.blob_dir / digest[7:]).write_bytes(b"corrupt")
        with self.assertRaisesRegex(ValueError, "digest or length"):
            self.verify()

    def test_declines_duplicate_and_unapproved_platforms(self):
        original = self.index["manifests"]
        for invalid in ([original[0], original[0]], [original[0]],
                        [dict(original[0], platform={"os": "linux", "architecture": "s390x"}),
                         original[1]], [dict(original[0], urls=["https://fixture.invalid"]),
                                        original[1]]):
            self.index["manifests"] = invalid
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                self.verify()

    def test_rebuild_even_with_same_platform_is_not_the_tested_config(self):
        alternate, desc = self.fixture("arm64", "8", "e", "0", "2" * 40)
        self.index["manifests"][0] = desc
        with self.assertRaisesRegex(ValueError, "was not the tested image"):
            self.verify()
        with self.assertRaisesRegex(ValueError, "metadata does not match"):
            self.verify(arm=alternate)

    def test_refuses_symlinked_config_blob(self):
        config = self.blob_dir / self.arm["serverId"][7:]
        target = self.root / "other.json"
        config.rename(target)
        config.symlink_to(target)
        with self.assertRaisesRegex(ValueError, "regular local metadata"):
            self.verify()

    def test_cli_verifies_local_layout_without_promoting_candidate(self):
        digest = self.write_index()
        first, second = self.root / "a.json", self.root / "b.json"
        first.write_text(json.dumps(self.amd), encoding="utf-8")
        second.write_text(json.dumps(self.arm), encoding="utf-8")
        proc = subprocess.run([sys.executable, SCRIPT, "verify-oci", REV, "123",
                               first, second, self.root, digest], capture_output=True, check=True)
        self.assertFalse(json.loads(proc.stdout)["releaseReady"])


class SavedCandidateTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.archive = Path(tmp.name) / "images.tar"

    def fixture(self, zipped=False, wrong_diff=False, wrong_blob=False, repeat=False, second=True):
        files = {}

        def add(data, media):
            raw = data if isinstance(data, bytes) else json.dumps(data).encode()
            digest = EVIDENCE.content_digest(raw)
            files["blobs/sha256/" + digest[7:]] = raw
            return {"mediaType": media, "digest": digest, "size": len(raw)}

        def image(payload):
            data = gzip.compress(payload, mtime=0) if zipped else payload
            layer = add(data, EVIDENCE.OCI_LAYERS[1 if zipped else 0])
            config = add({
                "architecture": "amd64", "os": "linux",
                "rootfs": {"type": "layers", "diff_ids": [
                    EVIDENCE.content_digest(b"wrong" if wrong_diff and payload.startswith(b"runtime") else payload)]},
                "config": {"Labels": {"org.opencontainers.image.revision": REV}},
            }, EVIDENCE.OCI_CONFIG)
            manifest = add({
                "schemaVersion": 2, "mediaType": EVIDENCE.OCI_MANIFEST,
                "config": config, "layers": [layer],
            }, EVIDENCE.OCI_MANIFEST)
            if wrong_blob:
                files["blobs/sha256/" + layer["digest"][7:]] = bytes(len(data))
            return manifest, config

        runtime, config = image(b"runtime layer bytes")
        manifests = [dict(runtime, platform={"os": "linux", "architecture": "amd64"})]
        if second:
            init, _ = image(b"initializer layer bytes")
            manifests.append(init)
        files["index.json"] = json.dumps({
            "schemaVersion": 2, "mediaType": EVIDENCE.OCI_INDEX, "manifests": manifests,
        }).encode()
        files["oci-layout"] = b'{"imageLayoutVersion":"1.0.0"}'
        with tarfile.open(self.archive, "w") as archive:
            for name, raw in files.items():
                entry = tarfile.TarInfo(name)
                entry.size = len(raw)
                archive.addfile(entry, io.BytesIO(raw))
            if repeat:
                extra = tarfile.TarInfo("index.json")
                extra.size = len(files["index.json"])
                archive.addfile(extra, io.BytesIO(files["index.json"]))
        return dict(evidence("amd64", "a", "b", "c"), serverId=config["digest"],
                    archiveSha256=EVIDENCE.content_digest(self.archive.read_bytes())[7:])

    def test_selects_runtime_and_authenticates_raw_and_gzip_layers(self):
        for zipped in (False, True):
            with self.subTest(zipped=zipped):
                expected = self.fixture(zipped=zipped)
                result = EVIDENCE.verify_saved(expected, self.archive)
                self.assertEqual(result["testedConfigDigest"], expected["serverId"])
                self.assertEqual(result["verifiedLayers"], 1)
                self.assertFalse(result["releaseReady"])

    def test_refuses_substituted_configuration_and_archive(self):
        received = self.fixture()
        with self.assertRaisesRegex(ValueError, "exactly one"):
            EVIDENCE.verify_saved(dict(received, serverId="sha256:" + "f" * 64), self.archive)
        with self.assertRaisesRegex(ValueError, "Archive differs"):
            EVIDENCE.verify_saved(dict(received, archiveSha256="f" * 64), self.archive)

    def test_refuses_duplicate_members_and_corrupted_or_mismatched_layers(self):
        for options, message in (({"repeat": True}, "Duplicate"),
                                 ({"wrong_blob": True}, "layer size or digest"),
                                 ({"zipped": True, "wrong_diff": True}, "ordered runtime diff")):
            with self.subTest(options=options), self.assertRaisesRegex(ValueError, message):
                EVIDENCE.verify_saved(self.fixture(**options), self.archive)

    def test_cli_writes_metadata_only(self):
        expected = self.fixture()
        receipt, output = self.archive.with_suffix(".json"), self.archive.with_suffix(".proof")
        receipt.write_text(json.dumps(expected), encoding="utf-8")
        subprocess.run([sys.executable, SCRIPT, "verify-saved", receipt, self.archive, output],
                       capture_output=True, check=True)
        proof = json.loads(output.read_text(encoding="utf-8"))
        self.assertEqual(proof["status"], "tested-runtime-verified-in-docker-save")
        self.assertEqual(proof["archiveSha256"], expected["archiveSha256"])
        self.assertNotIn("layer bytes", output.read_text(encoding="utf-8"))
