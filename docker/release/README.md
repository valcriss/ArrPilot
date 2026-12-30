# Offline official-release policy (CICD-004/005/006)

This module is a pure planner for the eventual release workflow. It cannot
publish a Git tag, image, GitHub Release, or modify `latest`. It is not a
release authorization or evidence of production readiness.

Before invoking it, a future executor must independently verify a protected
numeric Git tag and its exact main commit, the full CI, native AMD64/ARM64
builds, security scans, attestations and tested OCI digest pair. It must
collect a complete registry inventory, including orphaned numeric tags and
partial release attempts: a failed lookup is not absence. It must not infer
finalization from a tag alone. Exact digest pulls, qualification and
versioned release assets/notes are required before recording finalization.

The planner refuses conflicting immutable tags, permits resuming only missing
components of the same identified pair, and never proposes `latest` for 0.x.
For stable versions it refuses incomplete or ambiguous evidence, compares
numeric versions, and reports a proposed promotion only for the newest
finalized stable release. The future executor must serialize promotion,
refresh the complete inventory under that lock, verify the expected previous
digest, perform only explicitly authorized writes, and read back the exact
digest after each attempt (including ambiguous errors). A partial failed
release must remain explicitly incomplete. There is deliberately no
publication trigger, credential handling, or registry client in this lot.

Run the fixture-only tests:

```sh
python3 -m unittest discover -s tests/docker -p 'test_private_release_policy.py'
```

## Bind version metadata to exact native image bytes

`release-build-evidence.py` validates the two OCI index documents, their four
native manifest and config documents, and their descriptor hashes/sizes,
platforms, role/source/revision/version labels and layer inventory. It refuses
an unversioned candidate relabelled only at the registry, missing platforms,
changed bytes and ambiguous/duplicate identities. It returns **identity only**,
not release readiness. The future executor must also verify layer contents,
the OCI digests it independently obtained from tested artifacts, authenticated
attestations, security results, and the actual version reported by Web, CLI and
MCP after exact public pulls. No tag-derived build or actual registry access is
implemented here.

Test both policy and identity:

```sh
python3 -m unittest discover -s tests/docker -p 'test_private_release*.py'
```
