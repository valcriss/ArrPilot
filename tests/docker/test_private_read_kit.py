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


if __name__ == "__main__":
    unittest.main()
