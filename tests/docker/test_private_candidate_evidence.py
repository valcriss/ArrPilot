import importlib.util
import json
from pathlib import Path
import subprocess
import sys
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
