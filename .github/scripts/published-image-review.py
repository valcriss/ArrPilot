"""Read-only inventory and digest-bound review of official ArrPilot images."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

REPOSITORY = "valcriss/ArrPilot"
IMAGE = "ghcr.io/valcriss/arrpilot"
VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)", re.ASCII)
DIGEST = re.compile(r"sha256:[0-9a-f]{64}", re.ASCII)
ARCHES = ("amd64", "arm64")
MAX_PAGES = 10
MAX_JSON = 8 * 1024 * 1024


def release_page(page):
    request = urllib.request.Request(
        f"https://api.github.com/repos/{REPOSITORY}/releases?per_page=100&page={page}",
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": "Bearer " + os.environ["GH_TOKEN"],
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    # Do not forward credentials to a redirect or another repository.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    with urllib.request.build_opener(NoRedirect()).open(request, timeout=30) as response:
        payload = response.read(MAX_JSON + 1)
    if len(payload) > MAX_JSON:
        raise ValueError("release inventory too large")
    return json.loads(payload)


def release_tags(fetch):
    tags = set()
    for page in range(1, MAX_PAGES + 1):
        releases = fetch(page)
        if not isinstance(releases, list) or len(releases) > 100:
            raise ValueError("invalid release inventory")
        for release in releases:
            if (
                not isinstance(release, dict)
                or not isinstance(release.get("tag_name"), str)
                or not isinstance(release.get("draft"), bool)
                or "published_at" not in release
                or (release["published_at"] is not None and not isinstance(release["published_at"], str))
            ):
                raise ValueError("invalid release entry")
            tag = release["tag_name"]
            if not release["draft"] and release["published_at"] and len(tag) <= 64 and VERSION.fullmatch(tag):
                tags.add(tag)
        if len(releases) < 100:
            return sorted(tags, key=lambda version: tuple(int(n) for n in version.split(".")))
    raise ValueError("release inventory exceeded bound; not a complete scan")


def platform_digests(index):
    if (
        not isinstance(index, dict)
        or index.get("schemaVersion") != 2
        or index.get("mediaType") not in (
            "application/vnd.oci.image.index.v1+json",
            "application/vnd.docker.distribution.manifest.list.v2+json",
        )
        or not isinstance(index.get("manifests"), list)
        or len(index["manifests"]) > 32
    ):
        raise ValueError("expected bounded multi-architecture image index")
    result = {}
    for item in index["manifests"]:
        if not isinstance(item, dict):
            raise ValueError("invalid image descriptor")
        platform = item.get("platform")
        if not isinstance(platform, dict):
            raise ValueError("missing image platform")
        arch, os_name = platform.get("architecture"), platform.get("os")
        annotations = item.get("annotations", {})
        digest = item.get("digest")
        if not isinstance(digest, str) or not DIGEST.fullmatch(digest):
            raise ValueError("invalid image digest")
        if (
            arch == "unknown" and os_name == "unknown"
            and isinstance(annotations, dict)
            and annotations.get("vnd.docker.reference.type") == "attestation-manifest"
        ):
            continue
        if (
            os_name != "linux" or arch not in ARCHES or arch in result
            or item.get("mediaType") not in (
                "application/vnd.oci.image.manifest.v1+json",
                "application/vnd.docker.distribution.manifest.v2+json",
            )
        ):
            raise ValueError("ambiguous or unexpected release architecture")
        result[arch] = digest
    if set(result) != set(ARCHES):
        raise ValueError("missing release architecture")
    if len(set(result.values())) != len(ARCHES):
        raise ValueError("one digest claims distinct architectures")
    return result


def client_environment():
    # The scanner and registry client need only anonymous public reads.
    return {key: value for key, value in os.environ.items()
            if key not in ("GH_TOKEN", "GITHUB_TOKEN", "GITHUB_PAT")}


def inspect_tag(tag):
    if not VERSION.fullmatch(tag):
        raise ValueError("invalid release version")
    result = subprocess.run(
        ["docker", "buildx", "imagetools", "inspect", "--raw", f"{IMAGE}:{tag}"],
        check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        timeout=120, env=client_environment(),
    )
    if len(result.stdout) > MAX_JSON:
        raise ValueError("image index too large")
    return json.loads(result.stdout)


def count_findings(report):
    if not isinstance(report, dict) or report.get("SchemaVersion") != 2:
        raise ValueError("invalid scanner report")
    results = report.get("Results")
    if not isinstance(results, list):
        raise ValueError("missing scanner results")
    findings = {}
    for item in results:
        if not isinstance(item, dict):
            raise ValueError("invalid scanner result")
        vulnerabilities = item.get("Vulnerabilities") or []
        if not isinstance(vulnerabilities, list):
            raise ValueError("invalid vulnerability list")
        for finding in vulnerabilities:
            if not isinstance(finding, dict):
                raise ValueError("invalid vulnerability")
            fields = (
                finding.get("VulnerabilityID"), finding.get("PkgName"),
                finding.get("InstalledVersion"), finding.get("Severity"),
            )
            if any(not isinstance(field, str) or not field for field in fields):
                raise ValueError("missing vulnerability identity")
            if fields[3] not in ("HIGH", "CRITICAL"):
                continue
            fixed = finding.get("FixedVersion")
            if fixed is not None and not isinstance(fixed, str):
                raise ValueError("invalid fixed version")
            findings[fields] = findings.get(fields, False) or bool(fixed)
    return {
        "high": sum(fields[3] == "HIGH" for fields in findings),
        "critical": sum(fields[3] == "CRITICAL" for fields in findings),
        "withFix": sum(findings.values()),
    }


def scan_digest(scanner, output, digest):
    if not DIGEST.fullmatch(digest):
        raise ValueError("invalid scan digest")
    destination = output / f"{digest.split(':')[1]}.json"
    subprocess.run(
        [scanner, "image", "--image-src", "remote", "--scanners", "vuln",
         "--severity", "HIGH,CRITICAL", "--exit-code", "0", "--format", "json",
         "--output", str(destination), f"{IMAGE}@{digest}"],
        check=True, timeout=300, env=client_environment(),
    )
    if destination.stat().st_size > MAX_JSON:
        raise ValueError("scan report too large")
    return count_findings(json.loads(destination.read_text()))


def review(tags, inspect, scan):
    result = {"schema": 1, "image": IMAGE, "releases": [], "scans": [], "errors": []}
    by_digest = {}
    for tag in tags:
        try:
            platforms = platform_digests(inspect(tag))
        except (ValueError, OSError, subprocess.SubprocessError):
            result["errors"].append({"stage": "resolve-index", "version": tag})
            continue
        result["releases"].append({"version": tag, "platforms": platforms})
        for arch, digest in platforms.items():
            previous = by_digest.get(digest)
            if previous is not None and previous != arch:
                result["errors"].append({"stage": "architecture-conflict", "version": tag, "digest": digest})
            else:
                by_digest[digest] = arch
    for digest, arch in sorted(by_digest.items()):
        try:
            findings = scan(digest)
            result["scans"].append({"digest": digest, "architecture": arch, **findings})
        except (ValueError, OSError, subprocess.SubprocessError):
            result["errors"].append({"stage": "scan", "digest": digest})
    result["status"] = (
        "incomplete" if result["errors"] else
        "no-official-release" if not tags else
        "review-required" if any(item["high"] or item["critical"] for item in result["scans"]) else
        "no-high-critical-findings"
    )
    return result


def main():
    scanner, report_dir = sys.argv[1:]
    output = Path(report_dir)
    output.mkdir(parents=True, exist_ok=False)
    try:
        if os.environ.get("GITHUB_REPOSITORY", "").lower() != REPOSITORY.lower():
            raise ValueError("unexpected repository")
        tags = release_tags(release_page)
    except (ValueError, OSError, KeyError):
        report = {"schema": 1, "image": IMAGE, "status": "incomplete",
                  "releases": [], "scans": [], "errors": [{"stage": "inventory"}]}
    else:
        report = review(tags, inspect_tag, lambda digest: scan_digest(scanner, output, digest))
    (output / "review.json").write_text(json.dumps(report, indent=2) + "\n")
    summary = (
        f"Published image review: **{report['status']}**\n\n"
        f"- {len(report['releases'])} official versions; {len(report['scans'])} unique digests\n"
        f"- {sum(item['critical'] for item in report['scans'])} critical; "
        f"{sum(item['high'] for item in report['scans'])} high findings (per digest)\n"
        f"- {len(report['errors'])} incomplete checks\n"
        "- See the single retained report for exact version and platform details.\n"
    )
    print(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as handle:
            handle.write(summary)
    # Findings need human triage; an unavailable/incomplete scan is a failed job.
    return 1 if report["status"] == "incomplete" else 0


if __name__ == "__main__":
    sys.exit(main())
