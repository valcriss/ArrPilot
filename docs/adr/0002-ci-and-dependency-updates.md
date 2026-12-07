# ADR 0002: Use a blocking gate for the initial CI

The CI gate aggregates quality, Chromium smoke tests and dependency audit.
All required jobs must succeed. Audit failure, including failure to complete
the audit, blocks the gate. The workflow never publishes an image or release
and has read-only repository permissions.

Dependabot proposes weekly pnpm and GitHub Actions updates. Minor and patch
updates for development and test tooling can be grouped; major updates and
security-sensitive runtime dependencies are not grouped by these rules.
Add the Docker ecosystem when its first Dockerfile is introduced. Additional
scans, forced review on sensitive paths and package-specific test suites are
tracked separately from this initial gate. GitHub branch rules are repository
settings, not established by this file.

See CICD-001 to CICD-003 and SEC-011 in the canonical specifications.
