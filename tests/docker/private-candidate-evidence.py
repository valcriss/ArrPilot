"""Record and compare the identities of two native private-kit rehearsals."""

import argparse
import json
from pathlib import Path
import re

PLATFORMS = ("linux/amd64", "linux/arm64")
IDENTITY = {"serverId", "initializerId", "archiveSha256", "manifestSha256", "kitSha256"}
FIELDS = IDENTITY | {"schema", "kind", "revision", "platform", "runId", "runAttempt"}


def matches(pattern, value):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def load(path):
    def no_duplicates(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError("Duplicate evidence field.")
        return result

    with Path(path).open("rb") as stream:
        raw = stream.read(16385)
    if len(raw) > 16384:
        raise ValueError("Evidence file exceeds its limit.")
    return json.loads(raw.decode("utf-8"), object_pairs_hook=no_duplicates)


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
    args = parser.parse_args()
    try:
        if args.command == "record":
            result = record(load(args.manifest), args.revision, args.platform,
                            args.run, args.attempt, args.manifest_sha, args.kit_sha)
            with Path(args.output).open("x", encoding="utf-8") as stream:
                stream.write(json.dumps(result, sort_keys=True) + "\n")
        else:
            result = compare(args.revision, args.run, load(args.first), load(args.second))
            print(json.dumps(result, sort_keys=True, indent=2))
    except (OSError, ValueError, RecursionError):
        parser.exit(2, "Private kit evidence rejected. Check files, revision and CI run.\n")


if __name__ == "__main__":
    main()
