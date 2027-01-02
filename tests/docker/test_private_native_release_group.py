from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = (ROOT / ".github/workflows/sonarr-compat.yml").read_text()
HARNESS = (ROOT / "apps/server/test/sonarr-binary-compat.mjs").read_text()


class NativeReleaseGroupCI(unittest.TestCase):
    def test_release_group_has_its_own_pinned_isolated_runner(self):
        matrix = WORKFLOW.split("      matrix:\n", 1)[1].split("    runs-on:", 1)[0]
        self.assertIn("kind: sonarr", matrix)
        self.assertIn("kind: radarr", matrix)
        self.assertIn("kind: mixed", matrix)
        group = matrix.split("kind: release-group", 1)[1]
        self.assertIn("version: 4.0.20.3014", group)
        self.assertIn("peer_version: 7.0.3.10918", group)
        self.assertIn("1fc48544b5a3401b2fc3df8d0642c1e6a73a28e41a351169edd9cd8f54770db5", group)
        self.assertIn("1737e72150ea991c8f224fcf529c419b7e6c567ba672cbf27a61f11c9a51fe8e", group)
        self.assertIn("sudo unshare --net", WORKFLOW)
        self.assertIn("exec setpriv", WORKFLOW)
        self.assertIn('if [[ "$kind" == mixed || "$kind" == release-group ]]; then', WORKFLOW)
        self.assertIn("test \"$(ip -o link show | wc -l)\" -eq 1", WORKFLOW)
        self.assertIn("ARRPILOT_CHECK_PACKAGED_NATIVE", WORKFLOW)
        self.assertIn("sha256sum --check", WORKFLOW)

    def test_group_only_runner_proves_both_cases_and_preserves_ordinary_mixed_path(self):
        group = HARNESS.split('if (kind === "release-group") {', 1)[1].split('} else if (kind === "mixed") {', 1)[0]
        self.assertIn('assertNativeReleaseGroupWorkflow("radarr"', group)
        self.assertIn('assertNativeReleaseGroupWorkflow("sonarr"', group)
        self.assertIn("dropReply: true", group)
        self.assertEqual(group.count("syntheticGroupGrab: true"), 2)
        mixed = HARNESS.split('} else if (kind === "mixed") {', 1)[1]
        self.assertIn('assertNativeReleaseGrabWorkflow("radarr"', mixed)
        self.assertIn('assertNativeReleaseGrabWorkflow("sonarr"', mixed)
        self.assertIn("await runMixed(binary, version, peerBinary, peerVersion);", mixed)
        self.assertIn("await runMixed(binary, version, peerBinary, peerVersion, true);", mixed)
        self.assertIn("productionBatchOAuth: true", mixed)
