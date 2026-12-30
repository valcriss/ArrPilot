"""Build or verify and extract the private Linux rehearsal ZIP."""
import argparse
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import re
import sys
import subprocess
from stat import S_ISREG
from zipfile import BadZipFile, ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
FILES = {
    ".env.example": "docker/installation-rehearsal.env.example",
    "docker-compose.yml": "docker/installation-rehearsal.compose.yml",
    "private-read.compose.yaml": "docker/private-read.compose.yaml",
    "arrpilot-local.py": "docker/private-read-kit/arrpilot-local.py",
    "arrpilot-mcp-check.py": "docker/private-read-kit/arrpilot-mcp-check.py",
    "README.md": "docker/private-read-kit/README.md",
}


MAX_ARCHIVE_BYTES = 256 * 1024


def read_committed_input(revision, source):
    def git(*args):
        try:
            return subprocess.check_output(
                ["git", "--no-replace-objects", "-C", str(ROOT), *args],
                stderr=subprocess.DEVNULL, timeout=5,
                env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": ""},
            )
        except (OSError, subprocess.SubprocessError) as error:
            raise OSError("A required committed kit input is unavailable.") from error

    if git("rev-parse", "--verify", revision + "^{commit}") != (revision + "\n").encode("ascii"):
        raise ValueError("The specified revision must be an exact Git commit.")
    raw_entry = git("ls-tree", revision, "--", source)
    if not raw_entry:
        raise FileNotFoundError("A required committed kit input is unavailable.")
    entry = raw_entry.split(b"\t", 1)
    if len(entry) != 2 or not entry[0].startswith((b"100644 blob ", b"100755 blob ")):
        raise ValueError("A required committed kit input is not a regular file.")
    content = git("show", f"{revision}:{source}")
    if not 0 < len(content) <= MAX_ARCHIVE_BYTES:
        raise ValueError("A required committed kit input exceeds its transfer limit.")
    return content


def build(revision, *, from_git=False):
    if re.fullmatch(r"[a-f0-9]{40}", revision) is None:
        raise ValueError("Provide the Git revision of the two preloaded images.")
    entries = {}
    for name, source in FILES.items():
        if from_git:
            try:
                entries[name] = read_committed_input(revision, source)
            except FileNotFoundError:
                # Older exact revisions predate the separate rehearsal files.
                # Never package the production root in a private rehearsal kit.
                markers = {
                    ".env.example": b"# Isolated test installation.",
                    "docker-compose.yml": b"# Installation rehearsal only.",
                }
                if name not in markers:
                    raise
                legacy = read_committed_input(revision, name)
                if not legacy.startswith(markers[name]):
                    raise ValueError("Historical input is not an isolated rehearsal.")
                entries[name] = legacy
            continue
        path = ROOT / source
        if not path.is_file() or path.resolve(strict=True) != path:
            raise OSError("A required kit input is unavailable.")
        entries[name] = path.read_bytes()
    entries["REVISION"] = (revision + "\n").encode("ascii")
    entries["SHA256SUMS"] = "".join(
        f"{sha256(data).hexdigest()}  {name}\n"
        for name, data in sorted(entries.items())
    ).encode("ascii")

    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for name, data in sorted(entries.items()):
            entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    if buffer.tell() > MAX_ARCHIVE_BYTES:
        raise ValueError("The configuration ZIP exceeds its transfer limit.")
    return buffer.getvalue()


def unpack_verified(archive_path, destination, revision, expected_sha, verify_existing=False):
    if re.fullmatch(r"[a-f0-9]{40}", revision) is None:
        raise ValueError("A trusted full image revision is required.")
    if re.fullmatch(r"[a-f0-9]{64}", expected_sha) is None:
        raise ValueError("An independently recorded kit SHA-256 is required.")
    fd = os.open(archive_path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as source:
        metadata = os.fstat(source.fileno())
        if not S_ISREG(metadata.st_mode) or not 0 < metadata.st_size <= MAX_ARCHIVE_BYTES:
            raise ValueError("The kit must be a bounded regular ZIP file.")
        payload = source.read(MAX_ARCHIVE_BYTES + 1)
    if len(payload) > MAX_ARCHIVE_BYTES or sha256(payload).hexdigest() != expected_sha:
        raise ValueError("The kit SHA-256 does not match the trusted receipt.")
    names = {*FILES, "REVISION", "SHA256SUMS"}
    with ZipFile(BytesIO(payload)) as archive:
        entries = archive.infolist()
        if (
            len(entries) != len(names)
            or set(entry.filename for entry in entries) != names
            or sum(entry.file_size for entry in entries) > MAX_ARCHIVE_BYTES
            or any(entry.compress_type != ZIP_STORED for entry in entries)
        ):
            raise ValueError("The kit does not contain exactly the expected configuration.")
        files = {entry.filename: archive.read(entry) for entry in entries}
    if files["REVISION"] != (revision + "\n").encode("ascii"):
        raise ValueError("The kit revision does not match the verified image pair.")
    checksums = "".join(
        f"{sha256(files[name]).hexdigest()}  {name}\n"
        for name in sorted(names - {"SHA256SUMS"})
    ).encode("ascii")
    if files["SHA256SUMS"] != checksums:
        raise ValueError("The kit contents do not match their checksums.")
    if destination is None:
        return
    if verify_existing:
        directory = os.open(destination, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            if os.fstat(directory).st_mode & 0o077 or set(os.listdir(directory)) != names:
                raise ValueError("Resume requires an unchanged private kit without .env.")
            for name, expected in files.items():
                fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
                with os.fdopen(fd, "rb") as source:
                    meta = os.fstat(source.fileno())
                    if (not S_ISREG(meta.st_mode) or meta.st_nlink != 1
                        or meta.st_size != len(expected)
                        or source.read(len(expected) + 1) != expected):
                        raise ValueError("An existing kit file differs from the verified ZIP.")
        finally:
            os.close(directory)
        return
    # Write only the fixed filenames and the exact bytes that were verified.
    destination.mkdir(mode=0o700)
    for name in sorted(files):
        with (destination / name).open("xb") as file:
            file.write(files[name])

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--revision", required=True)
    dest = parser.add_mutually_exclusive_group()
    dest.add_argument("--extract-to", type=Path)
    dest.add_argument("--verify-existing", type=Path)
    dest.add_argument("--verify-only", action="store_true")
    parser.add_argument("--sha256")
    parser.add_argument("--from-git", action="store_true", help="Build from exact tracked files in the requested Git commit.")
    args = parser.parse_args()
    destination = args.extract_to or args.verify_existing
    verifies_zip = destination is not None or args.verify_only
    if verifies_zip and args.from_git:
        parser.error("--from-git is valid only when building a new ZIP.")
    if verifies_zip != (args.sha256 is not None):
        parser.error("Provide --sha256 with --extract-to, --verify-existing or --verify-only.")
    try:
        if verifies_zip:
            unpack_verified(args.archive, destination, args.revision, args.sha256,
                            verify_existing=args.verify_existing is not None)
            return 0
        payload = build(args.revision, from_git=args.from_git)
        with args.archive.open("xb") as file:
            file.write(payload)
    except ValueError as error:
        parser.error(str(error))
    except (OSError, BadZipFile, RuntimeError):
        print("Kit unavailable or invalid for the selected operation.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
