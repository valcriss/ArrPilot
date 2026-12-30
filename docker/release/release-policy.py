"""Pure planning policy for a future official release.

No Git, registry, release, or network writes are implemented here. A caller
must independently authenticate and verify the tag, CI, artifact, inventory,
and registry observations. Returned plans are not publication authorization.
"""

from dataclasses import dataclass
import re

VERSION_COMPONENT = r"(?:0|[1-9][0-9]*)"
VERSION = re.compile(rf"{VERSION_COMPONENT}\.{VERSION_COMPONENT}\.{VERSION_COMPONENT}", re.ASCII)
DIGEST = re.compile(r"sha256:[a-f0-9]{64}", re.ASCII)


def version_key(value):
    # The published image review uses the same bounded numeric tag format.
    if not isinstance(value, str) or len(value) > 64 or VERSION.fullmatch(value) is None:
        raise ValueError("Invalid official numeric version.")
    return tuple(int(component) for component in value.split("."))


def check_digest(value):
    if not isinstance(value, str) or DIGEST.fullmatch(value) is None:
        raise ValueError("Invalid exact image digest.")
    return value


@dataclass(frozen=True)
class ImagePair:
    runtime: str
    initializer: str

    def __post_init__(self):
        check_digest(self.runtime)
        check_digest(self.initializer)
        if self.runtime == self.initializer:
            raise ValueError("Runtime and initializer must have distinct identities.")


@dataclass(frozen=True)
class ReleaseObservation:
    # None means documented absence, not an unsuccessful or unknown lookup.
    runtime: str | None
    initializer: str | None
    # True only after exact public pulls, tests, and release assets are verified
    # by the caller. A tag alone never establishes completion.
    finalized: bool = False

    def __post_init__(self):
        for digest in (self.runtime, self.initializer):
            if digest is not None:
                check_digest(digest)
        if self.runtime is not None and self.runtime == self.initializer:
            raise ValueError("Registry roles cannot share an image digest.")
        if type(self.finalized) is not bool:
            raise ValueError("Invalid release observation.")
        if self.finalized and (self.runtime is None or self.initializer is None):
            raise ValueError("Finalized release cannot have a missing image.")


@dataclass(frozen=True)
class Snapshot:
    # Includes all official numeric tags and all unfinished releases, including
    # registry-only entries. Incomplete/truncated/failed reads must be false.
    complete: bool
    versions: tuple[tuple[str, ReleaseObservation], ...]
    latest: str | None

    def __post_init__(self):
        if type(self.complete) is not bool or not isinstance(self.versions, tuple):
            raise ValueError("Invalid inventory completeness.")
        if not self.complete:
            raise ValueError("Complete verified registry inventory required.")
        if self.latest is not None:
            check_digest(self.latest)
        seen = set()
        for entry in self.versions:
            if not isinstance(entry, tuple) or len(entry) != 2:
                raise ValueError("Invalid immutable inventory entry.")
            version, observation = entry
            version_key(version)
            if version in seen or not isinstance(observation, ReleaseObservation):
                raise ValueError("Duplicate or invalid release observation.")
            seen.add(version)


@dataclass(frozen=True)
class ExactTagPlan:
    version: str
    # Components that are known missing. The executor must re-read every tag
    # immediately before writing, never replace an existing different digest.
    missing_runtime: bool
    missing_initializer: bool


def plan_exact_tags(version, expected, inventory):
    version_key(version)
    if not isinstance(expected, ImagePair) or not isinstance(inventory, Snapshot):
        raise ValueError("Expected an independently verified image pair and inventory.")
    current = dict(inventory.versions).get(version, ReleaseObservation(None, None))
    for role in ("runtime", "initializer"):
        observed = getattr(current, role)
        if observed is not None and observed != getattr(expected, role):
            raise ValueError("Immutable official tag conflict; use a new version.")
    return ExactTagPlan(version, current.runtime is None, current.initializer is None)


@dataclass(frozen=True)
class LatestPlan:
    version: str
    expected_previous: str | None
    target: str
    action: str


def plan_latest(version, expected, inventory):
    """Plan a no-op or a monotonic promotion; never execute it."""
    key = version_key(version)
    exact = plan_exact_tags(version, expected, inventory)
    if exact.missing_runtime or exact.missing_initializer:
        raise ValueError("Exact official images have not both been observed.")
    entries = dict(inventory.versions)
    target = entries[version]

    if key[0] == 0:
        return LatestPlan(version, inventory.latest, expected.runtime, "prerelease-noop")
    if not target.finalized:
        raise ValueError("Public release qualification and assets remain incomplete.")

    stable = {v: item for v, item in entries.items() if version_key(v)[0] >= 1}
    # Refuse ambiguous latest identity. A prior write cannot be trusted merely
    # because it exists, and a digest shared across version tags cannot locate
    # the current version unambiguously.
    previous = None
    if inventory.latest is not None:
        owners = [v for v, item in stable.items() if item.runtime == inventory.latest]
        if len(owners) != 1 or not stable[owners[0]].finalized:
            raise ValueError("Existing latest has no unambiguous finalized stable owner.")
        previous = owners[0]
    newest = max((v for v, item in stable.items() if item.finalized), key=version_key)
    if key < version_key(newest) or (previous is not None and key < version_key(previous)):
        return LatestPlan(version, inventory.latest, expected.runtime, "older-noop")
    if sum(item.runtime == expected.runtime for item in stable.values()) != 1:
        raise ValueError("Target runtime has no unambiguous stable version.")
    if inventory.latest == expected.runtime:
        return LatestPlan(version, inventory.latest, expected.runtime, "already-current")
    # The future executor must hold a release-promotion lock, re-read complete
    # inventory + previous latest, and verify exact digest after the write.
    return LatestPlan(version, inventory.latest, expected.runtime, "promotion-proposal")
