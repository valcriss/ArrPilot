# Admission to an official version build

This is an offline contract for CICD-004/005; there is no tag-triggered
workflow or actual publication. A future executor must collect authenticated
observations directly from GitHub, not user-supplied JSON:

- A creation-only push of a strictly numeric tag in the canonical repository.
  Resolve the exact pushed reference, including annotated tag peeling, to the
  commit. Check the effective protection rules for that exact tag, not merely
  the existence of a ruleset. Unknown protection or an inaccessible rule is
  a refusal. Independently confirm maintainer authorization.
- Read protected main, compare the selected commit with its observed head,
  and require the exact selected commit as the merge base. A branch name
  without ancestry evidence does not establish authorization.
- Obtain the complete successful main-push run on that commit, including
  all latest-attempt jobs and the mandatory 13-job CI contract. Do not mix
  results across commits or attempts. Verify GitHub Actions' authenticated
  check identities and any applicable additional required checks separately.
  If the run changes while evidence is collected, discard the snapshot.
- Call `release-admission.py` with these normalized observations. The
  result is only admission to a versioned build. Release readiness and
  publication authorization remain false. Native builds, actual image scans,
  artifact identity, final pulls, protected registry writes and verification
  are separate requirements.

Tests use fixture observations only:

```sh
python3 -m unittest discover -s tests/docker -p 'test_private_release_admission.py'
```
