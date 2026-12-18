import importlib.util
from pathlib import Path
import unittest


script = Path(__file__).with_name("private-trial-summary.py")
spec = importlib.util.spec_from_file_location("private_trial_summary", script)
summary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summary)


class PrivateTrialSummaryTests(unittest.TestCase):
    def test_only_declared_evidence_for_both_platforms(self):
        for platform in ("linux/amd64", "linux/arm64"):
            with self.subTest(platform=platform):
                report = summary.render("1" * 40, platform)
                self.assertIn(f"`{platform}`", report)
                self.assertIn("1" * 40, report)
                self.assertEqual(report.count("| Passed |"), 6)
                self.assertIn("Not tested by this job: Docker Desktop, Claude or ChatGPT", report)
                self.assertNotIn("https:", report)

    def test_rejects_bad_revision_without_echoing_input(self):
        with self.assertRaisesRegex(ValueError, "^Invalid checked-out revision$"):
            summary.render("1" * 40 + "\nsecret", "linux/amd64")

    def test_rejects_unproven_platform_without_echoing_input(self):
        for value in ("windows/amd64", "linux/arm64\nsecret"):
            with self.subTest(value=value), self.assertRaisesRegex(
                ValueError, "^Unsupported native trial platform$"
            ):
                summary.render("1" * 40, value)
