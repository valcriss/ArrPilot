"""The real-client receipt cannot substitute local SDK or release evidence."""
import importlib.util
import json
import re
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("private-mcp-host-receipt.py")
SPEC = importlib.util.spec_from_file_location("mcp_host_receipt", SCRIPT)
RECEIPT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RECEIPT)
REVISION = "a" * 40
DIGEST = "sha256:" + "b" * 64
NOW = "2026-12-29T11:00:00Z"


def filled():
    receipt = RECEIPT.template(REVISION, DIGEST)
    for client in receipt["clients"].values():
        client.update(basis="manual-real-client", version="1.2.3", testedAt=NOW)
        client["observations"] = {key: "passed" for key in RECEIPT.ASSERTIONS}
        client["appObservations"] = {
            app: {key: "passed" for key in RECEIPT.APP_ASSERTIONS} for app in RECEIPT.APP_IDS
        }
    return receipt


class HostReceiptTests(unittest.TestCase):
    def summary(self, item):
        return RECEIPT.summarize(item, REVISION, DIGEST)

    def test_blank_template_is_not_a_test_result(self):
        item = RECEIPT.template(REVISION, DIGEST)
        result = self.summary(item)
        self.assertEqual(result["checklistState"], "incomplete")
        for host in result["clients"].values():
            self.assertEqual(set(host["scenarios"].values()), {"not-run"})
            self.assertEqual(set(host["remainingAssertions"]), set(RECEIPT.ASSERTIONS))
            self.assertFalse(host["versionKnown"])
            self.assertEqual(len(host["remainingAppAssertions"]),
                             len(RECEIPT.APP_IDS) * len(RECEIPT.APP_ASSERTIONS))
            self.assertEqual({app["status"] for app in host["apps"].values()}, {"not-run"})
        self.assertFalse(result["releaseReady"])
        self.assertFalse(result["realClientQualificationVerified"])

    def test_complete_manual_claims_never_prove_qualification_or_release(self):
        result = self.summary(filled())
        self.assertEqual(result["checklistState"], "all-assertions-declared-passed")
        self.assertEqual(result["schemaVersion"], 2)
        self.assertEqual(result["receiptSchemaVersion"], 2)
        for host in result["clients"].values():
            self.assertEqual(set(host["scenarios"].values()), {"passed"})
            self.assertEqual(host["remainingAssertions"], [])
            self.assertEqual(host["remainingAppAssertions"], [])
            self.assertEqual({app["status"] for app in host["apps"].values()}, {"passed"})
        self.assertEqual(result["evidenceBasis"], "operator-declared-not-independently-verified")
        self.assertFalse(result["releaseReady"])
        self.assertFalse(result["realClientQualificationVerified"])

    def test_host_without_app_is_not_green_even_with_text_fallback(self):
        item = filled()
        item["clients"]["Claude"]["observations"]["appSandboxView"] = "unsupported"
        for app in item["clients"]["Claude"]["appObservations"].values():
            app["web"] = "unsupported"
        result = self.summary(item)
        self.assertEqual(result["checklistState"], "incomplete")
        claude = result["clients"]["Claude"]
        self.assertEqual(claude["scenarios"]["C7"], "blocked")
        self.assertEqual(claude["capabilities"]["sameScopeTextFallback"], "passed")
        self.assertEqual(claude["remainingAssertions"], ["appSandboxView"])
        self.assertEqual(result["clients"]["ChatGPT"]["scenarios"]["C7"], "passed")

    def test_host_version_not_disclosed_remains_unknown(self):
        item = filled()
        item["clients"]["ChatGPT"]["version"] = "not-disclosed"
        result = self.summary(item)
        self.assertFalse(result["clients"]["ChatGPT"]["versionKnown"])
        self.assertEqual(result["checklistState"], "incomplete")

    def test_partial_and_failed_observations_are_separate(self):
        item = filled()
        obs = item["clients"]["Claude"]["observations"]
        obs["libraryAndCalendar"] = "not-run"
        obs["expiredReferenceRefresh"] = "failed"
        obs["nativeConfirmation"] = "blocked"
        result = self.summary(item)["clients"]["Claude"]
        self.assertEqual(result["scenarios"]["C2"], "incomplete")
        self.assertEqual(result["scenarios"]["C3"], "blocked")
        self.assertEqual(result["scenarios"]["C7"], "blocked")
        self.assertEqual(result["scenarios"]["C6"], "passed")

    def test_rejects_mixed_candidate_missing_host_unknown_fields(self):
        for change in (
            lambda item: item["candidate"].update(revision="c" * 40),
            lambda item: item["candidate"].update(runtimeIndexDigest="sha256:" + "d" * 64),
            lambda item: item["candidate"].update(url="never-echo"),
            lambda item: item["clients"].pop("Claude"),
            lambda item: item["clients"].update(SDK=item["clients"]["Claude"]),
            lambda item: item.update(schemaVersion=True),
            lambda item: item.update(data="real"),
            lambda item: item.update(approval="yes"),
        ):
            item = filled()
            change(item)
            with self.subTest(change=change), self.assertRaises(RECEIPT.Refused):
                self.summary(item)

    def test_no_fixture_or_unverified_date_as_real_client(self):
        for update in (
            {"basis": "sdk-fixture"}, {"basis": "not-executed"},
            {"testedAt": None}, {"testedAt": "2026-02-31T12:00:00Z"},
            {"testedAt": "2026-12-29T12:00:00+01:00"},
            {"version": None}, {"version": "https://private"},
            {"version": "token-123"}, {"surface": "simulated"},
            {"raw": "never-echo"},
        ):
            item = filled()
            item["clients"]["Claude"].update(update)
            with self.subTest(update=update), self.assertRaises(RECEIPT.Refused):
                self.summary(item)

    def test_unknown_and_malformed_assertion_rejected(self):
        for change in (
            lambda obs: obs.pop("appSandboxView"),
            lambda obs: obs.update(secret="never-echo"),
            lambda obs: obs.update(appSandboxView=True),
            lambda obs: obs.update(exactlyOneNativeEffect="unsupported"),
            lambda obs: obs.update(revocationDenied="not-run", noNativeCallAfterRevocation="passed"),
            lambda obs: obs.update(otherAccountWriteDenied="failed", deniedEffectAbsent="passed"),
            lambda obs: obs.update(explicitConfirmedTargetAndProfile="failed", exactlyOneNativeEffect="passed"),
        ):
            item = filled()
            change(item["clients"]["Claude"]["observations"])
            with self.subTest(change=change), self.assertRaises(RECEIPT.Refused):
                self.summary(item)

    def test_blank_cannot_claim_real_client_or_date(self):
        for update in ({"basis": "manual-real-client"}, {"testedAt": NOW}, {"version": "1.2.3"}):
            item = RECEIPT.template(REVISION, DIGEST)
            item["clients"]["Claude"].update(update)
            with self.assertRaises(RECEIPT.Refused):
                self.summary(item)

    def test_read_refuses_duplicate_keys_large_invalid_and_never_echoes(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "receipt.json"
            for data in (
                b'{"a":"never-echo","a":"same"}',
                b'{"a":NaN}',
                b'{"a":"never-echo"',
                b'[' * 1200 + b']' * 1200,
                b"x" * (RECEIPT.MAX_RECEIPT_BYTES + 1),
                b'\x80\xff',
            ):
                with self.subTest(data=data[:30]):
                    path.write_bytes(data)
                    with self.assertRaises(RECEIPT.Refused) as exc:
                        RECEIPT.read_receipt(path)
                    self.assertNotIn("never-echo", str(exc.exception))

    def test_cli_template_and_report_and_rejected_input(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "receipt.json"
            base = [sys.executable, str(SCRIPT)]
            template = subprocess.run(
                base + ["template", REVISION, DIGEST], check=True, capture_output=True)
            path.write_bytes(template.stdout)
            command = base + ["report", REVISION, DIGEST, str(path)]
            result = subprocess.run(command, check=True, capture_output=True)
            self.assertEqual(json.loads(result.stdout)["checklistState"], "incomplete")
            item = filled()
            item["clients"]["Claude"]["version"] = "never-echo"
            path.write_text(json.dumps(item), encoding="utf-8")
            result = subprocess.run(command, capture_output=True)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(result.stdout, b"")
            self.assertNotIn(b"never-echo", result.stderr)
            # Even a complete receipt must not be used as approval or release gate.
            path.write_text(json.dumps(filled()), encoding="utf-8")
            result = subprocess.run(command, check=True, capture_output=True)
            self.assertFalse(json.loads(result.stdout)["releaseReady"])

    def test_manual_documentation_maps_each_assertion_to_exact_scenario(self):
        doc = (SCRIPT.parents[2] / "docs/real-client-acceptance-receipt.md").read_text(
            encoding="utf-8"
        )
        rows = [line.split("|") for line in doc.splitlines() if line.startswith("| C")]
        keys = {}
        for row in rows:
            scenario, assertion = row[1].strip(), row[2].strip().strip("`")
            self.assertNotIn(assertion, keys)
            keys[assertion] = scenario
        expected = {key: scenario for scenario, group in RECEIPT.SCENARIOS.items()
                    for key in group}
        self.assertEqual(keys, expected)

    def test_matrix_matches_all_v1_registry_resource_ids(self):
        registry = (SCRIPT.parents[2] / "apps/server/src/http/local-mcp-library-app.ts").read_text(
            encoding="utf-8"
        )
        resources = re.findall(r'ui://arrpilot/([a-z-]+)\.html', registry)
        self.assertEqual(len(resources), len(set(resources)))
        self.assertEqual(set(resources), set(RECEIPT.APP_IDS))
        self.assertEqual(len(RECEIPT.APP_IDS), 13)

    def test_aggregate_pass_requires_each_app_not_only_generic_claim(self):
        for aggregate, assertion in RECEIPT.APP_AGGREGATES.items():
            for outcome in ("blocked", "failed", "not-run"):
                item = filled()
                item["clients"]["Claude"]["appObservations"]["series-preparation"][assertion] = outcome
                with self.subTest(aggregate=aggregate, outcome=outcome), self.assertRaises(RECEIPT.Refused):
                    self.summary(item)
                item["clients"]["Claude"]["observations"][aggregate] = outcome
                result = self.summary(item)
                self.assertEqual(result["checklistState"], "incomplete")
                self.assertEqual(result["clients"]["Claude"]["remainingAppAssertions"],
                                 ["series-preparation." + assertion])
                self.assertEqual(result["clients"]["ChatGPT"]["remainingAppAssertions"], [])

    def test_revocation_is_required_for_each_app_even_generic_denial_passed(self):
        item = filled()
        claude = item["clients"]["Claude"]
        claude["appObservations"]["release-observation"]["revocation"] = "failed"
        result = self.summary(item)
        self.assertEqual(result["checklistState"], "incomplete")
        self.assertEqual(result["clients"]["Claude"]["scenarios"]["C6"], "passed")
        self.assertEqual(result["clients"]["Claude"]["scenarios"]["C7"], "blocked")
        self.assertEqual(result["clients"]["Claude"]["apps"]["release-observation"]["status"], "blocked")

    def test_app_specific_basis_and_unknown_fields_refused(self):
        for change in (
            lambda apps: apps.pop("library-overview"),
            lambda apps: apps.update(other={"web": "passed"}),
            lambda apps: apps["library-overview"].pop("web"),
            lambda apps: apps["library-overview"].update(url="private-unknown"),
            lambda apps: apps["library-overview"].update(web=True),
            lambda apps: apps["library-overview"].update(textFallback="unsupported"),
            lambda apps: apps["library-overview"].update(revocation="unsupported"),
        ):
            item = filled()
            change(item["clients"]["Claude"]["appObservations"])
            with self.subTest(change=change), self.assertRaises(RECEIPT.Refused) as exc:
                self.summary(item)
            self.assertNotIn("private-unknown", str(exc.exception))
        item = RECEIPT.template(REVISION, DIGEST)
        item["clients"]["Claude"]["appObservations"]["movie-lookup"]["web"] = "passed"
        with self.assertRaises(RECEIPT.Refused):
            self.summary(item)
        item["clients"]["Claude"].update(basis="manual-real-client", version="1.2.3", testedAt=NOW)
        self.assertEqual(self.summary(item)["clients"]["Claude"]["scenarios"]["C7"], "incomplete")

    def test_unsupported_claim_with_positive_app_evidence_refused(self):
        item = filled()
        item["clients"]["Claude"]["observations"]["mobileView"] = "unsupported"
        with self.assertRaises(RECEIPT.Refused):
            self.summary(item)

    def test_legacy_generic_receipt_never_proves_per_app_acceptance(self):
        item = filled()
        item["schemaVersion"] = 1
        for client in item["clients"].values():
            del client["appObservations"]
        result = self.summary(item)
        self.assertEqual(result["schemaVersion"], 2)
        self.assertEqual(result["receiptSchemaVersion"], 1)
        self.assertEqual(result["checklistState"], "incomplete")
        for host in result["clients"].values():
            self.assertEqual(host["scenarios"]["C7"], "incomplete")
            self.assertEqual(host["appEvidence"], "legacy-matrix-missing")
        self.assertFalse(result["realClientQualificationVerified"])
        self.assertFalse(result["releaseReady"])

    def test_templates_are_independent_and_reject_bad_candidate(self):
        item = RECEIPT.template(REVISION, DIGEST)
        item["clients"]["Claude"]["observations"]["httpsDiscovery"] = "failed"
        self.assertEqual(item["clients"]["ChatGPT"]["observations"]["httpsDiscovery"], "not-run")
        for revision, digest in (("bad", DIGEST), (REVISION, "latest"), (REVISION.upper(), DIGEST)):
            with self.assertRaises(RECEIPT.Refused):
                RECEIPT.template(revision, digest)


if __name__ == "__main__":
    unittest.main()
