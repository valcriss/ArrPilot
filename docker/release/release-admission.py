"""Offline release admission contract; inputs must be authenticated by the executor.

This module never creates a tag, queries GitHub, builds or uploads an image.
A trusted future read-only adapter must resolve annotated tags to a commit,
check effective tag rules and protected-main ancestry, and obtain untruncated
latest-attempt job observations from the canonical CI run. A local fixture is
not evidence of an actual protected tag or release authorization.
"""
import re

REPO = "valcriss/ArrPilot"
SHA = re.compile(r"[a-f0-9]{40}", re.ASCII)
VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)", re.ASCII)
REQUIRED = frozenset({
    "Foundation quality", "Foundation OAuth fixture", "Dependency audit",
    "Chromium smoke (chromium)", "Chromium smoke (chromium-mobile)",
    "Performance and accessibility evidence",
    "Windows private Desktop preflight contract",
    "Local Docker smoke (amd64)", "Local Docker smoke (arm64)",
    "Recovery fixture (AMD64 producer)", "Recovery fixture (ARM64 receiver)",
    "Recovery fixture (AMD64 return and boot)",
    "Assemble verified native OCI index metadata", "ci-gate",
})


def require(condition):
    if not condition:
        raise ValueError("Incomplete or conflicting official release admission evidence.")


def exact_sha(value):
    return isinstance(value, str) and SHA.fullmatch(value) is not None


def admit(event, tag, branch, ancestry, ci, jobs, *, jobs_complete):
    """Return admission for build only; no publication/qualification decision.

    `tag.protected` is an adapter observation of *effective* tag rules, not a
    user-supplied claim or merely the presence of a ruleset. `tag.commit` is
    the independently peeled commit, `tag.object` the exact pushed ref object.
    `ancestry` compares that commit as base against the observed main head.
    """
    require(all(isinstance(value, dict) for value in (event, tag, branch, ancestry, ci)))
    require(event.get("event") == "push" and event.get("repository") == REPO
            and event.get("created") is True and event.get("deleted") is False
            and event.get("forced") is False)
    ref = event.get("ref")
    require(isinstance(ref, str) and ref.startswith("refs/tags/"))
    version = ref.removeprefix("refs/tags/")
    require(len(version) <= 64 and VERSION.fullmatch(version) is not None)
    revision = tag.get("commit")
    require(exact_sha(revision) and exact_sha(event.get("after"))
            and tag.get("ref") == ref and tag.get("object") == event["after"]
            and tag.get("repository") == REPO and tag.get("protected") is True)
    main = branch.get("commit")
    require(branch.get("repository") == REPO and branch.get("name") == "main"
            and branch.get("protected") is True and exact_sha(main))
    require(ancestry.get("repository") == REPO and ancestry.get("base") == revision
            and ancestry.get("head") == main and ancestry.get("mergeBase") == revision
            and ancestry.get("status") == ("identical" if revision == main else "ahead"))
    run_id = ci.get("id")
    attempt = ci.get("run_attempt")
    require(type(run_id) is int and run_id > 0 and type(attempt) is int and attempt > 0
            and ci.get("repository") == REPO and ci.get("head_repository") == REPO
            and ci.get("head_sha") == revision and ci.get("head_branch") == "main"
            and ci.get("event") == "push" and ci.get("path") == ".github/workflows/ci.yml"
            and ci.get("status") == "completed" and ci.get("conclusion") == "success")
    require(jobs_complete is True and isinstance(jobs, list) and 1 <= len(jobs) <= 100)
    seen = set()
    for job in jobs:
        require(isinstance(job, dict))
        name = job.get("name")
        require(isinstance(name, str) and name not in seen and job.get("run_id") == run_id
                and job.get("run_attempt") == attempt and job.get("head_sha") == revision
                and job.get("workflow_name") == "CI" and job.get("status") == "completed"
                and job.get("conclusion") == "success")
        seen.add(name)
    require(REQUIRED <= seen)
    return {"status": "tag-build-admission-only", "version": version,
            "revision": revision, "ciRunId": run_id, "ciAttempt": attempt,
            "releaseReady": False, "publicationAuthorized": False}
