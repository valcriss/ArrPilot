"""Record and compare the identities of two native private-kit rehearsals."""

import argparse
from contextlib import nullcontext
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import tarfile

PLATFORMS = ("linux/amd64", "linux/arm64")
IDENTITY = {"serverId", "initializerId", "archiveSha256", "manifestSha256", "kitSha256"}
OCI_INDEX = "application/vnd.oci.image.index.v1+json"
OCI_MANIFEST = "application/vnd.oci.image.manifest.v1+json"
OCI_CONFIG = "application/vnd.oci.image.config.v1+json"
OCI_LAYERS = tuple("application/vnd.oci.image.layer.v1.tar" + suffix
                   for suffix in ("", "+gzip", "+zstd"))
DIGEST = r"sha256:[a-f0-9]{64}"
METADATA_LIMIT = 1024 * 1024
ARCHIVE_LIMIT = 10 * 1024 ** 3
EXPANDED_LIMIT = 4 * 1024 ** 3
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


def runtime_layers(manifest, cfg, arch, revision):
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
    return layers, rootfs["diff_ids"]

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
        runtime_layers(manifest, cfg, arch, revision)
        observed[arch] = {"platform": by_arch[arch]["platform"],
                          "manifestDigest": item["digest"], "testedConfigDigest": config["digest"]}
    return {"status": "matching-native-runtime-oci-descriptors",
            "revision": revision, "runId": run, "indexDigest": expected_index_digest,
            "platforms": [observed[key] for key in sorted(observed)], "releaseReady": False}


def stream_digest(stream, maximum, output=None):
    digest = sha256()
    size = 0
    while block := stream.read(1024 * 1024):
        size += len(block)
        if size > maximum:
            raise ValueError("OCI data exceeds its bound.")
        digest.update(block)
        if output is not None:
            output.write(block)
    return "sha256:" + digest.hexdigest(), size


def verify_saved(record_data, archive_path, blob_output=None):
    tested = check(record_data)
    path = Path(archive_path)
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected the original local Docker image archive.")
    with path.open("rb") as source:
        digest, _ = stream_digest(source, ARCHIVE_LIMIT)
        if digest[7:] != tested["archiveSha256"]:
            raise ValueError("Archive differs from the native rehearsal.")
        source.seek(0)
        with tarfile.open(fileobj=source, mode="r:") as bundle:
            members = {}
            for entry in bundle:
                if len(members) >= 1024 or entry.name in members:
                    raise ValueError("Duplicate or too many archive entries.")
                members[entry.name] = entry

            def member(name, size, maximum):
                row = members.get(name)
                if (row is None or not row.isreg() or row.issparse()
                        or not 1 <= row.size <= maximum or (size is not None and row.size != size)):
                    raise ValueError("Missing or invalid OCI member in the Docker archive.")
                return bundle.extractfile(row)

            def metadata(name, expected=None, retain=False):
                size = expected["size"] if expected is not None else None
                with member(name, size, METADATA_LIMIT) as stream:
                    raw = stream.read()
                if expected is not None and content_digest(raw) != expected["digest"]:
                    raise ValueError("OCI metadata digest differs.")
                value = parse_json(raw)
                if retain and blob_output is not None:
                    with retain_blob(expected) as output:
                        if output is not None:
                            output.write(raw)
                return value

            def blob(item):
                return "blobs/sha256/" + item["digest"][7:]

            def retain_blob(item):
                if blob_output is None:
                    return nullcontext()
                destination = blob_output / item["digest"][7:]
                # The output tree is freshly created by the layout builder.
                # A shared blob from the previous archive is already verified;
                # still authenticate this archive's reference to the same bytes.
                return nullcontext() if destination.exists() else destination.open("xb")

            if metadata("oci-layout") != {"imageLayoutVersion": "1.0.0"}:
                raise ValueError("Expected a Docker save archive with OCI metadata.")
            index = metadata("index.json")
            oci_document(index, OCI_INDEX)
            choices = index.get("manifests")
            if not isinstance(choices, list) or not 1 <= len(choices) <= 8:
                raise ValueError("Unexpected Docker archive manifest count.")
            selected = []
            arch = tested["platform"].split("/")[1]
            for value in choices:
                entry = descriptor(value, (OCI_MANIFEST,))
                manifest = metadata(blob(entry), entry)
                oci_document(manifest, OCI_MANIFEST)
                config = descriptor(manifest.get("config"), (OCI_CONFIG,))
                if config["digest"] == tested["serverId"]:
                    selected.append((entry, manifest, config))
            if len(selected) != 1:
                raise ValueError("Expected exactly one exported tested runtime.")
            entry, manifest, config = selected[0]
            platform = entry.get("platform")
            if platform is not None and (not isinstance(platform, dict)
                    or platform.get("os") != "linux" or platform.get("architecture") != arch
                    or set(platform) - {"os", "architecture", "variant"}
                    or ("variant" in platform and (arch != "arm64" or platform["variant"] != "v8"))):
                raise ValueError("Unexpected Docker archive platform.")
            if blob_output is not None:
                metadata(blob(entry), entry, retain=True)
            cfg = metadata(blob(config), config, retain=True)
            layers, diff_ids = runtime_layers(manifest, cfg, arch, tested["revision"])
            remaining = EXPANDED_LIMIT
            for layer, diff_id in zip(layers, diff_ids):
                with (member(blob(layer), layer["size"], ARCHIVE_LIMIT) as stream,
                      retain_blob(layer) as output):
                    packed_digest, packed_size = stream_digest(stream, layer["size"], output)
                if packed_digest != layer["digest"] or packed_size != layer["size"]:
                    raise ValueError("OCI layer size or digest differs.")
                if layer["mediaType"] == OCI_LAYERS[0]:
                    unpacked_digest, unpacked_size = packed_digest, packed_size
                elif layer["mediaType"] == OCI_LAYERS[1]:
                    with member(blob(layer), layer["size"], ARCHIVE_LIMIT) as stream:
                        with gzip.GzipFile(fileobj=stream) as decoded:
                            unpacked_digest, unpacked_size = stream_digest(decoded, remaining)
                else:
                    raise ValueError("Unsupported saved OCI layer codec.")
                if unpacked_digest != diff_id or not 0 < unpacked_size <= remaining:
                    raise ValueError("OCI layer does not match the ordered runtime diff IDs.")
                remaining -= unpacked_size
    return {"status": "tested-runtime-verified-in-docker-save", "revision": tested["revision"],
            "platform": tested["platform"], "runId": tested["runId"],
            "runAttempt": tested["runAttempt"], "archiveSha256": tested["archiveSha256"],
            "manifestDigest": entry["digest"], "manifestSize": entry["size"],
            "testedConfigDigest": config["digest"],
            "verifiedLayers": len(layers), "releaseReady": False}


