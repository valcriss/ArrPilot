"""Verify offline identity bytes for future versioned OCI build evidence.

This is not a registry client, release gate, scan, attestation or source
authorization. The caller must provide independently obtained exact bytes
from the actual tested native artifacts and verify all other CI evidence.
"""

from hashlib import sha256
import json
import re

MAX_METADATA = 1024 * 1024
OCI_INDEX = "application/vnd.oci.image.index.v1+json"
OCI_MANIFEST = "application/vnd.oci.image.manifest.v1+json"
OCI_CONFIG = "application/vnd.oci.image.config.v1+json"
OCI_LAYERS = tuple("application/vnd.oci.image.layer.v1.tar" + suffix
                   for suffix in ("", "+gzip", "+zstd"))
SHA256 = re.compile(r"sha256:[a-f0-9]{64}", re.ASCII)
ARCHES = ("amd64", "arm64")
ROLES = ("server", "initializer")
SOURCE = "https://github.com/valcriss/ArrPilot"
REVISION = re.compile(r"[a-f0-9]{40}", re.ASCII)
VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)", re.ASCII)


def digest(raw):
    if not isinstance(raw, bytes) or not 1 <= len(raw) <= MAX_METADATA:
        raise ValueError("Invalid bounded OCI metadata bytes.")
    return "sha256:" + sha256(raw).hexdigest()


def document(raw):
    digest(raw)

    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Duplicate OCI metadata field.")
            result[key] = value
        return result

    def reject_constant(_):
        raise ValueError("Invalid non-JSON number.")

    try:
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=unique,
                           parse_constant=reject_constant)
    except (UnicodeError, json.JSONDecodeError):
        raise ValueError("Invalid OCI JSON.") from None
    if not isinstance(value, dict):
        raise ValueError("Expected OCI metadata document.")
    return value


def descriptor_matches(descriptor, raw, expected_media):
    if (not isinstance(descriptor, dict)
            or descriptor.get("mediaType") != expected_media
            or type(descriptor.get("size")) is not int
            or descriptor.get("size") != len(raw)
            or descriptor.get("digest") != digest(raw)
            or "urls" in descriptor or "data" in descriptor):
        raise ValueError("OCI descriptor does not match exact local bytes.")


def manifest_key(version, revision):
    if (not isinstance(version, str) or len(version) > 64
            or VERSION.fullmatch(version) is None
            or not isinstance(revision, str)
            or REVISION.fullmatch(revision) is None):
        raise ValueError("Invalid official version or Git revision.")


PACKAGE_IDENTITIES = {
    "packages/core/package.json": "@arrpilot/core",
    "apps/server/package.json": "@arrpilot/server",
}


def plan_versioned_manifests(version, revision, source_manifests):
    """Produce exact package bytes for a disposable tag-authorized build snapshot.

    This does not read or write files, authenticate the tag, or change a checkout.
    The future executor must validate the protected tag/commit independently and
    apply the result only to an exact isolated source archive.
    """
    manifest_key(version, revision)
    if not isinstance(source_manifests, dict) or set(source_manifests) != set(PACKAGE_IDENTITIES):
        raise ValueError("Both expected package manifests required.")
    parsed = {}
    versions = set()
    for path, name in PACKAGE_IDENTITIES.items():
        value = document(source_manifests[path])
        if value.get("name") != name or value.get("private") is not True:
            raise ValueError("Unexpected package identity.")
        source_version = value.get("version")
        manifest_key(source_version, revision)
        versions.add(source_version)
        parsed[path] = value
    if len(versions) != 1:
        raise ValueError("Source product versions disagree.")
    outputs = {}
    for path, value in parsed.items():
        # Keep every other field, including workspace dependency constraints.
        outputs[path] = (json.dumps(dict(value, version=version), ensure_ascii=False,
                                    indent=2, allow_nan=False) + "\n").encode("utf-8")
    return outputs


