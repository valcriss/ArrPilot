import { randomBytes } from "node:crypto";
import { parseAdmittedProductionScopes } from "./production-oauth-read-scope-policy.js";
import {
  chatgptRedirect,
  claudeManualRedirect,
} from "./production-oauth-client-policy.js";
export const productionRegistrationLifetimeSeconds = 90 * 86400;
const callbacks = new Set([chatgptRedirect, claudeManualRedirect]);
const fields = new Set([
  "client_name",
  "redirect_uris",
  "grant_types",
  "response_types",
  "token_endpoint_auth_method",
  "application_type",
  "scope",
]);
const exact = (value: unknown, expected: readonly string[]) =>
  Array.isArray(value) &&
  value.length === expected.length &&
  new Set(value).size === value.length &&
  expected.every((item) => value.includes(item));
export const isProductionRegistrationClientId = (
  value: unknown,
): value is string =>
  typeof value === "string" && /^aprod-[A-Za-z0-9_-]{32}$/u.test(value);
/** The two documented stable callbacks are admitted, without assuming the
 * party registering one is the named vendor. All registrations are immutable
 * public clients, exact code+refresh grant, no remote URLs or credentials. */
export function createProductionOAuthRegistrationPolicy(
  now = Date.now,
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
) {
  const attempts: number[] = [];
  let last = 0;
  function accepts(value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return false;
    const body = value as Record<string, unknown>;
    if (
      Object.keys(body).some((key) => !fields.has(key)) ||
      !Array.isArray(body.redirect_uris) ||
      body.redirect_uris.length !== 1 ||
      typeof body.redirect_uris[0] !== "string" ||
      !callbacks.has(body.redirect_uris[0]) ||
      !exact(body.grant_types, ["authorization_code", "refresh_token"]) ||
      !exact(body.response_types, ["code"]) ||
      body.token_endpoint_auth_method !== "none" ||
      (body.application_type !== undefined &&
        body.application_type !== "web") ||
      (body.scope !== undefined &&
        parseAdmittedProductionScopes(
          body.scope,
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
        ) === null)
    )
      return false;
    return (
      body.client_name === undefined ||
      (typeof body.client_name === "string" &&
        body.client_name.trim() === body.client_name &&
        body.client_name.length >= 1 &&
        body.client_name.length <= 100 &&
        ![...body.client_name].some((c) => {
          const code = c.charCodeAt(0);
          return code < 32 || code === 127;
        }))
    );
  }
  return Object.freeze({
    accepts,
    acceptsStored(id: unknown, body: unknown) {
      if (
        !isProductionRegistrationClientId(id) ||
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
      )
        return false;
      const metadata = body as Record<string, unknown>;
      return (
        metadata.client_id === id &&
        metadata.application_type === "web" &&
        accepts({
          redirect_uris: metadata.redirect_uris,
          grant_types: metadata.grant_types,
          response_types: metadata.response_types,
          token_endpoint_auth_method: metadata.token_endpoint_auth_method,
          application_type: metadata.application_type,
          scope: metadata.scope,
          client_name: metadata.client_name,
        }) &&
        [
          "client_secret",
          "client_secret_expires_at",
          "jwks_uri",
          "jwks",
          "sector_identifier_uri",
          "request_uris",
        ].every((key) => metadata[key] === undefined)
      );
    },
    reserveAttempt() {
      const current = now();
      if (!Number.isSafeInteger(current) || current <= 0 || current < last)
        return false;
      last = current;
      while (attempts[0] !== undefined && attempts[0] <= current - 60_000)
        attempts.shift();
      if (attempts.length >= 8) return false;
      attempts.push(current);
      return true;
    },
    createId: () => "aprod-" + randomBytes(24).toString("base64url"),
    clientLifetimeSeconds: productionRegistrationLifetimeSeconds,
  });
}
