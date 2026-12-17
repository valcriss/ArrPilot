"""Build or verify and extract the private Linux rehearsal ZIP."""
import argparse
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import re
import sys
from stat import S_ISREG
from zipfile import BadZipFile, ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
FILES = {
    ".env.example": ".env.example",
    "docker-compose.yml": "docker-compose.yml",
    "private-read.compose.yaml": "docker/private-read.compose.yaml",
    "arrpilot-local.py": "docker/private-read-kit/arrpilot-local.py",
    "arrpilot-mcp-check.py": "docker/private-read-kit/arrpilot-mcp-check.py",
    "README.md": "docker/private-read-kit/README.md",
}


MAX_ARCHIVE_BYTES = 256 * 1024


def build(revision):
    if re.fullmatch(r"[a-f0-9]{40}", revision) is None:
        raise ValueError("Provide the Git revision of the two preloaded images.")
    entries = {}
    for name, source in FILES.items():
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


def unpack_verified(archive_path, destination, revision, expected_sha):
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
    # Write only the fixed filenames and the exact bytes that were verified.
    destination.mkdir(mode=0o700)
    for name in sorted(files):
        with (destination / name).open("xb") as file:
            file.write(files[name])

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--extract-to", type=Path)
    parser.add_argument("--sha256")
    args = parser.parse_args()
    if (args.extract_to is None) != (args.sha256 is None):
        parser.error("--extract-to and --sha256 must be used together.")
    try:
        if args.extract_to is not None:
            unpack_verified(args.archive, args.extract_to, args.revision, args.sha256)
            return 0
        payload = build(args.revision)
        with args.archive.open("xb") as file:
            file.write(payload)
    except ValueError as error:
        parser.error(str(error))
    except (OSError, BadZipFile, RuntimeError):
        print("Kit unavailable or invalid; the destination must not already exist.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
