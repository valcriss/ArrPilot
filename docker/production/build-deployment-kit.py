"""Build a reproducible candidate deployment ZIP from a specific committed tree.

This binds configuration bytes to the selected revision and image references;
it does not establish registry provenance, publish a tag or deploy anything.
"""
import argparse
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[2]
MAX_FILE = 256 * 1024
FILES = (
    "docker-compose.yml", ".env.example", "docker/production/README.md",
    "docker/production/operator.compose.yaml", "docker/production/verify-compose.py",
    "docker/production/compose.web-sources.example.yml", "docker/production/compose.web-mcp.example.yml",
    "docker/production/docker-compose.arr-network.yml",
    "docker/traefik/docker-compose.traefik.yml", "docker/nginx/arrpilot.conf.example",
    "docker/caddy/Caddyfile.example", "docker/secrets/docker-compose.secrets.yml",
    "docs/docker-installation-preflight.md",
)


def require(condition):
    if not condition:
        raise ValueError("Invalid candidate deployment package input.")


def git(root, *args):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "-C", str(root), *args], stderr=subprocess.DEVNULL,
        timeout=5, env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": ""},
    )


def read_file(root, revision, path):
    entry = git(root, "ls-tree", revision, "--", path).split(b"\t", 1)
    require(len(entry) == 2 and entry[0].startswith((b"100644 blob ", b"100755 blob ")))
    require(entry[1] == (path + "\n").encode("utf-8"))
    size = int(git(root, "cat-file", "-s", f"{revision}:{path}"))
    require(0 < size <= MAX_FILE)
    value = git(root, "show", f"{revision}:{path}")
    require(len(value) == size)
    return value


def build(revision, runtime, initializer, *, root=ROOT):
    require(re.fullmatch(r"[0-9a-f]{40}", revision) is not None
            and re.fullmatch(r"ghcr\.io/valcriss/arrpilot-candidate@sha256:[0-9a-f]{64}", runtime) is not None
            and re.fullmatch(r"ghcr\.io/valcriss/arrpilot-initializer-candidate@sha256:[0-9a-f]{64}", initializer) is not None
            and runtime.split("@", 1)[1] != initializer.split("@", 1)[1])
    require(git(root, "rev-parse", "--verify", revision + "^{commit}") == (revision + "\n").encode("ascii"))
    contents = {path: read_file(root, revision, path) for path in FILES}
    sample = contents[".env.example"]
    require(sample.count(b"\nARRPILOT_IMAGE=\n") == 1 and sample.count(b"\nARRPILOT_INIT_IMAGE=\n") == 1)
    require(sample.count(b"\nARRPILOT_ENCRYPTION_KEY=\n") == 1 and sample.count(b"\nARRPILOT_SESSION_SECRET=\n") == 1)
    contents[".env.example"] = sample.replace(b"\nARRPILOT_IMAGE=\n", f"\nARRPILOT_IMAGE={runtime}\n".encode("ascii")) \
        .replace(b"\nARRPILOT_INIT_IMAGE=\n", f"\nARRPILOT_INIT_IMAGE={initializer}\n".encode("ascii"))
    contents["REVISION"] = (revision + "\n").encode("ascii")
    return zip_contents(contents)


def zip_contents(contents):
    contents = dict(contents)
    require("SHA256SUMS" not in contents)
    contents["SHA256SUMS"] = "".join(f"{sha256(value).hexdigest()}  {path}\n" for path, value in sorted(contents.items())).encode("ascii")
    out = BytesIO()
    with ZipFile(out, "w") as archive:
        for path, value in sorted(contents.items()):
            info = ZipInfo(path, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, value)
    return out.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--runtime", required=True)
    parser.add_argument("--initializer", required=True)
    args = parser.parse_args()
    try:
        value = build(args.revision, args.runtime, args.initializer)
        with args.archive.open("xb") as output:
            output.write(value)
        print(sha256(value).hexdigest())
    except (OSError, ValueError, subprocess.SubprocessError):
        parser.exit(2, "Candidate deployment archive refused. No publication or deployment performed.\n")


if __name__ == "__main__":
    main()
