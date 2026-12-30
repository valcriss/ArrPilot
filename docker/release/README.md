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

## Application version source

The product version is read from the packaged `@arrpilot/core` manifest and
shared by the built Web diagnostics and all MCP server identities. The local
administration CLI additionally verifies that the server manifest agrees with
the core manifest. No user-supplied runtime environment variable or registry
tag changes the reported version.

The future tag-authorized build must derive both manifest versions from the
exact numeric Git tag on its isolated source snapshot, compile the Web bundle
from that snapshot, and attach the matching OCI version label to **both**
native images on each architecture. It must not rewrite a published digest.
The pure `plan_versioned_manifests` function returns deterministic bytes
for the two explicitly allowed manifests, without writing files or
authenticating a tag. It rejects conflicting source versions, wrong package
identities and extra files. The future executor must apply those bytes only
to its verified disposable source archive, not the checkout.
An unversioned build remains unversioned; no execution of the release build
transformation, public registry writes or release trigger is implemented here.

## Prepare a versioned deployment configuration archive

`build-versioned-kit.py` prepares a ZIP from the exact selected Git commit
using the same explicit file allowlist as the candidate package. The version
is recorded in `VERSION`, `.env.example` and `release-kit.json`. Both image
references use the official repository names and exact independently verified
index digests, not the candidate repositories or mutable tags. The two
digests must differ. The ZIP is deterministic and includes `REVISION` and
`SHA256SUMS`; local working files and private `.env` are never included.

The version in this archive is identity metadata, not a mutable image
selector. Replace the complete verified kit when changing versions and retain
the prior kit for rollback. The future publication pipeline must independently
establish the protected tag, exact build identity, scans, attestations,
qualified final pulls and release assets. This offline archive remains
`releaseReady:false`; it cannot authorize an actual deployment. Its Compose
and versioned image references still require native runtime qualification.

Fixture tests:

```sh
python3 -m unittest discover -s tests/docker -p 'test_private_release_versioned_kit.py'
```

## Native version fixture (no publication)

On a disposable native Linux Docker test runner, use two new local-only
fixture aliases. The builder transforms the two package manifests only inside
the committed source archive and labels both images as version fixtures. It
does not export a trial kit or change the source checkout. The official OCI
identity verifier rejects these fixture-labelled images, even if the labels and
digests otherwise match a proposed version.

```sh
bash docker/build-private-read-images.sh --version-fixture 1.10.2 \
  arrpilot-local:version-fixture-example-server arrpilot-local:version-fixture-example-init
bash tests/docker/version-fixture-smoke.sh 1.10.2 \
  arrpilot-local:version-fixture-example-server arrpilot-local:version-fixture-example-init
```

The smoke checks the exact revision, CPU, fixture role and version labels,
then exercises the CLI version in both images and runs the existing isolated
native smoke suite, including migrations and the packaged OAuth MCP SDK
fixture. Use only a disposable local Engine and synthetic inputs. These are
not official release artifacts, and the fixture is not triggered by a tag.
