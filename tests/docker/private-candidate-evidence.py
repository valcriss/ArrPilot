"""Record and compare the identities of two native private-kit rehearsals."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re

PLATFORMS = ("linux/amd64", "linux/arm64")
IDENTITY = {"serverId", "initializerId", "archiveSha256", "manifestSha256", "kitSha256"}
OCI_INDEX = "application/vnd.oci.image.index.v1+json"
OCI_MANIFEST = "application/vnd.oci.image.manifest.v1+json"
OCI_CONFIG = "application/vnd.oci.image.config.v1+json"
OCI_LAYERS = tuple("application/vnd.oci.image.layer.v1.tar" + suffix
                   for suffix in ("", "+gzip", "+zstd"))
DIGEST = r"sha256:[a-f0-9]{64}"
METADATA_LIMIT = 1024 * 1024
FIELDS = IDENTITY | {"schema", "kind", "revision", "platform", "runId", "runAttempt"}


def matches(pattern, value):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def parse_json(raw):
    def no_duplicates(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError("Duplicate evidence field.")
        return result

    return json.loads(raw.decode("utf-8"), object_pairs_hook=no_duplicates)


def bounded_bytes(path, limit):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected a regular local metadata file.")
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("Metadata file exceeds its limit.")
    return raw


def load(path):
    return parse_json(bounded_bytes(Path(path), 16384))


def check(record):
    if (not isinstance(record, dict) or set(record) != FIELDS
            or type(record["schema"]) is not int or record["schema"] != 1
            or record["kind"] != "native-private-kit-rehearsal"
            or record["platform"] not in PLATFORMS
            or not matches(r"[a-f0-9]{40}", record["revision"])
            or not matches(r"[1-9][0-9]{0,19}", record["runId"])
            or not matches(r"[1-9][0-9]{0,8}", record["runAttempt"])
            or any(not matches(r"sha256:[a-f0-9]{64}", record[key])
                   for key in ("serverId", "initializerId"))
            or record["serverId"] == record["initializerId"]
            or any(not matches(r"[a-f0-9]{64}", record[key])
                   for key in ("archiveSha256", "manifestSha256", "kitSha256"))):
        raise ValueError("Invalid native private-kit evidence.")
    return record


def record(manifest, revision, platform, run, attempt, manifest_sha, kit_sha):
    if (not isinstance(manifest, dict) or manifest.get("revision") != revision
            or manifest.get("platform") != platform):
        raise ValueError("Transfer manifest does not match the candidate.")
    try:
        values = {"serverId": manifest["server"]["id"],
                  "initializerId": manifest["initializer"]["id"],
                  "archiveSha256": manifest["archive"]["sha256"]}
    except (KeyError, TypeError):
        raise ValueError("Missing transfer identities.") from None
    return check(dict(values, schema=1, kind="native-private-kit-rehearsal",
                      revision=revision, platform=platform, runId=run,
                      runAttempt=attempt, manifestSha256=manifest_sha, kitSha256=kit_sha))


def compare(revision, run, first, second):
    pair = [check(first), check(second)]
    if {item["platform"] for item in pair} != set(PLATFORMS):
        raise ValueError("Both native platforms must be present.")
    if any(item["revision"] != revision or item["runId"] != run for item in pair):
        raise ValueError("Native evidence does not match the expected revision and CI run.")
    if (len({item[key] for item in pair for key in ("serverId", "initializerId")}) != 4
            or first["archiveSha256"] == second["archiveSha256"]
            or first["manifestSha256"] == second["manifestSha256"]):
        raise ValueError("Native image identities must be distinct.")
    return {"status": "matching-native-private-rehearsals", "revision": revision,
            "runId": run, "releaseReady": False, "records": sorted(pair, key=lambda x: x["platform"])}


def content_digest(raw):
    return "sha256:" + sha256(raw).hexdigest()


def descriptor(item, media):
    if (not isinstance(item, dict) or item.get("mediaType") not in media
            or not matches(DIGEST, item.get("digest"))
            or type(item.get("size")) is not int or item["size"] < 1
            or "urls" in item or "data" in item):
        raise ValueError("Invalid local OCI descriptor.")
    return item


def metadata_blob(blob_dir, item):
    raw = bounded_bytes(blob_dir / item["digest"][7:], METADATA_LIMIT)
    if len(raw) != item["size"] or content_digest(raw) != item["digest"]:
        raise ValueError("OCI metadata digest or length differs.")
    return parse_json(raw)


def oci_document(value, media):
    if (not isinstance(value, dict) or type(value.get("schemaVersion")) is not int
            or value["schemaVersion"] != 2 or value.get("mediaType") != media
            or "artifactType" in value or "subject" in value):
        raise ValueError("Unexpected OCI document.")


def verify_oci(revision, run, first, second, directory, expected_index_digest):
    tested = compare(revision, run, first, second)
    directory = Path(directory)
    blobs = directory / "blobs"
    blob_dir = blobs / "sha256"
    if (directory.is_symlink() or blobs.is_symlink() or blob_dir.is_symlink()
            or load(directory / "oci-layout") != {"imageLayoutVersion": "1.0.0"}
            or not matches(DIGEST, expected_index_digest)):
        raise ValueError("Expected a local OCI image layout and an exact index digest.")
    raw = bounded_bytes(directory / "index.json", METADATA_LIMIT)
    if content_digest(raw) != expected_index_digest:
        raise ValueError("OCI index digest differs.")
    index = parse_json(raw)
    oci_document(index, OCI_INDEX)
    manifests = index.get("manifests")
    if not isinstance(manifests, list) or len(manifests) != 2:
        raise ValueError("Expected two native OCI manifests.")
    by_arch = {row["platform"].split("/")[1]: row for row in tested["records"]}
    observed = {}
    for value in manifests:
        item = descriptor(value, (OCI_MANIFEST,))
        platform = item.get("platform")
        if (not isinstance(platform, dict) or set(platform) - {"os", "architecture", "variant"}
                or platform.get("os") != "linux" or not isinstance(platform.get("architecture"), str)
                or platform["architecture"] not in by_arch or platform["architecture"] in observed
                or ("variant" in platform and (platform["architecture"] != "arm64"
                                               or platform["variant"] != "v8"))):
            raise ValueError("Unexpected or duplicate OCI platform.")
        arch = platform["architecture"]
        manifest = metadata_blob(blob_dir, item)
        oci_document(manifest, OCI_MANIFEST)
        config = descriptor(manifest.get("config"), (OCI_CONFIG,))
        if config["digest"] != by_arch[arch]["serverId"]:
            raise ValueError("OCI runtime configuration was not the tested image.")
        cfg = metadata_blob(blob_dir, config)
        if (not isinstance(cfg, dict) or cfg.get("architecture") != arch
                or cfg.get("os") != "linux" or not isinstance(cfg.get("config"), dict)
                or not isinstance(cfg["config"].get("Labels"), dict)
                or cfg["config"]["Labels"].get("org.opencontainers.image.revision") != revision):
            raise ValueError("OCI runtime metadata does not match the candidate.")
        layers = manifest.get("layers")
        rootfs = cfg.get("rootfs")
        if (not isinstance(layers, list) or not 1 <= len(layers) <= 128
                or not isinstance(rootfs, dict) or rootfs.get("type") != "layers"
                or not isinstance(rootfs.get("diff_ids"), list)
                or len(rootfs["diff_ids"]) != len(layers)
                or any(not matches(DIGEST, diff_id) for diff_id in rootfs["diff_ids"])):
            raise ValueError("Invalid OCI layer metadata.")
        for layer in layers:
            descriptor(layer, OCI_LAYERS)
        observed[arch] = {"platform": by_arch[arch]["platform"],
                          "manifestDigest": item["digest"], "testedConfigDigest": config["digest"]}
    return {"status": "matching-native-runtime-oci-descriptors",
            "revision": revision, "runId": run, "indexDigest": expected_index_digest,
            "platforms": [observed[key] for key in sorted(observed)], "releaseReady": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="command", required=True)
    save = modes.add_parser("record")
    for arg in ("manifest", "revision", "platform", "run", "attempt",
                "manifest_sha", "kit_sha", "output"):
        save.add_argument(arg)
    pair = modes.add_parser("compare")
    for arg in ("revision", "run", "first", "second"):
        pair.add_argument(arg)
    oci = modes.add_parser("verify-oci")
    for arg in ("revision", "run", "first", "second", "layout", "index_digest"):
        oci.add_argument(arg)
    args = parser.parse_args()
    try:
        if args.command == "record":
            result = record(load(args.manifest), args.revision, args.platform,
                            args.run, args.attempt, args.manifest_sha, args.kit_sha)
            with Path(args.output).open("x", encoding="utf-8") as stream:
                stream.write(json.dumps(result, sort_keys=True) + "\n")
        else:
            receipts = (args.revision, args.run, load(args.first), load(args.second))
            result = (verify_oci(*receipts, args.layout, args.index_digest)
                      if args.command == "verify-oci" else compare(*receipts))
            print(json.dumps(result, sort_keys=True, indent=2))
    except (OSError, ValueError, RecursionError):
        parser.exit(2, "Private kit evidence rejected. Check files, revision and CI run.\n")


if __name__ == "__main__":
    main()