def verify_native(version, revision, role, architecture, descriptor, native):
    if (not isinstance(native, tuple) or len(native) != 2
            or not all(isinstance(value, bytes) for value in native)):
        raise ValueError("Native manifest and config bytes required.")
    manifest_raw, config_raw = native
    descriptor_matches(descriptor, manifest_raw, OCI_MANIFEST)
    manifest = document(manifest_raw)
    if (type(manifest.get("schemaVersion")) is not int or manifest["schemaVersion"] != 2
            or manifest.get("mediaType") != OCI_MANIFEST
            or not isinstance(manifest.get("layers"), list) or not manifest["layers"]):
        raise ValueError("Invalid native OCI manifest.")
    for layer in manifest["layers"]:
        if (not isinstance(layer, dict) or layer.get("mediaType") not in OCI_LAYERS
                or type(layer.get("size")) is not int or layer["size"] < 1
                or not isinstance(layer.get("digest"), str)
                or SHA256.fullmatch(layer["digest"]) is None
                or "urls" in layer or "data" in layer):
            raise ValueError("Invalid local OCI layer descriptor.")
    descriptor_matches(manifest.get("config"), config_raw, OCI_CONFIG)
    config = document(config_raw)
    rootfs = config.get("rootfs")
    if (not isinstance(rootfs, dict) or rootfs.get("type") != "layers"
            or not isinstance(rootfs.get("diff_ids"), list)
            or len(rootfs["diff_ids"]) != len(manifest["layers"])
            or any(not isinstance(value, str) or SHA256.fullmatch(value) is None
                   for value in rootfs["diff_ids"])):
        raise ValueError("OCI config layer inventory mismatch.")
    labels = config.get("config")
    labels = labels.get("Labels") if isinstance(labels, dict) else None
    if (config.get("os") != "linux" or config.get("architecture") != architecture
            or not isinstance(labels, dict)
            or labels.get("org.opencontainers.image.source") != SOURCE
            or labels.get("org.opencontainers.image.revision") != revision
            or labels.get("org.opencontainers.image.version") != version
            or labels.get("org.arrpilot.kit.role") != role
            or "org.arrpilot.kit.version-fixture" in labels):
        raise ValueError("OCI native version, role, origin, revision or platform mismatch.")
    return {"manifest": digest(manifest_raw), "config": digest(config_raw)}


def verify_index(version, revision, role, index_raw, natives):
    if not isinstance(natives, dict) or set(natives) != set(ARCHES):
        raise ValueError("Both native platforms required.")
    index = document(index_raw)
    descriptors = index.get("manifests")
    if (type(index.get("schemaVersion")) is not int or index["schemaVersion"] != 2
            or index.get("mediaType") != OCI_INDEX
            or not isinstance(descriptors, list) or len(descriptors) != 2):
        raise ValueError("Expected exactly two native OCI manifests.")
    observed = {}
    for descriptor in descriptors:
        platform = descriptor.get("platform") if isinstance(descriptor, dict) else None
        if not isinstance(platform, dict) or platform.get("os") != "linux":
            raise ValueError("Unexpected OCI platform.")
        arch = platform.get("architecture")
        if not isinstance(arch, str) or arch not in ARCHES or arch in observed:
            raise ValueError("Missing or repeated native architecture.")
        if platform.get("variant") not in (None, "v8" if arch == "arm64" else None):
            raise ValueError("Unexpected native platform variant.")
        observed[arch] = verify_native(version, revision, role, arch, descriptor, natives[arch])
    return {"index": digest(index_raw), "platforms": observed}


def verify_versioned_pair(version, revision, indexes, native_artifacts):
    """Return exact identity only, with no release-ready or publish decision."""
    manifest_key(version, revision)
    if (not isinstance(indexes, dict) or set(indexes) != set(ROLES)
            or not isinstance(native_artifacts, dict) or set(native_artifacts) != set(ROLES)):
        raise ValueError("Exact runtime and initializer artifacts required.")
    result = {
        role: verify_index(version, revision, role, indexes[role], native_artifacts[role])
        for role in ROLES
    }
    identities = [result[role]["index"] for role in ROLES]
    for role in ROLES:
        for arch in ARCHES:
            identities.extend(result[role]["platforms"][arch].values())
    if len(set(identities)) != len(identities):
        raise ValueError("Every role/platform must have distinct OCI identity.")
    return {
        "status": "versioned-identity-only",
        "version": version,
        "revision": revision,
        "images": result,
        "releaseReady": False,
    }
