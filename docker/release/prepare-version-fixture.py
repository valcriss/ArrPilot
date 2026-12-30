"""Transform only two manifests in a disposable committed build archive.

This helper is invoked by the local fixture builder, never a release workflow.
It does not authenticate a tag or authorize publication.
"""
import argparse
import importlib.util
from pathlib import Path
import stat

SPEC = importlib.util.spec_from_file_location(
    "release_build_evidence", Path(__file__).with_name("release-build-evidence.py"))
evidence = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(evidence)


def prepare(root, version, revision):
    root = Path(root)
    if root.is_symlink() or not root.is_dir() or (root / ".git").exists():
        raise ValueError("Expected a disposable source archive, not a checkout.")
    paths = {}
    for relative in evidence.PACKAGE_IDENTITIES:
        candidate = root / relative
        if any(part.is_symlink() for part in (candidate, *candidate.parents)
               if part == root or root in part.parents):
            raise ValueError("Source manifest must be a regular archive file.")
        metadata = candidate.stat()
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_nlink != 1:
            raise ValueError("Source manifest must be an unlinked regular archive file.")
        paths[relative] = candidate
    outputs = evidence.plan_versioned_manifests(
        version, revision, {relative: path.read_bytes() for relative, path in paths.items()})
    for relative, value in outputs.items():
        paths[relative].write_bytes(value)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    try:
        prepare(args.archive, args.version, args.revision)
    except (OSError, ValueError):
        parser.exit(2, "Version fixture source archive refused.\n")
