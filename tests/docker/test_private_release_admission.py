"""Fictitious GitHub observations only: no tag, API or registry writes."""
import copy
import importlib.util
from pathlib import Path
import unittest

PATH = Path(__file__).resolve().parents[2] / "docker/release/release-admission.py"
SPEC = importlib.util.spec_from_file_location("release_admission", PATH)
admission = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(admission)
REPO = admission.REPO
REV = "a" * 40
TAG = "b" * 40
MAIN = "c" * 40
REF = "refs/tags/1.10.2"


def fixture():
    return [
        {"event": "push", "repository": REPO, "ref": REF, "after": TAG,
         "created": True, "deleted": False, "forced": False},
        {"repository": REPO, "ref": REF, "object": TAG, "commit": REV, "protected": True},
        {"repository": REPO, "name": "main", "commit": MAIN, "protected": True},
        {"repository": REPO, "base": REV, "head": MAIN, "mergeBase": REV, "status": "ahead"},
        {"id": 42, "run_attempt": 2, "repository": REPO, "head_repository": REPO,
         "event": "push", "head_sha": REV, "head_branch": "main",
         "path": ".github/workflows/ci.yml", "status": "completed", "conclusion": "success"},
        [{"name": name, "run_id": 42, "run_attempt": 2, "head_sha": REV,
          "workflow_name": "CI", "status": "completed",
          "conclusion": "success"} for name in sorted(admission.REQUIRED)],
    ]


class AdmissionTests(unittest.TestCase):
    def test_build_only_for_owned_protected_tag_and_exact_ci(self):
        value = admission.admit(*fixture(), jobs_complete=True)
        self.assertEqual(value["version"], "1.10.2")
        self.assertEqual(value["revision"], REV)
        self.assertFalse(value["releaseReady"])
        self.assertFalse(value["publicationAuthorized"])

    def test_current_main_and_lightweight_tag(self):
        event, tag, branch, ancestry, ci, jobs = fixture()
        event["after"] = tag["object"] = REV
        branch["commit"] = ancestry["head"] = REV
        ancestry["status"] = "identical"
        self.assertEqual(admission.admit(event, tag, branch, ancestry, ci, jobs,
                                         jobs_complete=True)["revision"], REV)

    def test_invalid_ref_and_event_rejected(self):
        for ref in ("refs/heads/main", "refs/tags/v1.10.2", "refs/tags/01.2.3",
                    "refs/tags/1.2.3-beta", "refs/tags/1.2.3\n", "refs/tags/1.2.٣"):
            value = fixture()
            value[0]["ref"] = value[1]["ref"] = ref
            with self.subTest(ref=ref), self.assertRaises(ValueError):
                admission.admit(*value, jobs_complete=True)
        for key, changed in (("created", False), ("deleted", True), ("forced", True),
                             ("event", "workflow_dispatch"), ("repository", "x/y")):
            value = fixture()
            value[0][key] = changed
            with self.subTest(key=key), self.assertRaises(ValueError):
                admission.admit(*value, jobs_complete=True)

    def test_tag_identity_ancestry_and_protection_fail_closed(self):
        for idx, key, changed in ((1, "protected", False), (1, "object", MAIN),
                                  (1, "commit", MAIN), (2, "protected", None),
                                  (2, "name", "feature"), (3, "mergeBase", TAG),
                                  (3, "status", "diverged"), (3, "head", TAG)):
            value = fixture()
            value[idx][key] = changed
            with self.subTest(key=key), self.assertRaises(ValueError):
                admission.admit(*value, jobs_complete=True)

    def test_ci_cannot_be_substituted(self):
        for key, changed in (("head_sha", MAIN), ("head_branch", "feature"),
                             ("event", "pull_request"), ("head_repository", "x/y"),
                             ("path", ".github/workflows/candidate.yml"),
                             ("conclusion", "failure"), ("status", "in_progress")):
            value = fixture()
            value[4][key] = changed
            with self.subTest(key=key), self.assertRaises(ValueError):
                admission.admit(*value, jobs_complete=True)

    def test_both_browser_projects_have_independent_mandatory_evidence(self):
        names = {"Chromium smoke (chromium)", "Chromium smoke (chromium-mobile)"}
        self.assertTrue(names <= admission.REQUIRED)
        self.assertNotIn("Chromium smoke", admission.REQUIRED)
        for missing in names:
            value = fixture()
            job = next(item for item in value[5] if item["name"] == missing)
            job["name"] = "Chromium smoke"
            with self.subTest(missing=missing), self.assertRaises(ValueError):
                admission.admit(*value, jobs_complete=True)
        for failed in names:
            value = fixture()
            job = next(item for item in value[5] if item["name"] == failed)
            job["conclusion"] = "cancelled"
            with self.subTest(failed=failed), self.assertRaises(ValueError):
                admission.admit(*value, jobs_complete=True)

    def test_every_required_latest_attempt_job_must_succeed(self):
        value = fixture()
        with self.assertRaises(ValueError):
            admission.admit(*value, jobs_complete=False)
        for name in admission.REQUIRED:
            missing = copy.deepcopy(value)
            missing[5] = [job for job in missing[5] if job["name"] != name]
            with self.subTest(name=name), self.assertRaises(ValueError):
                admission.admit(*missing, jobs_complete=True)
        for key, changed in (("run_attempt", 1), ("run_id", 43), ("conclusion", "skipped"),
                             ("status", "queued"), ("head_sha", MAIN), ("workflow_name", "Candidate")):
            invalid = copy.deepcopy(value)
            invalid[5][0][key] = changed
            with self.subTest(key=key), self.assertRaises(ValueError):
                admission.admit(*invalid, jobs_complete=True)
        value[5].append(copy.deepcopy(value[5][0]))
        with self.assertRaises(ValueError):
            admission.admit(*value, jobs_complete=True)


if __name__ == "__main__":
    unittest.main()
