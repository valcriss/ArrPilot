import { isIP } from "node:net";
import { posix } from "node:path";
import { URL } from "node:url";

type Environment = Readonly<Record<string, string | undefined>>;

type SecretState =
  | { state: "missing" | "conflict" | "invalid" }
  | { state: "value-formatted"; value: string }
  | { state: "file-declared"; file: string };

function exact(value: string) {
  return (
    value === value.trim() &&
    Array.from(value).every((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
  );
}

function publicOrigin(value: string | undefined) {
  if (!value) return "missing";
  if (
    value.length > 512 ||
    !exact(value) ||
    !/^https:\/\/[^/?#\\@]+\/?$/iu.test(value)
  )
    return "invalid";
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !url.hostname ||
      url.hostname.includes("*") ||
      url.hostname === "localhost" ||
      url.hostname.endsWith(".localhost") ||
      url.hostname.startsWith("127.") ||
      ["0.0.0.0", "[::]", "[::1]"].includes(url.hostname)
    )
      return "invalid";
    return "https-origin";
  } catch {
    return "invalid";
  }
}

function listenAddress(value = "127.0.0.1") {
  if (value === "127.0.0.1" || value === "::1") return "loopback";
  return isIP(value) ? "non-loopback" : "invalid";
}

function listenPort(value = "8080") {
  return /^\d{1,5}$/u.test(value) &&
    Number(value) >= 1 &&
    Number(value) <= 65_535
    ? "valid"
    : "invalid";
}

function proxyAddress(value: string) {
  const match = /^([^/]+)(?:\/(\d{1,3}))?$/u.exec(value);
  if (!match) return false;
  const address = match[1]!;
  const family = isIP(address);
  if (
    !family ||
    address.includes("%") ||
    address === "0.0.0.0" ||
    address === "::"
  )
    return false;
  if (match[2] === undefined) return true;
  const bits = Number(match[2]);
  return bits >= 1 && bits <= (family === 4 ? 32 : 128);
}

function proxyPolicy(value = "false") {
  if (value === "false") return "disabled";
  if (!exact(value) || value.length > 512) return "invalid";
  const entries = value.split(",").map((item) => item.trim());
  return entries.length <= 16 && entries.every(proxyAddress)
    ? "explicit-addresses"
    : "invalid";
}

function secret(
  value: string | undefined,
  file: string | undefined,
): SecretState {
  if (value && file) return { state: "conflict" };
  if (value) {
    return /^[\da-f]{64}$/iu.test(value)
      ? { state: "value-formatted", value: value.toLowerCase() }
      : { state: "invalid" };
  }
  if (file) {
    return file.length <= 4096 &&
      exact(file) &&
      posix.isAbsolute(file) &&
      !file.startsWith("//") &&
      !file.endsWith("/") &&
      !file.split("/").includes("..")
      ? { state: "file-declared", file: posix.normalize(file) }
      : { state: "invalid" };
  }
  return { state: "missing" };
}

function separation(left: SecretState, right: SecretState) {
  if (left.state === "value-formatted" && right.state === "value-formatted")
    return left.value === right.value ? "same-material" : "distinct-values";
  if (left.state === "file-declared" && right.state === "file-declared")
    return left.file === right.file ? "same-file" : "not-verified";
  return "not-verified";
}

/** Review the declared settings only. This does not read key files, probe
 * the network, change runtime configuration, or attest deployment readiness. */
export function reviewDeploymentConfiguration(env: Environment) {
  const encryption = secret(
    env["ARRPILOT_ENCRYPTION_KEY"],
    env["ARRPILOT_ENCRYPTION_KEY_FILE"],
  );
  const session = secret(
    env["ARRPILOT_SESSION_SECRET"],
    env["ARRPILOT_SESSION_SECRET_FILE"],
  );
  const checks = {
    publicOrigin: publicOrigin(env["ARRPILOT_PUBLIC_URL"]),
    bindAddress: listenAddress(env["ARRPILOT_BIND_IP"]),
    publishedPort: listenPort(env["ARRPILOT_PORT"]),
    trustedProxy: proxyPolicy(env["ARRPILOT_TRUST_PROXY"]),
    encryptionKey: encryption.state,
    sessionSecret: session.state,
    secrets: separation(encryption, session),
  } as const;
  const review = Object.values(checks).some((state) =>
    [
      "missing",
      "invalid",
      "conflict",
      "same-material",
      "same-file",
      "non-loopback",
    ].includes(state),
  );
  return {
    status: review ? ("needs-review" as const) : ("syntax-checked" as const),
    checks,
    readiness: "not-assessed" as const,
    verified: {
      files: false,
      https: false,
      proxyTraffic: false,
      database: false,
    },
  };
}