def assemble_saved_index(revision, run, first, second, proofs):
    """Assemble index bytes only from verified archive descriptors, not blobs."""
    tested = compare(revision, run, first, second)
    by_platform = {row["platform"]: row for row in tested["records"]}
    descriptors = {}
    manifest_digests = set()
    for proof in proofs:
        platform = proof.get("platform") if isinstance(proof, dict) else None
        if not isinstance(platform, str) or platform not in by_platform or platform in descriptors:
            raise ValueError("Unexpected or duplicate archive proof platform.")
        expected = by_platform[platform]
        if (proof.get("status") != "tested-runtime-verified-in-docker-save"
                or proof.get("releaseReady") is not False
                or any(proof.get(key) != expected[key] for key in
                       ("revision", "runId", "runAttempt", "archiveSha256"))
                or proof.get("testedConfigDigest") != expected["serverId"]
                or type(proof.get("verifiedLayers")) is not int
                or not 1 <= proof["verifiedLayers"] <= 128):
            raise ValueError("Archive proof does not match the native rehearsal.")
        item = descriptor({"mediaType": OCI_MANIFEST, "digest": proof.get("manifestDigest"),
                           "size": proof.get("manifestSize")}, (OCI_MANIFEST,))
        if item["size"] > METADATA_LIMIT or item["digest"] in manifest_digests:
            raise ValueError("Unexpected archive manifest.")
        manifest_digests.add(item["digest"])
        item["platform"] = {"os": "linux", "architecture": platform.split("/")[1]}
        descriptors[platform] = item
    if set(descriptors) != set(by_platform):
        raise ValueError("Both native archive proofs must be present.")
    index = {"schemaVersion": 2, "mediaType": OCI_INDEX,
             "manifests": [descriptors[key] for key in sorted(descriptors)]}
    return (json.dumps(index, sort_keys=True, separators=(",", ":")) + "\n").encode("ascii")


