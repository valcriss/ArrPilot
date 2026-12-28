import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = json.loads((ROOT / "apps/server/package.json").read_text())["scripts"]
CI = (ROOT / ".github/workflows/ci.yml").read_text()


class OAuthCIIsolation(unittest.TestCase):
    def test_local_startup_keeps_the_complete_serial_sequence(self):
        self.assertEqual(SCRIPTS["test:startup"], "pnpm test:startup:pre-oauth && pnpm test:mcp-oauth-fixture && pnpm test:startup:post-oauth")
        self.assertEqual(SCRIPTS["test:mcp-oauth-fixture"], "node --test test/local-mcp-oauth-fixture.test.mjs test/local-private-oauth-sdk.test.mjs")
        self.assertEqual(SCRIPTS["test:startup:post-oauth"], "node --test test/command-ledger-coordinator.test.mjs")
        pre = SCRIPTS["test:startup:pre-oauth"]
        for item in ("test/startup-lease.test.mjs", "test/offline-bootstrap.test.mjs", "test/local-admin.test.mjs", "test/local-preview-serve.test.mjs", "pnpm test:setup", "pnpm test:sessions", "pnpm test:auth-storage", "pnpm test:local-enrollment", "pnpm test:fixture-digest-process", "pnpm test:sonarr-read-parity", "--test-coverage-lines=100"):
            self.assertIn(item, pre)
        self.assertNotIn("test:mcp-oauth-fixture", pre)

    def test_ci_separate_runner_preserves_both_required_paths(self):
        foundation, oauth = CI.split("  oauth-fixture:\n", 1)
        oauth = oauth.split("  browser:\n", 1)[0]
        self.assertIn("test:startup:pre-oauth", foundation)
        self.assertIn("test:startup:post-oauth", foundation)
        self.assertNotIn("test:mcp-oauth-fixture", foundation)
        self.assertIn("runs-on: ubuntu-latest", oauth)
        self.assertIn("pnpm install --frozen-lockfile", oauth)
        self.assertIn("- run: pnpm build", oauth)
        self.assertEqual(oauth.count("- run: pnpm --filter @arrpilot/server test:mcp-oauth-fixture"), 1)
        self.assertNotIn("continue-on-error", oauth)
        self.assertNotIn("if:", oauth)
        gate = CI.split("  ci-gate:\n", 1)[1]
        self.assertIn("quality,", gate)
        self.assertIn("oauth-fixture,", gate)
        self.assertIn("if: ${{ always() }}", gate)
        self.assertIn("OAUTH_FIXTURE: ${{ needs.oauth-fixture.result }}", gate)
        self.assertIn('test "$QUALITY" = success && test "$OAUTH_FIXTURE" = success', gate)
