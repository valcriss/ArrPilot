import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual, type KeyObject } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { readWebSessionDigest } from "@arrpilot/security";
import { z } from "zod";
import type { createLocalPrivateWebConsentRequests } from "../application/local-mcp-oauth-consent-requests.js";
import type { createWebBrowserAdmission } from "./web-browser-admission.js";

const path = "/api/v1/local-mcp/consent";
const decision = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("deny") }),
  z.strictObject({
    kind: z.literal("approve"),
    sources: z
      .array(
        z.string().regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
      )
      .min(1)
      .max(32),
  }),
]);
export type ProxyReadConsent = Readonly<{
  pending: Pick<
    ReturnType<typeof createLocalPrivateWebConsentRequests>,
    "preview" | "decideBound"
  >;
  csrfKey: KeyObject;
  bindSessionDigest?: true;
}>;

type Transport = ReturnType<typeof createWebBrowserAdmission>;
type ResolveSession = (token: string) => Promise<{ userId: string } | null>;
const privateReply = (reply: FastifyReply) =>
  reply
    .header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer")
    .header("X-Content-Type-Options", "nosniff")
    .header("Cross-Origin-Resource-Policy", "same-origin")
    .header("Vary", "Cookie");
function csrfMatches(headers: readonly string[], expected: string) {
  let value: string | undefined;
  if (headers.length % 2 !== 0) return false;
  for (let i = 0; i < headers.length; i += 2) {
    if (headers[i]!.toLowerCase() !== "x-arrpilot-csrf") continue;
    if (value !== undefined) return false;
    value = headers[i + 1];
  }
  if (!value || !/^[A-Za-z0-9_-]{43}$/u.test(value)) return false;
  const actual = Buffer.from(value, "base64url"),
    target = Buffer.from(expected, "base64url");
  try {
    return (
      actual.length === 32 &&
      actual.toString("base64url") === value &&
      timingSafeEqual(actual, target)
    );
  } finally {
    actual.fill(0);
    target.fill(0);
  }
}

/** Read-only consent, only on an explicitly admitted HTTPS browser service
 * with a separately derived CSRF key. No route accepts a caller's actor ID or
 * grants write scopes. The approving persisted session is re-read by the grant. */
export function registerProxyReadConsent(
  app: FastifyInstance,
  transport: Transport,
  resolveSession: ResolveSession,
  { pending, csrfKey, bindSessionDigest }: ProxyReadConsent,
) {
  if (
    csrfKey.type !== "secret" ||
    csrfKey.symmetricKeySize !== 32 ||
    !transport.origin.startsWith("https://")
  )
    throw new Error("Invalid read consent binding");
  const readGuard = {
    onRequest(request: FastifyRequest, reply: FastifyReply, done: () => void) {
      if (!transport.admitsRequest(request.raw)) {
        void privateReply(reply).code(403).send();
        return;
      }
      done();
    },
  };
  const writeGuard = {
    bodyLimit: 1536,
    onRequest(request: FastifyRequest, reply: FastifyReply, done: () => void) {
      if (transport.mutationClient(request.raw) === null) {
        void privateReply(reply).code(403).send();
        return;
      }
      done();
    },
  };
  async function handle(request: FastifyRequest, reply: FastifyReply) {
    privateReply(reply);
    const url = request.raw.url ?? "";
    const id = url.startsWith(path + "/") ? url.slice(path.length + 1) : "";
    if (!/^[a-f0-9]{32}$/u.test(id)) return reply.code(404).send();
    const token = transport.cookies.read("session", request.raw.rawHeaders);
    if (token === null) return reply.code(401).send();
    const session = await resolveSession(token);
    if (!session) return reply.code(401).send();
    const userId = session.userId;
    const stillSignedIn = async () =>
      (await resolveSession(token))?.userId === userId;
    const stillOwner = async () =>
      (await stillSignedIn()) && !reply.raw.destroyed;
    const preview = await pending.preview(userId, id);
    if (!(await stillOwner())) return reply.code(401).send();
    if (!preview || preview.scope !== "library:read")
      return reply.code(404).send();
    const csrf = createHmac("sha256", csrfKey)
      .update("arrpilot-proxy-read-consent/v1\\0")
      .update(transport.origin)
      .update("\\0")
      .update(token)
      .update("\\0")
      .update(id)
      .digest("base64url");
    if (request.method === "GET") return reply.send({ ...preview, csrf });
    if (!csrfMatches(request.raw.rawHeaders, csrf))
      return reply.code(403).send();
    const parsed = decision.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send();
    if (!(await stillOwner())) return reply.code(401).send();
    const args = [userId, id, parsed.data, stillOwner, stillSignedIn] as const;
    const accepted = await (bindSessionDigest === true
      ? pending.decideBound(...args, () => readWebSessionDigest(token))
      : pending.decideBound(...args));
    return reply.code(accepted ? 204 : 404).send();
  }
  app.get(path + "/:handle", readGuard, handle);
  app.post(path + "/:handle", writeGuard, handle);
}
