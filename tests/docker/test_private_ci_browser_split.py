"""Both complete Playwright projects stay mandatory after job isolation."""
import json
import re
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
CI = (ROOT / ".github/workflows/ci.yml").read_text()
CONFIG = (ROOT / "playwright.config.ts").read_text()
SCRIPTS = json.loads((ROOT / "package.json").read_text())["scripts"]


class BrowserCIIsolation(unittest.TestCase):
    def test_matrix_has_every_configured_project_and_unfiltered_script(self):
        browser = CI.split("  browser:\n", 1)[1].split("  acceptance-evidence:\n", 1)[0]
        self.assertIn("runs-on: ubuntu-latest", browser)
        self.assertIn("fail-fast: false", browser)
        matrix = re.search(r"^\s*project: \[([^\]]+)\]$", browser, re.M)
        self.assertIsNotNone(matrix)
        matrix_projects = [part.strip() for part in matrix.group(1).split(",")]
        config_projects = re.findall(r'name: "([^"]+)"', CONFIG)
        self.assertEqual(matrix_projects, config_projects)
        self.assertEqual(matrix_projects, ["chromium", "chromium-mobile"])
        self.assertEqual(len(set(matrix_projects)), len(matrix_projects))
        self.assertEqual(SCRIPTS["test:e2e"], "playwright test")
        self.assertIn('pnpm test:e2e --project="$BROWSER_PROJECT"', browser)
        self.assertIn("BROWSER_PROJECT: ${{ matrix.project }}", browser)
        self.assertNotIn("--grep", browser)
        self.assertNotIn("--last-failed", browser)
        self.assertNotIn("continue-on-error", browser)
        self.assertIn("pnpm install --frozen-lockfile", browser)
        self.assertIn("pnpm build", browser)
        self.assertIn("timeout-minutes: 25", browser)

    def test_gate_requires_matrix_success_and_artifacts_do_not_collide(self):
        browser = CI.split("  browser:\n", 1)[1].split("  acceptance-evidence:\n", 1)[0]
        gate = CI.split("  ci-gate:\n", 1)[1]
        self.assertIn("browser,", gate)
        self.assertIn("BROWSER: ${{ needs.browser.result }}", gate)
        self.assertIn('test "$BROWSER" = success', gate)
        self.assertIn("if: ${{ always() }}", gate)
        self.assertIn("playwright-smoke-${{ matrix.project }}", browser)
        self.assertIn("arrpilot-web-previews-${{ matrix.project }}", browser)
        self.assertIn("if-no-files-found: error", browser)
        for screenshot in ("arrpilot-preview.png", "mcp-selection.png", "arrpilot-local-setup.png", "arrpilot-installation-diagnostics.png"):
            self.assertIn(screenshot, browser)
