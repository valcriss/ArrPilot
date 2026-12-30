"""Offline, closed-form checklist for manual real-client MCP rehearsals.

A receipt contains assertions entered by the operator, not independently
verified evidence. This script never opens a client, connects to ArrPilot,
validates a real effect, accepts a feature waiver, or authorizes a release.
"""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import sys


SCENARIOS = {
    "C1": ("httpsDiscovery", "oauthConsentPkce", "initializationAndToolListing"),
    "C2": ("libraryAndCalendar", "structuredReadResults", "deniedSourceNoNativeCall",
           "scopedResourcesAndPrompts", "ungrantedResourceRefused"),
    "C3": ("exactAmbiguousChoice", "expiredReferenceRefresh", "noEffectBeforeChoice"),
    "C4": ("explicitConfirmedTargetAndProfile", "exactlyOneNativeEffect",
           "noNeighborEffectOrImplicitSearch", "noAdditionalArrPilotWebApproval"),
    "C5": ("otherAccountWriteDenied", "foreignReferenceDenied", "deniedEffectAbsent"),
    "C6": ("revocationDenied", "noNativeCallAfterRevocation"),
    "C7": ("appSandboxView", "sameScopeTextFallback", "mobileView",
           "nativeConfirmation", "operationProgress", "operationStatusFallback"),
    "C8": ("testTokensRevoked", "testConnectionRemoved", "noPersonalDataOrRealDownload"),
}
CLIENTS = ("Claude", "ChatGPT")
ASSERTIONS = tuple(name for group in SCENARIOS.values() for name in group)
OPTIONAL_CAPABILITIES = frozenset(("appSandboxView", "mobileView", "nativeConfirmation",
                                  "operationProgress"))
RESULTS = frozenset(("passed", "failed", "blocked", "unsupported", "not-run"))
# Closed V1 checklist: the resource names must match the candidate server's
# App registry. A missing/non-advertised App is blocked, never exempted.
APP_IDS = (
    "library-overview", "grouped-calendar", "source-diagnostics", "download-queue",
    "instance-health", "wanted-media", "quality-profiles", "personal-lists",
    "movie-lookup", "series-lookup", "release-observation", "movie-preparation",
    "series-preparation",
)
APP_ASSERTIONS = ("web", "mobile", "textFallback", "revocation")
APP_OPTIONAL = frozenset(("web", "mobile"))
APP_AGGREGATES = {
    "appSandboxView": "web",
    "mobileView": "mobile",
    "sameScopeTextFallback": "textFallback",
}

MAX_RECEIPT_BYTES = 16 * 1024
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
VERSION = re.compile(r"v?[0-9]{1,8}(?:\.[0-9]{1,8}){1,5}")
UTC = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")


class Refused(ValueError):
    """Fixed diagnostic only; never interpolate untrusted receipt content."""


def require(condition, reason):
    if not condition:
        raise Refused(reason)


def object_keys(value, expected, reason):
    require(type(value) is dict and set(value) == set(expected), reason)


def candidate(revision, digest):
    require(isinstance(revision, str) and SHA.fullmatch(revision), "Invalid candidate revision")
    require(isinstance(digest, str) and DIGEST.fullmatch(digest), "Invalid candidate index digest")
    return {"revision": revision, "runtimeIndexDigest": digest}


def utc_date(value):
    if not isinstance(value, str) or not UTC.fullmatch(value):
        return False
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False


def template(revision, digest):
    return {
        "schemaVersion": 2,
        "candidate": candidate(revision, digest),
        "data": "synthetic-only",
        "clients": {
            name: {
                "surface": "web",
                "basis": "not-executed",
                "version": None,
                "testedAt": None,
                "observations": {key: "not-run" for key in ASSERTIONS},
                "appObservations": {
                    app: {key: "not-run" for key in APP_ASSERTIONS} for app in APP_IDS
                },
            }
            for name in CLIENTS
        },
    }


def validate_app_observations(value, observations):
    object_keys(value, APP_IDS, "Incomplete or unknown App observation set")
    for checks in value.values():
        object_keys(checks, APP_ASSERTIONS, "Incomplete or unknown App assertion set")
        for assertion, state in checks.items():
            require(isinstance(state, str) and state in RESULTS, "Invalid App observation state")
            require(state != "unsupported" or assertion in APP_OPTIONAL,
                    "Required App behavior cannot be marked unsupported")
    for aggregate, assertion in APP_AGGREGATES.items():
        if observations[aggregate] == "passed":
            require(all(checks[assertion] == "passed" for checks in value.values()),
                    "A passed aggregate App observation lacks per-App evidence")
        if observations[aggregate] == "unsupported":
            require(all(checks[assertion] == "unsupported" for checks in value.values()),
                    "An unsupported host capability lacks consistent per-App evidence")


