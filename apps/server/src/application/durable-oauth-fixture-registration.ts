import { randomUUID } from "node:crypto";
import { readProductionOrigin } from "../network/production-origin.js";

const prefix = "fixture-dcr-";
export const fixtureRegistrationClientLifetime = 600;
const windowMs = 60_000;
const maxAttempts = 8;
const fields = new Set([
  "redirect_uris",
  "grant_types",
  "response_types",
  "token_endpoint_auth_method",
  "application_type",
  "client_name",
  "scope",
]);

export function isFixtureRegistrationClientId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^fixture-dcr-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      value,
    )
  );
}

function exactly(value: unknown, required: readonly string[]) {
  return (
    Array.isArray(value) &&
    value.length === required.length &&
    new Set(value).size === value.length &&
    required.every((item) => value.includes(item))
  );
}

/** Explicit synthetic DCR admission only. The provider parses JSON and owns
 * credential/protocol issuance. This gate never dereferences client metadata
 * or interprets a name as proof of the client's identity. */
export function createDurableOAuthFixtureRegistrationPolicy({
  issuer,
  callback,
  now = Date.now,
}: Readonly<{ issuer: string; callback: string; now?: () => number }>) {
  const origin = readProductionOrigin(issuer);
  const redirect = new URL(callback);
  const callbackOrigin = readProductionOrigin(redirect.origin);
  if (
    !origin ||
    !callbackOrigin ||
    !/\.(?:test|invalid)$/u.test(origin.hostname) ||
    !/\.(?:test|invalid)$/u.test(redirect.hostname) ||
    callbackOrigin.origin === origin.origin ||
    redirect.href !== callback ||
    callback !== redirect.origin + redirect.pathname ||
    !/^\/[A-Za-z0-9._~/-]+$/u.test(redirect.pathname) ||
    redirect.pathname.includes("//")
  )
    throw new Error("Invalid fixture registration policy");
  const attempts: number[] = [];
  let last = 0;
  return Object.freeze({
    callback,
    accepts(body: unknown) {
      if (!body || typeof body !== "object" || Array.isArray(body))
        return false;
      const metadata = body as Record<string, unknown>;
      if (Object.keys(metadata).some((key) => !fields.has(key))) return false;
      return (
        exactly(metadata.redirect_uris, [callback]) &&
        exactly(metadata.grant_types, [
          "authorization_code",
          "refresh_token",
        ]) &&
        exactly(metadata.response_types, ["code"]) &&
        metadata.token_endpoint_auth_method === "none" &&
        (metadata.application_type === undefined ||
          metadata.application_type === "web") &&
        (metadata.scope === undefined || metadata.scope === "library:read") &&
        (metadata.client_name === undefined ||
          (typeof metadata.client_name === "string" &&
            /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/u.test(metadata.client_name)))
      );
    },
    acceptsStored(id: unknown, body: unknown) {
      if (
        !isFixtureRegistrationClientId(id) ||
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
      )
        return false;
      const metadata = body as Record<string, unknown>;
      // Immutable encrypted records are created only after the input
      // allowlist succeeds. Revalidate authority-bearing fields on read.
      return (
        metadata.client_id === id &&
        exactly(metadata.redirect_uris, [callback]) &&
        exactly(metadata.grant_types, [
          "authorization_code",
          "refresh_token",
        ]) &&
        exactly(metadata.response_types, ["code"]) &&
        metadata.token_endpoint_auth_method === "none" &&
        metadata.application_type === "web" &&
        metadata.jwks_uri === undefined &&
        metadata.jwks === undefined &&
        metadata.sector_identifier_uri === undefined &&
        metadata.request_uris === undefined &&
        metadata.client_secret === undefined
      );
    },
    reserveAttempt() {
      const current = now();
      // A backward or invalid clock cannot replenish the limit.
      if (!Number.isSafeInteger(current) || current <= 0 || current < last)
        return false;
      last = current;
      while (attempts[0] !== undefined && attempts[0] <= current - windowMs)
        attempts.shift();
      if (attempts.length >= maxAttempts) return false;
      attempts.push(current);
      return true;
    },
    createId() {
      return prefix + randomUUID();
    },
  });
}
