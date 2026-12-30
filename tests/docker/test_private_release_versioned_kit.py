"""Versioned configuration archive tests, using temporary fake Git commits."""
from hashlib import sha256
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "versioned_kit", ROOT / "docker/release/build-versioned-kit.py")
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)
RUNTIME = "sha256:" + "a" * 64
INIT = "sha256:" + "b" * 64


class VersionedKit(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.git("init", "-q")
        for path in builder.kit.FILES:
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((ROOT / path).read_bytes())
        self.commit()
        self.revision = self.git("rev-parse", "HEAD")

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.root), *args],
                                       stderr=subprocess.DEVNULL, timeout=5).decode().strip()

    def commit(self):
        self.git("add", ".")
        self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.com",
                 "commit", "-qm", "fixture")

    def build(self, version="1.10.2", revision=None, runtime=RUNTIME, initializer=INIT):
        return builder.build(version, revision or self.revision, runtime, initializer, root=self.root)

    def test_exact_commit_digest_bindings_and_deterministic_checksum(self):
        (self.root / ".env").write_text("private-working-tree-value")
        (self.root / "docker-compose.yml").write_text("uncommitted-changes")
        value = self.build()
        self.assertEqual(value, self.build())
        self.assertNotIn(b"private-working-tree-value", value)
        with ZipFile(io.BytesIO(value)) as archive:
            self.assertEqual(set(archive.namelist()), {*builder.kit.FILES,
                             "REVISION", "VERSION", "release-kit.json", "SHA256SUMS"})
            self.assertEqual(archive.read("VERSION"), b"1.10.2\n")
            self.assertEqual(archive.read("REVISION"), (self.revision + "\n").encode())
            self.assertEqual(archive.read("docker-compose.yml"), (ROOT / "docker-compose.yml").read_bytes())
            env = archive.read(".env.example").decode()
            self.assertIn("ARRPILOT_VERSION=1.10.2\n", env)
            self.assertIn("ARRPILOT_IMAGE=ghcr.io/valcriss/arrpilot@" + RUNTIME, env)
            self.assertIn("ARRPILOT_INIT_IMAGE=ghcr.io/valcriss/arrpilot-initializer@" + INIT, env)
            self.assertIn("ARRPILOT_ENCRYPTION_KEY=\n", env)
            self.assertIn("ARRPILOT_SESSION_SECRET=\n", env)
            receipt = json.loads(archive.read("release-kit.json"))
            for key in ("releaseReady", "productionReady", "publicationAuthorized"):
                self.assertFalse(receipt[key])
            for line in archive.read("SHA256SUMS").decode().splitlines():
                digest, path = line.split("  ", 1)
                self.assertEqual(sha256(archive.read(path)).hexdigest(), digest)

    def test_zero_major_exact_version_has_no_latest(self):
        with ZipFile(io.BytesIO(self.build("0.9.0"))) as archive:
            self.assertIn(b"ARRPILOT_VERSION=0.9.0\n", archive.read(".env.example"))
            self.assertNotIn(b":latest", archive.read(".env.example"))

    def test_invalid_identity_rejected(self):
        for version in ("v1.2.3", "1.2.3-beta", "01.2.3", "1.2.3\n", "latest"):
            with self.subTest(version=version), self.assertRaises(ValueError):
                self.build(version)
        for runtime, initializer in ((RUNTIME, RUNTIME), ("latest", INIT),
                                     ("ghcr.io/valcriss/arrpilot-candidate@" + RUNTIME, INIT)):
            with self.subTest(runtime=runtime), self.assertRaises(ValueError):
                self.build(runtime=runtime, initializer=initializer)

    def test_dirty_secret_template_and_untracked_revision_are_refused(self):
        path = self.root / ".env.example"
        path.write_text(path.read_text().replace("ARRPILOT_ENCRYPTION_KEY=\n",
                                                  "ARRPILOT_ENCRYPTION_KEY=fixture-unsafe\n"))
        self.commit()
        with self.assertRaises(ValueError):
            self.build(revision=self.git("rev-parse", "HEAD"))
        with self.assertRaises(subprocess.SubprocessError):
            self.build(revision="f" * 40)


if __name__ == "__main__":
    unittest.main()
