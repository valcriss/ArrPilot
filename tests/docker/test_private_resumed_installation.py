"""Check the transfer rehearsal's resumed-directory guard without Docker."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


GUARD = Path(__file__).with_name("verify-resumed-private-kit.sh").resolve()


class ResumedInstallation(unittest.TestCase):
    def test_requires_exact_resumed_files_and_private_environment(self):
        for case in ("intact", "modified", "extra", "script-link",
                     "env-link", "env-hardlink", "env-mode", "directory-mode"):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                reference = root / "reference"
                resumed = root / "resumed"
                for directory in (reference, resumed):
                    directory.mkdir(mode=0o700)
                    (directory / "arrpilot-local.py").write_text("# fixture\n")
                    (directory / "REVISION").write_text("example\n")
                env = resumed / ".env"
                env.write_text("SYNTHETIC=true\n")
                env.chmod(0o600)
                if case == "modified":
                    (resumed / "REVISION").write_text("changed\n")
                elif case == "extra":
                    (resumed / "unexpected.json").touch()
                elif case == "script-link":
                    script = resumed / "arrpilot-local.py"
                    script.unlink()
                    script.symlink_to(reference / script.name)
                elif case == "env-link":
                    outside = root / "outside.env"
                    env.rename(outside)
                    env.symlink_to(outside)
                elif case == "env-hardlink":
                    os.link(env, root / "outside.env")
                elif case == "env-mode":
                    env.chmod(0o644)
                elif case == "directory-mode":
                    resumed.chmod(0o755)
                before = {
                    file.name: (file.lstat(), file.read_bytes())
                    for file in resumed.iterdir()
                }
                check = subprocess.run(
                    ["bash", str(GUARD), str(reference), str(resumed)],
                    capture_output=True, timeout=5,
                )
                self.assertEqual(check.returncode == 0, case == "intact")
                self.assertEqual(check.stdout, b"")
                self.assertNotIn(b"SYNTHETIC", check.stderr)
                after = {
                    file.name: (file.lstat(), file.read_bytes())
                    for file in resumed.iterdir()
                }
                self.assertEqual(before.keys(), after.keys())
                for name, (metadata, payload) in before.items():
                    actual_metadata, actual_payload = after[name]
                    self.assertEqual(payload, actual_payload)
                    self.assertEqual(metadata.st_mtime_ns, actual_metadata.st_mtime_ns)
                    self.assertEqual(metadata.st_mode, actual_metadata.st_mode)