def validate_client(value, schema_version):
    expected = ("surface", "basis", "version", "testedAt", "observations")
    if schema_version == 2:
        expected += ("appObservations",)
    object_keys(value, expected, "Invalid client record fields")
    require(value["surface"] == "web", "Unexpected client surface")
    require(value["basis"] in ("not-executed", "manual-real-client"),
            "Unexpected observation basis")
    version = value["version"]
    require(version is None or version == "not-disclosed"
            or (isinstance(version, str) and VERSION.fullmatch(version)),
            "Invalid client version label")
    object_keys(value["observations"], ASSERTIONS, "Incomplete or unknown observation set")
    observations = value["observations"]
    for key, state in observations.items():
        require(isinstance(state, str) and state in RESULTS, "Invalid observation state")
        require(state != "unsupported" or key in OPTIONAL_CAPABILITIES,
                "Required behavior cannot be marked unsupported")
    ran = any(state != "not-run" for state in observations.values())
    if schema_version == 2:
        apps = value["appObservations"]
        validate_app_observations(apps, observations)
        ran = ran or any(state != "not-run" for checks in apps.values() for state in checks.values())
    if ran:
        require(value["basis"] == "manual-real-client", "Real-client basis required")
        require(utc_date(value["testedAt"]), "A valid UTC observation date is required")
        require(version is not None, "A client version or not-disclosed label is required")
    else:
        require(value["basis"] == "not-executed" and value["testedAt"] is None
                and version is None, "Empty receipt must remain unexecuted")
    # Disallow passing an effect without a declared pass for user confirmation,
    # and disallow claiming denial/no effects without the preceding rejection.
    for dependent, prerequisites in (
        ("exactlyOneNativeEffect", ("explicitConfirmedTargetAndProfile",)),
        ("noNativeCallAfterRevocation", ("revocationDenied",)),
        ("deniedEffectAbsent", ("otherAccountWriteDenied", "foreignReferenceDenied")),
    ):
        if observations[dependent] == "passed":
            require(all(observations[k] == "passed" for k in prerequisites),
                    "A passed observation lacks its prerequisite")


def scenario_state(values):
    if all(value == "passed" for value in values):
        return "passed"
    if any(value in ("failed", "blocked", "unsupported") for value in values):
        return "blocked"
    if all(value == "not-run" for value in values):
        return "not-run"
    return "incomplete"


def summarize(receipt, revision, digest):
    expected = candidate(revision, digest)
    object_keys(receipt, ("schemaVersion", "candidate", "data", "clients"),
                "Invalid receipt fields")
    schema_version = receipt["schemaVersion"]
    require(type(schema_version) is int and schema_version in (1, 2),
            "Unsupported receipt version")
    require(receipt["data"] == "synthetic-only", "Synthetic data is required")
    object_keys(receipt["candidate"], expected, "Invalid candidate fields")
    require(receipt["candidate"] == expected, "Receipt does not match expected candidate")
    object_keys(receipt["clients"], CLIENTS, "Both real clients are required")
    hosts = {}
    for name in CLIENTS:
        client = receipt["clients"][name]
        validate_client(client, schema_version)
        observations = client["observations"]
        app_observations = (client["appObservations"] if schema_version == 2 else
                            {app: {key: "not-run" for key in APP_ASSERTIONS} for app in APP_IDS})
        scenarios = {key: scenario_state([observations[item] for item in group])
                     for key, group in SCENARIOS.items()}
        # Do not silently promote a legacy generic C7 claim or a detailed matrix
        # with failures/missing entries. This does not certify real observations.
        scenarios["C7"] = scenario_state([observations[item] for item in SCENARIOS["C7"]]
                                         + [state for checks in app_observations.values()
                                            for state in checks.values()])
        hosts[name] = {
            "surface": "web",
            "basis": client["basis"],
            "version": client["version"],
            "testedAt": client["testedAt"],
            "scenarios": scenarios,
            "capabilities": {key: observations[key] for key in (
                "httpsDiscovery", "oauthConsentPkce", "initializationAndToolListing",
                "libraryAndCalendar", "structuredReadResults", "explicitConfirmedTargetAndProfile",
                "scopedResourcesAndPrompts", "appSandboxView", "sameScopeTextFallback",
                "nativeConfirmation", "mobileView", "operationProgress", "operationStatusFallback",
            )},
            "remainingAssertions": [key for key in ASSERTIONS if observations[key] != "passed"],
            "appEvidence": "per-app-operator-declared" if schema_version == 2 else "legacy-matrix-missing",
            "apps": {app: {"checks": checks, "status": scenario_state(list(checks.values()))}
                     for app, checks in app_observations.items()},
            "remainingAppAssertions": [f"{app}.{key}" for app, checks in app_observations.items()
                                       for key, state in checks.items() if state != "passed"],
            "versionKnown": client["version"] not in (None, "not-disclosed"),
        }
    passed = all(all(status == "passed" for status in host["scenarios"].values())
                 and host["versionKnown"] for host in hosts.values())
    return {
        "schemaVersion": 2,
        "receiptSchemaVersion": schema_version,
        "candidate": expected,
        "evidenceBasis": "operator-declared-not-independently-verified",
        "clients": hosts,
        "checklistState": "all-assertions-declared-passed" if passed else "incomplete",
        "realClientQualificationVerified": False,
        "releaseReady": False,
    }


def reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate receipt field")
        result[key] = value
    return result


def read_receipt(path):
    try:
        with Path(path).open("rb") as stream:
            raw = stream.read(MAX_RECEIPT_BYTES + 1)
        require(len(raw) <= MAX_RECEIPT_BYTES, "Receipt exceeds size limit")
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=reject_duplicate_keys,
                           parse_constant=lambda _: require(False, "Invalid JSON constant"))
        require(type(value) is dict, "Receipt must be a JSON object")
        return value
    except Refused:
        raise
    except (OSError, ValueError, UnicodeError, RecursionError):
        raise Refused("Receipt could not be read as JSON") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("template", "report"):
        command = commands.add_parser(name)
        command.add_argument("revision")
        command.add_argument("index_digest")
        if name == "report":
            command.add_argument("receipt")
    args = parser.parse_args()
    try:
        result = (template(args.revision, args.index_digest) if args.command == "template"
                  else summarize(read_receipt(args.receipt), args.revision, args.index_digest))
    except Refused as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
