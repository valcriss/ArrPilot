"""Build the configuration-only, private Linux rehearsal ZIP; no image I/O."""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
FILES = {
    ".env.example": ".env.example",
    "docker-compose.yml": "docker-compose.yml",
    "private-read.compose.yaml": "docker/private-read.compose.yaml",
    "README.md": "docker/private-read-kit/README.md",
}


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
    return buffer.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    try:
        payload = build(args.revision)
        with args.archive.open("xb") as file:
            file.write(payload)
    except ValueError as error:
        parser.error(str(error))
    except OSError:
        print("Kit could not be created; the output must not already exist.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
