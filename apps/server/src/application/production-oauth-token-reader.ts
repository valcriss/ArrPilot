import type { AuthInfo } from "@modelcontextprotocol/server";
import type { ProductionReadGrant } from "@arrpilot/database";
import { productionOAuthGrantScopeSubset } from "@arrpilot/security";
import { parseAdmittedProductionScopes } from "./production-oauth-read-scope-policy.js";
type Access = Readonly<{
  isValid: boolean;
  clientId: string;
  accountId: string;
  aud: string;
  exp: number;
  scope: string;
  grantId: string;
}>;
/** Production-only token validation. The provider's token cannot exceed the
 * immutable explicitly stored scope set even if its own scope changes. */
export function createProductionOAuthTokenReader({
  resource,
  findToken,
  readConsent,
  admitsClient,
  enablePreferenceWrite = false,
  enableMonitoringWrite = false,
  enableAdditionWrite = false,
  enableTargetedSearchWrite = false,
  enableReleaseGrabWrite = false,
  enableMonitoringBulk = false,
  enableAdditionBulk = false,
  enablePolicyWrite = false,
  enableModeWrite = false,
  enableTargetedSearchBulk = false,
  enableReleaseGrabBulk = false,
  enableGlobalSupervision = false,
  enableMcpStatistics = false,
  enableGoalWrite = false,
  enableUpgradeDraft = false,
  now = Date.now,
}: Readonly<{
  resource: URL;
  findToken: (token: string) => Promise<Access | undefined>;
  readConsent: (
    id: string,
    clientId: string,
  ) => Promise<ProductionReadGrant | null>;
  admitsClient: (clientId: string) => Promise<boolean>;
  enablePreferenceWrite?: boolean;
  enableMonitoringWrite?: boolean;
  enableAdditionWrite?: boolean;
  enableTargetedSearchWrite?: boolean;
  enableReleaseGrabWrite?: boolean;
  enableMonitoringBulk?: boolean;
  enableAdditionBulk?: boolean;
  enablePolicyWrite?: boolean;
  enableModeWrite?: boolean;
  enableTargetedSearchBulk?: boolean;
  enableReleaseGrabBulk?: boolean;
  enableGlobalSupervision?: boolean;
  enableMcpStatistics?: boolean;
  enableGoalWrite?: boolean;
  enableUpgradeDraft?: boolean;
  now?: () => number;
}>) {
  return async (token: string): Promise<AuthInfo | null> => {
    try {
      if (!/^[A-Za-z0-9_-]{16,256}$/u.test(token)) return null;
      const record = await findToken(token),
        scopes = parseAdmittedProductionScopes(
          record?.scope,
          enablePreferenceWrite,
          enableMonitoringWrite,
          enableAdditionWrite,
          enableTargetedSearchWrite,
          enableReleaseGrabWrite,
          enableMonitoringBulk,
          enableAdditionBulk,
          enablePolicyWrite,
          enableModeWrite,
          enableTargetedSearchBulk,
          enableReleaseGrabBulk,
          enableGlobalSupervision,
          enableMcpStatistics,
          enableGoalWrite,
          enableUpgradeDraft,
        );
      if (
        !record?.isValid ||
        !scopes ||
        record.aud !== resource.href ||
        !Number.isSafeInteger(record.exp) ||
        !record.accountId ||
        !record.grantId ||
        !(await admitsClient(record.clientId))
      )
        return null;
      const consent = await readConsent(record.grantId, record.clientId),
        at = now();
      if (
        !consent ||
        consent.id !== record.grantId ||
        consent.accountId !== record.accountId ||
        consent.clientId !== record.clientId ||
        consent.scope !== "library:read" ||
        !consent.sources.length ||
        !Number.isSafeInteger(at) ||
        record.exp <= Math.floor(at / 1000) ||
        !productionOAuthGrantScopeSubset(
          scopes.join(" "),
          [consent.scope, ...(consent.additionalScopes ?? [])].join(" "),
          enablePreferenceWrite,
          enableMonitoringWrite,
          enableAdditionWrite,
          enableTargetedSearchWrite,
          enableReleaseGrabWrite,
          enableMonitoringBulk,
          enableAdditionBulk,
          enablePolicyWrite,
          enableModeWrite,
          enableTargetedSearchBulk,
          enableReleaseGrabBulk,
          enableGlobalSupervision,
          enableMcpStatistics,
          enableGoalWrite,
          enableUpgradeDraft,
        )
      )
        return null;
      return {
        token,
        clientId: record.clientId,
        resource: new URL(resource.href),
        expiresAt: record.exp,
        scopes: [...scopes],
        extra: {
          accountId: record.accountId,
          consentId: record.grantId,
          ...(consent.customRole ? { customRole: consent.customRole } : {}),
        },
      };
    } catch {
      return null;
    }
  };
}
