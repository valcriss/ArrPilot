import { domainToASCII } from "node:url";

const atom = /^[A-Za-z0-9!#$%&'*+/=?^_{}|~\x60-]+$/;
const domainInput = /^[\p{L}\p{M}\p{N}.\u3002\uFF0E\uFF61-]+$/u;
const domainLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export type AccountEmail = Readonly<{
  key: string;
  deliveryAddress: string;
}>;

/**
 * ArrPilot account identity, not proof of mailbox ownership or deliverability.
 * Login is ASCII case-insensitive; preserve local-part case for future mail.
 */
export function normalizeAccountEmail(value: unknown): AccountEmail | null {
  if (
    typeof value !== "string" ||
    value.length > 1024 ||
    /\p{C}/u.test(value)
  ) {
    return null;
  }

  const [local, inputDomain, ...extra] = value.trim().split("@");
  if (
    !local ||
    !inputDomain ||
    extra.length !== 0 ||
    local.length > 64 ||
    !local.split(".").every((part) => atom.test(part)) ||
    !domainInput.test(inputDomain)
  ) {
    return null;
  }

  const domain = domainToASCII(inputDomain).toLowerCase();
  const labels = domain.split(".");
  if (
    local.length + 1 + domain.length > 254 ||
    labels.length < 2 ||
    !labels.every((label) => domainLabel.test(label)) ||
    !/[a-z]/.test(labels.at(-1) ?? "")
  ) {
    return null;
  }

  return Object.freeze({
    key: local.toLowerCase() + "@" + domain,
    deliveryAddress: local + "@" + domain,
  });
}
