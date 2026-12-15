import { inspectSealedRecoveryHealth } from "./local-recovery-doctor.mjs";
import { inspectLocalRecoveryTarget } from "./local-recovery-target.mjs";

/** Rehearsal only. The report binds the authenticated archive to the trusted
 * transmitted bytes and observes the named target without acquiring a lease.
 * It carries no authority to restore or start either installation. */
export async function inspectLocalRecoveryPlan({
  target,
  expectedSha256,
  ...input
}) {
  if (
    typeof expectedSha256 !== "string" ||
    !/^[a-f0-9]{64}$/u.test(expectedSha256)
  )
    throw Object.assign(new Error("Expected source fingerprint"), {
      code: "RECOVERY_ARCHIVE_FINGERPRINT",
    });
  const archive = await inspectSealedRecoveryHealth({
    ...input,
    expectedSha256,
  });
  const destination = await inspectLocalRecoveryTarget(target);
  return {
    status:
      archive.status !== "verified" || destination.status !== "observed-empty"
        ? "blocked"
        : archive.freshness === "fresh"
          ? "checks-passed"
          : "attention",
    archive,
    destination,
    runtimeBoot: "not-checked",
    exclusive: false,
    effect: "none",
  };
}
