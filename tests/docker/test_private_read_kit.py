import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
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
            ".env.example": ".env.example",
            "README.md": "docker/private-read-kit/README.md",
            "docker-compose.yml": "docker-compose.yml",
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

    def test_refuses_missing_revision_and_does_not_replace_files(self):
        bad = self.package("bad.zip", "not-a-revision")
        self.assertNotEqual(bad.returncode, 0)
        self.assertFalse((self.work / "bad.zip").exists())
        existing = self.work / "existing.zip"
        existing.write_bytes(b"keep")
        self.assertNotEqual(self.package(existing.name).returncode, 0)
        self.assertEqual(existing.read_bytes(), b"keep")


if __name__ == "__main__":
    unittest.main()
