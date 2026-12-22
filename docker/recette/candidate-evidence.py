"""Small strict verifier for the exact tested candidate and remote manifests."""
import argparse
import hashlib
import json
from pathlib import Path
import re

DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
SHA = re.compile(r"[0-9a-f]{64}")
COMMIT = re.compile(r"[0-9a-f]{40}")
NUMBER = re.compile(r"[1-9][0-9]{0,15}")
ARCH = ("amd64", "arm64")
FILES = {
    "images.tar.gz", "runtime-scan.json", "initializer-scan.json",
    "runtime-sbom.spdx.json", "initializer-sbom.spdx.json",
}
EVIDENCE_KEYS = {"schema", "revision", "architecture", "runId", "runAttempt",
                 "runtimeConfig", "initializerConfig", "checksumsSha256",
                 "tests", "scan", "releaseReady"}
def require(value):
    if not value:
        raise ValueError("Candidate evidence mismatch.")
def exact(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None
def digest_file(path):
    require(path.is_file() and not path.is_symlink())
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()
def load(path, limit=2*1024*1024):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= limit)
    return json.loads(path.read_text())
def native(directory, revision, run, attempt, arch):
    require(exact(COMMIT, revision) and exact(NUMBER, run) and exact(NUMBER, attempt) and arch in ARCH)
    require(directory.is_dir() and not directory.is_symlink() and {p.name for p in directory.iterdir()} == FILES | {"SHA256SUMS", "evidence.json"})
    note=load(directory/"evidence.json")
    require(isinstance(note, dict) and set(note)==EVIDENCE_KEYS and note["schema"]==1 and note["revision"]==revision
            and note["architecture"]==arch and note["runId"]==run and exact(NUMBER,note["runAttempt"])
            and int(note["runAttempt"])<=int(attempt)
            and note["tests"]=="native-smoke-and-isolated-compose" and note["scan"]=="high-critical-clear"
            and note["releaseReady"] is False
            and exact(DIGEST,note["runtimeConfig"]) and exact(DIGEST,note["initializerConfig"])
            and note["runtimeConfig"]!=note["initializerConfig"])
    checksums=directory/"SHA256SUMS"
    require(checksums.stat().st_size<4096 and digest_file(checksums)==note["checksumsSha256"])
    listed={}
    for line in checksums.read_text().splitlines():
        match=re.fullmatch(r"([0-9a-f]{64})  ([a-z0-9.-]+)",line)
        require(match is not None)
        checksum, name=match.groups()
        require(name in FILES and name not in listed and digest_file(directory/name)==checksum)
        listed[name]=checksum
    require(set(listed)==FILES)
    return note
def choose(root,revision,run,attempt,arch):
    candidates=[]
    for p in root.iterdir():
        match=re.fullmatch(r"candidate-"+arch+r"-([1-9][0-9]{0,15})",p.name)
        if match:
            candidates.append((int(match[1]),p))
    require(candidates)
    latest,path=max(candidates)
    require(latest<=int(attempt))
    note=native(path,revision,run,attempt,arch)
    require(int(note["runAttempt"])==latest)
    return note,path
def manifest(data,config):
    require(isinstance(data,dict) and data.get("schemaVersion")==2 and data.get("mediaType") in
            {"application/vnd.oci.image.manifest.v1+json","application/vnd.docker.distribution.manifest.v2+json"}
            and "manifests" not in data and exact(DIGEST,config) and data.get("config",{}).get("digest")==config
            and isinstance(data.get("layers"),list) and len(data["layers"])>0)
def index(data,amd64,arm64):
    require(isinstance(data,dict) and data.get("schemaVersion")==2 and data.get("mediaType") in
            {"application/vnd.oci.image.index.v1+json","application/vnd.docker.distribution.manifest.list.v2+json"})
    rows=data.get("manifests")
    require(isinstance(rows,list) and len(rows)==2 and exact(DIGEST,amd64) and exact(DIGEST,arm64) and amd64!=arm64)
    expected={"amd64":amd64,"arm64":arm64}
    actual={}
    for row in rows:
        platform=row.get("platform",{})
        arch=platform.get("architecture")
        require(arch in expected and arch not in actual and platform.get("os")=="linux"
                and platform.get("variant") in ((None,"v8") if arch=="arm64" else (None,)) and row.get("digest")==expected[arch]
                and type(row.get("size")) is int and row["size"]>0
                and row.get("mediaType") in {"application/vnd.oci.image.manifest.v1+json","application/vnd.docker.distribution.manifest.v2+json"})
        actual[arch]=row["digest"]
    require(actual==expected)
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="action",required=True)
    choice=sub.add_parser("choose")
    for arg in ("root","revision","run","attempt","arch"):
        choice.add_argument(arg)
    single=sub.add_parser("manifest")
    single.add_argument("json",type=Path); single.add_argument("config")
    multi=sub.add_parser("index")
    multi.add_argument("json",type=Path); multi.add_argument("amd64"); multi.add_argument("arm64")
    args=parser.parse_args()
    try:
        if args.action=="choose":
            note,path=choose(Path(args.root),args.revision,args.run,args.attempt,args.arch)
            print(json.dumps({**note,"directory":str(path.resolve())}))
        elif args.action=="manifest":
            manifest(load(args.json),args.config)
        else:
            index(load(args.json),args.amd64,args.arm64)
    except (OSError,ValueError,TypeError,KeyError,AttributeError):
        parser.exit(2,"Candidate evidence rejected.\n")
if __name__=="__main__":
    main()
