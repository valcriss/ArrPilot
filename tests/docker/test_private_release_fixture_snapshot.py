"""Verify the disposable version transform without touching a real checkout."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "fixture_snapshot", ROOT / "docker/release/prepare-version-fixture.py")
fixture = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fixture)


class VersionFixtureSnapshot(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for key in fixture.evidence.PACKAGE_IDENTITIES:
            path = self.root / key
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes((ROOT / key).read_bytes())
        self.before = {
            key: (self.root / key).read_bytes() for key in fixture.evidence.PACKAGE_IDENTITIES
        }

    def prepare(self):
        fixture.prepare(self.root, "1.10.2", "a" * 40)

    def test_only_exact_manifest_versions_change(self):
        lock = self.root / "pnpm-lock.yaml"
        lock.write_text("unchanged-lock")
        self.prepare()
        for key, raw in self.before.items():
            expected = json.loads(raw)
            expected["version"] = "1.10.2"
            self.assertEqual(json.loads((self.root / key).read_bytes()), expected)
        self.assertEqual(lock.read_text(), "unchanged-lock")

    def test_checkout_is_refused_before_any_file_change(self):
        (self.root / ".git").mkdir()
        with self.assertRaises(ValueError):
            self.prepare()
        self.assertEqual({key: (self.root / key).read_bytes() for key in self.before}, self.before)

    def test_linked_manifest_fails_before_any_file_change(self):
        external = self.root / "other.json"
        path = self.root / "apps/server/package.json"
        original = path.read_bytes()
        external.write_bytes(original)
        path.unlink()
        for link in ("symlink", "hardlink"):
            with self.subTest(link=link):
                if link == "symlink":
                    path.symlink_to(external)
                else:
                    path.hardlink_to(external)
                with self.assertRaises(ValueError):
                    self.prepare()
                self.assertEqual(external.read_bytes(), original)
                self.assertEqual((self.root / "packages/core/package.json").read_bytes(),
                                 self.before["packages/core/package.json"])
                path.unlink()


if __name__ == "__main__":
    unittest.main()
