"""Versioned OCI identity fixtures. No release, registry or Git operations."""
import importlib.util
import json
from pathlib import Path
import sys
import unittest

PATH = Path(__file__).resolve().parents[2] / "docker/release/release-build-evidence.py"
SPEC = importlib.util.spec_from_file_location("build_evidence", PATH)
evidence = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(evidence)
POLICY_SPEC = importlib.util.spec_from_file_location(
    "policy_for_identity_fixture", PATH.with_name("release-policy.py"))
policy = importlib.util.module_from_spec(POLICY_SPEC)
sys.modules[POLICY_SPEC.name] = policy
POLICY_SPEC.loader.exec_module(policy)

VERSION = "1.2.3"
REVISION = "a" * 40


def encode(value):
    return json.dumps(value, separators=(",", ":"), sort_keys=True).encode()


def descriptor(raw, media):
    return {"mediaType": media, "digest": evidence.digest(raw), "size": len(raw)}


def native(role, arch, version=VERSION, revision=REVISION, origin=evidence.SOURCE):
    config = encode({"architecture": arch, "os": "linux", "config": {"Labels": {
        "org.opencontainers.image.source": origin,
        "org.opencontainers.image.revision": revision,
        "org.opencontainers.image.version": version,
        "org.arrpilot.kit.role": role,
    }}, "rootfs": {"type": "layers", "diff_ids": ["sha256:" + "d" * 64]}})
    manifest = encode({"schemaVersion": 2, "mediaType": evidence.OCI_MANIFEST,
                       "config": descriptor(config, evidence.OCI_CONFIG),
                       "layers": [{"mediaType": evidence.OCI_LAYERS[1],
                                   "digest": "sha256:" + "c" * 64, "size": 42}]})
    return manifest, config


def index(natives):
    manifests = []
    for arch, (manifest, _) in natives.items():
        manifests.append(dict(descriptor(manifest, evidence.OCI_MANIFEST),
                              platform={"architecture": arch, "os": "linux"}))
    return encode({"schemaVersion": 2, "mediaType": evidence.OCI_INDEX,
                   "manifests": manifests})


def artifacts():
    natives = {role: {arch: native(role, arch) for arch in evidence.ARCHES}
               for role in evidence.ROLES}
    return {role: index(pair) for role, pair in natives.items()}, natives


