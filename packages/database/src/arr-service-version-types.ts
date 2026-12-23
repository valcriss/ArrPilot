export type ServiceBranch =
  | "main"
  | "master"
  | "stable"
  | "develop"
  | "beta"
  | "nightly"
  | "dev"
  | "unknown";
export type VersionObservation = Readonly<{
  observedAtMs: number;
  version: string;
  branch: ServiceBranch;
}>;
export type ServiceUpdateEvidence = Readonly<{
  checkedAtMs: number;
  state: "available" | "current" | "unknown";
  candidateVersion: string | null;
}>;
export type ServiceVersionEvidence = Readonly<{
  status: VersionObservation;
  update?: ServiceUpdateEvidence;
}>;
export type ServiceVersionSummary = Readonly<{
  kind: "sonarr" | "radarr";
  activationVersion: string;
  observed: (VersionObservation & Readonly<{ stale: boolean }>) | null;
  activationCompatibility:
    "matches-activation" | "changed-since-activation" | "unknown";
  update: Readonly<{
    state: "available" | "current" | "unknown";
    checkedAtMs: number | null;
    checkedVersion: string | null;
    checkedBranch: ServiceBranch | null;
    candidateVersion: string | null;
    stale: boolean;
  }>;
  history: readonly VersionObservation[];
  historyTruncated: boolean;
}>;