def assemble_ci_index(revision, run, attempt, directory):
    """Select the newest matching receipt and proof from each native lane."""
    if not matches(r"[1-9][0-9]{0,5}", attempt):
        raise ValueError("Invalid CI attempt.")
    files = {}
    root = Path(directory)
    for folder in root.iterdir():
        name = re.fullmatch(r"arrpilot-(private-candidate|saved-oci)-(amd64|arm64)-([1-9][0-9]{0,5})",
                            folder.name)
        if name is None or folder.is_symlink() or not folder.is_dir():
            raise ValueError("Unexpected native artifact.")
        kind, arch, number = name.groups()
        if int(number) > int(attempt) or len(files) >= 128:
            raise ValueError("Unexpected native artifact attempt or count.")
        path = folder / ("arrpilot-" + kind + ".json")
        if list(folder.iterdir()) != [path]:
            raise ValueError("Expected one native proof JSON per artifact.")
        files[(kind, arch, int(number))] = path

    receipts, proofs = [], []
    for arch in ("amd64", "arm64"):
        newest = max((key[2] for key in files if key[1] == arch), default=0)
        receipt_path = files.get(("private-candidate", arch, newest))
        proof_path = files.get(("saved-oci", arch, newest))
        if receipt_path is None or proof_path is None:
            raise ValueError("Newest native attempt is missing a receipt or proof.")
        receipt, proof = load(receipt_path), load(proof_path)
        if (not isinstance(receipt, dict) or receipt.get("runAttempt") != str(newest)
                or receipt.get("platform") != "linux/" + arch):
            raise ValueError("Native artifact label does not match its receipt.")
        receipts.append(receipt)
        proofs.append(proof)
    return assemble_saved_index(revision, run, *receipts, proofs)


def build_saved_layout(revision, run, first, second, first_archive, second_archive,
                       directory, expected_index_digest):
    tested = compare(revision, run, first, second)
    if not matches(DIGEST, expected_index_digest):
        raise ValueError("Expected the independently recorded OCI index digest.")
    directory = Path(directory)
    directory.mkdir(mode=0o700)  # Exclusive: never modify an existing layout.
    try:
        blobs = directory / "blobs" / "sha256"
        blobs.mkdir(parents=True)
        proofs = [verify_saved(receipt, archive, blobs) for receipt, archive
                  in ((first, first_archive), (second, second_archive))]
        index = assemble_saved_index(revision, run, *tested["records"], proofs)
        if content_digest(index) != expected_index_digest:
            raise ValueError("Reconstructed index differs from the independently recorded digest.")
        (directory / "oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}\n', encoding="ascii")
        (directory / "index.json").write_bytes(index)
        verified = verify_oci(revision, run, first, second, directory, expected_index_digest)
        return dict(verified, status="local-runtime-layout-verified", releaseReady=False)
    except BaseException:
        shutil.rmtree(directory)
        raise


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
    saved = modes.add_parser("verify-saved")
    for arg in ("receipt", "archive", "output"):
        saved.add_argument(arg)
    assemble = modes.add_parser("assemble-saved-index")
    for arg in ("revision", "run", "first", "second", "first_proof", "second_proof", "output"):
        assemble.add_argument(arg)
    ci = modes.add_parser("assemble-ci-index")
    for arg in ("revision", "run", "attempt", "directory", "output"):
        ci.add_argument(arg)
    layout = modes.add_parser("build-saved-layout")
    for arg in ("revision", "run", "first", "second", "first_archive", "second_archive",
                "layout", "index_digest"):
        layout.add_argument(arg)
    args = parser.parse_args()
    try:
        if args.command == "record":
            result = record(load(args.manifest), args.revision, args.platform,
                            args.run, args.attempt, args.manifest_sha, args.kit_sha)
            with Path(args.output).open("x", encoding="utf-8") as stream:
                stream.write(json.dumps(result, sort_keys=True) + "\n")
        elif args.command == "verify-saved":
            result = verify_saved(load(args.receipt), args.archive)
            with Path(args.output).open("x", encoding="utf-8") as stream:
                stream.write(json.dumps(result, sort_keys=True) + "\n")
        elif args.command in ("assemble-saved-index", "assemble-ci-index"):
            index = (assemble_ci_index(args.revision, args.run, args.attempt, args.directory)
                     if args.command == "assemble-ci-index" else
                     assemble_saved_index(args.revision, args.run, load(args.first), load(args.second),
                                          [load(args.first_proof), load(args.second_proof)]))
            with Path(args.output).open("xb") as stream:
                stream.write(index)
            print(json.dumps({"status": "local-index-metadata-only", "indexDigest": content_digest(index),
                              "revision": args.revision, "runId": args.run, "releaseReady": False},
                             sort_keys=True))
        elif args.command == "build-saved-layout":
            result = build_saved_layout(args.revision, args.run, load(args.first), load(args.second),
                                        args.first_archive, args.second_archive, args.layout,
                                        args.index_digest)
            print(json.dumps(result, sort_keys=True))
        else:
            receipts = (args.revision, args.run, load(args.first), load(args.second))
            result = (verify_oci(*receipts, args.layout, args.index_digest)
                      if args.command == "verify-oci" else compare(*receipts))
            print(json.dumps(result, sort_keys=True, indent=2))
    except (OSError, ValueError, RecursionError, tarfile.TarError, EOFError):
        parser.exit(2, "Private kit evidence rejected. Check files, revision and CI run.\n")


if __name__ == "__main__":
    main()