class ReleaseBuildIdentityTests(unittest.TestCase):
    def test_exact_native_version_and_role_pair_is_identity_only(self):
        indexes, natives = artifacts()
        result = evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)
        self.assertEqual(result["status"], "versioned-identity-only")
        self.assertFalse(result["releaseReady"])
        for role in evidence.ROLES:
            self.assertEqual(result["images"][role]["index"], evidence.digest(indexes[role]))
            self.assertEqual(set(result["images"][role]["platforms"]), set(evidence.ARCHES))

    def test_exact_identity_feeds_policy_without_granting_release_readiness(self):
        indexes, natives = artifacts()
        result = evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)
        pair = policy.ImagePair(result["images"]["server"]["index"],
                                result["images"]["initializer"]["index"])
        inventory = policy.Snapshot(True, (), None)
        first = policy.plan_exact_tags(VERSION, pair, inventory)
        self.assertTrue(first.missing_runtime and first.missing_initializer)
        partial = policy.Snapshot(True, ((VERSION, policy.ReleaseObservation(pair.runtime, None)),), None)
        self.assertTrue(policy.plan_exact_tags(VERSION, pair, partial).missing_initializer)
        # Exact identity verification alone never implies a finalized public release.
        both = policy.Snapshot(True, ((VERSION,
            policy.ReleaseObservation(pair.runtime, pair.initializer)),), None)
        with self.assertRaises(ValueError):
            policy.plan_latest(VERSION, pair, both)

    def test_versioned_package_plan_is_deterministic_and_preserves_fields(self):
        original = {
            path: encode({"name": name, "private": True, "version": "0.0.0",
                          "dependencies": {"@arrpilot/security": "workspace:*"}})
            for path, name in evidence.PACKAGE_IDENTITIES.items()
        }
        original_copy = dict(original)
        output = evidence.plan_versioned_manifests(VERSION, REVISION, original)
        self.assertEqual(original, original_copy)
        self.assertEqual(output, evidence.plan_versioned_manifests(VERSION, REVISION, original))
        for path, raw in output.items():
            parsed = json.loads(raw)
            self.assertEqual(parsed, dict(json.loads(original[path]), version=VERSION))
        self.assertEqual(set(output), set(evidence.PACKAGE_IDENTITIES))

    def test_versioned_manifests_refuse_unknown_paths_or_mismatched_metadata(self):
        source = {
            path: encode({"name": name, "private": True, "version": "0.0.0"})
            for path, name in evidence.PACKAGE_IDENTITIES.items()
        }
        with self.assertRaises(ValueError):
            evidence.plan_versioned_manifests("v1.2.3", REVISION, source)
        with self.assertRaises(ValueError):
            evidence.plan_versioned_manifests(VERSION, REVISION, dict(source, other=b"{}"))
        path = "apps/server/package.json"
        for changes in ({"version": "0.0.1"}, {"name": "@arrpilot/unknown"}, {"private": False}):
            broken = dict(source)
            broken[path] = encode(dict(json.loads(source[path]), **changes))
            with self.assertRaises(ValueError):
                evidence.plan_versioned_manifests(VERSION, REVISION, broken)

    def test_numeric_tag_and_exact_revision_required(self):
        indexes, natives = artifacts()
        for version in ("v1.2.3", "1.2.3-beta", "01.2.3", "0.0.0"):
            with self.subTest(version=version), self.assertRaises(ValueError):
                evidence.verify_versioned_pair(version, REVISION, indexes, natives)
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, "b" * 40, indexes, natives)

    def test_matching_hashes_do_not_substitute_for_correct_labels(self):
        for replacement in (native("server", "amd64", version="0.0.0"),
                            native("server", "amd64", revision="b" * 40),
                            native("initializer", "amd64"),
                            native("server", "arm64"),
                            native("server", "amd64", origin="https://example.test/other")):
            indexes, natives = artifacts()
            natives["server"]["amd64"] = replacement
            indexes["server"] = index(natives["server"])
            with self.subTest(replacement=replacement), self.assertRaises(ValueError):
                evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)

    def test_version_fixture_label_is_never_official_identity(self):
        indexes, natives = artifacts()
        manifest, config = natives["server"]["amd64"]
        obj = json.loads(config)
        obj["config"]["Labels"]["org.arrpilot.kit.version-fixture"] = "true"
        raw_config = encode(obj)
        raw_manifest = json.loads(manifest)
        raw_manifest["config"] = descriptor(raw_config, evidence.OCI_CONFIG)
        natives["server"]["amd64"] = (encode(raw_manifest), raw_config)
        indexes["server"] = index(natives["server"])
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)

    def test_raw_native_bytes_changed_after_test_are_rejected(self):
        indexes, natives = artifacts()
        manifest, config = natives["server"]["amd64"]
        natives["server"]["amd64"] = (manifest, config + b" ")
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)

    def test_manifest_digest_changed_after_index_is_rejected(self):
        indexes, natives = artifacts()
        manifest, config = natives["server"]["amd64"]
        natives["server"]["amd64"] = (manifest + b" ", config)
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)

    def test_duplicate_platform_or_extra_descriptor_is_rejected(self):
        for extra in (False, True):
            indexes, natives = artifacts()
            document = json.loads(indexes["server"])
            if extra:
                document["manifests"].append(document["manifests"][0])
            else:
                document["manifests"][1] = document["manifests"][0]
            indexes["server"] = encode(document)
            with self.assertRaises(ValueError):
                evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)

    def test_duplicate_json_field_and_external_descriptor_are_rejected(self):
        indexes, natives = artifacts()
        original = indexes["server"]
        indexes["server"] = b'{"schemaVersion":2,' + original[1:]
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)
        document = json.loads(original)
        document["manifests"][0]["urls"] = ["https://example.test/manifest"]
        indexes["server"] = encode(document)
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)

    def test_invalid_layer_inventory_rejected_even_with_matching_metadata_digests(self):
        indexes, natives = artifacts()
        old_manifest, config = natives["server"]["amd64"]
        manifest = json.loads(old_manifest)
        manifest["layers"][0]["urls"] = ["https://example.test/layer"]
        natives["server"]["amd64"] = (encode(manifest), config)
        indexes["server"] = index(natives["server"])
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)
        indexes, natives = artifacts()
        old_manifest, config = natives["server"]["amd64"]
        config = json.loads(config)
        config["rootfs"]["diff_ids"] = []
        raw_config = encode(config)
        manifest = json.loads(old_manifest)
        manifest["config"] = descriptor(raw_config, evidence.OCI_CONFIG)
        natives["server"]["amd64"] = (encode(manifest), raw_config)
        indexes["server"] = index(natives["server"])
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)

    def test_missing_role_or_platform_is_rejected(self):
        indexes, natives = artifacts()
        del indexes["initializer"]
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)
        indexes, natives = artifacts()
        del natives["server"]["arm64"]
        with self.assertRaises(ValueError):
            evidence.verify_versioned_pair(VERSION, REVISION, indexes, natives)


if __name__ == "__main__":
    unittest.main()
