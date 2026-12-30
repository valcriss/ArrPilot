"""Contract checks for the manual native fixture workflow, never release writes."""
from pathlib import Path
import re
import textwrap
import unittest

ROOT = Path(__file__).resolve().parents[2]


class FixtureWorkflow(unittest.TestCase):
    def setUp(self):
        self.text = (ROOT / ".github/workflows/version-fixture.yml").read_text()

    def test_only_manual_trigger_and_read_permissions(self):
        trigger = self.text.split("\non:\n", 1)[1].split("\n#", 1)[0]
        self.assertIn("  workflow_dispatch:", trigger)
        self.assertNotIn("push:", trigger)
        self.assertNotIn("pull_request:", trigger)
        self.assertNotIn("schedule:", trigger)
        self.assertNotIn(": write", self.text)
        self.assertNotIn("docker push", self.text)
        self.assertNotIn("gh release", self.text)
        self.assertNotIn("upload-artifact", self.text)
        self.assertNotIn("secrets.", self.text)
        self.assertEqual(len(re.findall(r"uses: actions/[a-z-]+@[0-9a-f]{40}\n", self.text)), 2)

    def test_native_lanes_hold_exact_source_and_require_verified_main_ci(self):
        self.assertIn('test "$REVISION" = "$GITHUB_SHA"', self.text)
        self.assertIn('.protected==true and .commit.sha==$rev', self.text)
        self.assertIn('.event=="push"', self.text)
        self.assertIn('.total_count==13 and (.jobs|length)==13', self.text)
        self.assertIn('.name=="ci-gate"', self.text)
        self.assertIn("needs: verify", self.text)
        self.assertIn("ubuntu-24.04-arm", self.text)
        self.assertIn("arch: amd64", self.text)
        self.assertIn("arch: arm64", self.text)
        self.assertIn("ref: ${{ needs.verify.outputs.revision }}", self.text)
        body = textwrap.dedent(self.text.rsplit("        run: |\n", 1)[1])
        self.assertIn("bash docker/build-private-read-images.sh --version-fixture 1.10.2", body)
        self.assertIn("bash tests/docker/version-fixture-smoke.sh 1.10.2", body)
        self.assertIn("git diff --exit-code", body)


if __name__ == "__main__":
    unittest.main()
