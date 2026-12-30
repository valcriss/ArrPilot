"""Offline publication policy: fixtures only; no registry or Git access."""

import importlib.util
from pathlib import Path
import sys
import unittest

PATH = Path(__file__).resolve().parents[2] / "docker/release/release-policy.py"
SPEC = importlib.util.spec_from_file_location("release_policy", PATH)
policy = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = policy
SPEC.loader.exec_module(policy)


def digest(char):
    return "sha256:" + char * 64


def pair(runtime="a", initializer="b"):
    return policy.ImagePair(digest(runtime), digest(initializer))


def observed(value, finalized=True):
    return policy.ReleaseObservation(value.runtime, value.initializer, finalized)


def snapshot(entries=(), latest=None):
    return policy.Snapshot(True, tuple(entries), latest)


class OfficialTagTests(unittest.TestCase):
    def test_strict_numeric_version_and_numeric_comparison(self):
        for invalid in ("v1.2.3", "1.2.3-beta", "01.2.3", "1.02.3",
                        "1.2.03", "1.2", "1.2.3\n", "1.2.٣", " 1.2.3", 1):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                policy.version_key(invalid)
        self.assertLess(policy.version_key("1.9.9"), policy.version_key("1.10.0"))
        self.assertEqual(policy.version_key("0.0.0"), (0, 0, 0))

    def test_first_publication_and_idempotent_resume(self):
        expected = pair()
        first = policy.plan_exact_tags("1.0.0", expected, snapshot())
        self.assertTrue(first.missing_runtime and first.missing_initializer)
        partial = snapshot([("1.0.0", policy.ReleaseObservation(expected.runtime, None))])
        retry = policy.plan_exact_tags("1.0.0", expected, partial)
        self.assertFalse(retry.missing_runtime)
        self.assertTrue(retry.missing_initializer)
        complete = snapshot([("1.0.0", observed(expected))])
        retry = policy.plan_exact_tags("1.0.0", expected, complete)
        self.assertFalse(retry.missing_runtime or retry.missing_initializer)

    def test_either_immutable_conflict_refused_even_when_other_role_missing(self):
        expected = pair()
        for conflicting in (policy.ReleaseObservation(digest("c"), None),
                            policy.ReleaseObservation(None, digest("d")),
                            observed(pair("c", "d"), False)):
            with self.subTest(conflicting=conflicting), self.assertRaises(ValueError):
                policy.plan_exact_tags("1.0.0", expected, snapshot([("1.0.0", conflicting)]))

    def test_complete_inventory_and_distinct_digests_are_required(self):
        for bad in ("latest", "sha256:abc", "sha256:" + "A" * 64):
            with self.assertRaises(ValueError):
                policy.ImagePair(bad, digest("b"))
        with self.assertRaises(ValueError):
            pair("a", "a")
        with self.assertRaises(ValueError):
            policy.Snapshot(False, (), None)
        with self.assertRaises(ValueError):
            snapshot([("1.0.0", observed(pair())), ("1.0.0", observed(pair()))])
        with self.assertRaises(ValueError):
            policy.ReleaseObservation(None, digest("b"), True)
        with self.assertRaises(ValueError):
            snapshot([["1.0.0", observed(pair())]])


class LatestPolicyTests(unittest.TestCase):
    def test_no_latest_for_zero_major(self):
        current = pair()
        history = snapshot([("0.9.0", observed(current))])
        self.assertEqual(policy.plan_latest("0.9.0", current, history).action, "prerelease-noop")

    def test_incomplete_validation_prevents_promotion(self):
        expected = pair()
        with self.assertRaises(ValueError):
            policy.plan_latest("1.0.0", expected, snapshot([("1.0.0", observed(expected, False))]))
        with self.assertRaises(ValueError):
            policy.plan_latest("1.0.0", expected, snapshot())

    def test_proposal_retains_exact_previous_digest_and_is_idempotent(self):
        prior, expected = pair("c", "d"), pair()
        entries = [("1.9.0", observed(prior)), ("1.10.0", observed(expected))]
        plan = policy.plan_latest("1.10.0", expected, snapshot(entries, prior.runtime))
        self.assertEqual(plan.action, "promotion-proposal")
        self.assertEqual(plan.expected_previous, prior.runtime)
        self.assertEqual(plan.target, expected.runtime)
        again = policy.plan_latest("1.10.0", expected, snapshot(entries, expected.runtime))
        self.assertEqual(again.action, "already-current")

    def test_out_of_order_release_cannot_regress_or_skip_completed_newer_version(self):
        older, newer = pair(), pair("c", "d")
        entries = [("2.0.0", observed(newer)), ("1.99.99", observed(older))]
        for existing in (None, newer.runtime):
            action = policy.plan_latest("1.99.99", older, snapshot(entries, existing)).action
            self.assertEqual(action, "older-noop")

    def test_latest_unknown_ambiguous_or_incomplete_blocks(self):
        expected, prior = pair(), pair("c", "d")
        entries = [("1.0.0", observed(prior)), ("2.0.0", observed(expected))]
        with self.assertRaises(ValueError):
            policy.plan_latest("2.0.0", expected, snapshot(entries, digest("e")))
        with self.assertRaises(ValueError):
            policy.plan_latest("2.0.0", expected, snapshot(
                entries + [("1.0.1", observed(prior))], prior.runtime))
        with self.assertRaises(ValueError):
            policy.plan_latest("2.0.0", expected, snapshot(
                [("1.0.0", observed(prior, False)), entries[1]], prior.runtime))

    def test_target_digest_shared_by_multiple_stable_tags_is_not_promotable(self):
        target = pair()
        entries = [("1.0.0", observed(target)), ("2.0.0", observed(target))]
        with self.assertRaises(ValueError):
            policy.plan_latest("2.0.0", target, snapshot(entries))

    def test_initial_promotion_and_incomplete_newer_does_not_count_as_final(self):
        first, pending = pair(), pair("c", "d")
        entries = [("1.0.0", observed(first)), ("2.0.0", observed(pending, False))]
        action = policy.plan_latest("1.0.0", first, snapshot(entries)).action
        self.assertEqual(action, "promotion-proposal")


if __name__ == "__main__":
    unittest.main()
