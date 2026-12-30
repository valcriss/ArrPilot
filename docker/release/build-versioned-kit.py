"""Build an offline versioned deployment ZIP; no release or registry writes.

The caller must establish the protected tag, exact commit and verified image
digests independently. This output is a deterministic configuration artifact,
not proof of image existence, final pull, provenance, or production readiness.
"""
import argparse
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "candidate_kit", ROOT / "docker/production/build-deployment-kit.py")
kit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(kit)

VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)", re.ASCII)
DIGEST = re.compile(r"sha256:[0-9a-f]{64}", re.ASCII)
REVISION = re.compile(r"[0-9a-f]{40}", re.ASCII)
RUNTIME = "ghcr.io/valcriss/arrpilot"
INITIALIZER = "ghcr.io/valcriss/arrpilot-initializer"


def build(version, revision, runtime_digest, initializer_digest, *, root=ROOT):
    kit.require(isinstance(version, str) and len(version) <= 64
                and VERSION.fullmatch(version) is not None
                and isinstance(revision, str) and REVISION.fullmatch(revision) is not None
                and isinstance(runtime_digest, str) and DIGEST.fullmatch(runtime_digest) is not None
                and isinstance(initializer_digest, str) and DIGEST.fullmatch(initializer_digest) is not None
                and runtime_digest != initializer_digest)
    kit.require(kit.git(root, "rev-parse", "--verify", revision + "^{commit}") == (revision + "\n").encode("ascii"))
    files = {path: kit.read_file(root, revision, path) for path in kit.FILES}
    sample = files[".env.example"]
    kit.require(sample.count(b"\nARRPILOT_IMAGE=\n") == 1
                and sample.count(b"\nARRPILOT_INIT_IMAGE=\n") == 1
                and sample.count(b"\nARRPILOT_ENCRYPTION_KEY=\n") == 1
                and sample.count(b"\nARRPILOT_SESSION_SECRET=\n") == 1
                and b"ARRPILOT_VERSION=" not in sample)
    runtime = f"{RUNTIME}@{runtime_digest}"
    initializer = f"{INITIALIZER}@{initializer_digest}"
    # Exact digest bindings are the execution authority. The version records
    # the release identity; changing it alone must never silently select an
    # unverified image. Upgrade by replacing the complete verified kit.
    sample = sample.replace(
        b"# Production-shaped qualification; no stable release exists yet.\n",
        b"# Versioned configuration artifact; external release qualification required.\n", 1)
    sample = sample.replace(
        b"# Use the exact verified GHCR runtime index reference (repo@sha256:...).\n",
        f"# Exact release identity. Upgrade using the complete verified kit.\nARRPILOT_VERSION={version}\n"
        "# Use the exact verified GHCR runtime index reference (repo@sha256:...).\n".encode("ascii"), 1)
    kit.require(sample.count(f"\nARRPILOT_VERSION={version}\n".encode("ascii")) == 1)
    files[".env.example"] = sample.replace(
        b"\nARRPILOT_IMAGE=\n", f"\nARRPILOT_IMAGE={runtime}\n".encode("ascii")).replace(
        b"\nARRPILOT_INIT_IMAGE=\n", f"\nARRPILOT_INIT_IMAGE={initializer}\n".encode("ascii"))
    files["VERSION"] = (version + "\n").encode("ascii")
    files["REVISION"] = (revision + "\n").encode("ascii")
    files["release-kit.json"] = (json.dumps({
        "schema": 1, "status": "versioned-config-only", "version": version,
        "revision": revision, "runtime": runtime, "initializer": initializer,
        "releaseReady": False, "productionReady": False, "publicationAuthorized": False,
    }, sort_keys=True, indent=2) + "\n").encode("ascii")
    return kit.zip_contents(files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--runtime-digest", required=True)
    parser.add_argument("--initializer-digest", required=True)
    args = parser.parse_args()
    try:
        value = build(args.version, args.revision, args.runtime_digest, args.initializer_digest)
        with args.archive.open("xb") as output:
            output.write(value)
        print(sha256(value).hexdigest())
    except (OSError, ValueError, subprocess.SubprocessError):
        parser.exit(2, "Versioned deployment archive refused. No publication or deployment performed.\n")


if __name__ == "__main__":
    main()
