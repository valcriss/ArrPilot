import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual, type KeyObject } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  parseAdmittedProductionScopes,
  productionScopeLabels,
} from "../application/production-oauth-read-scope-policy.js";
import { readWebSessionDigest } from "@arrpilot/security";
import type {
  NativeCommandOperation,
  NativePolicyOperation,
  ProductionOAuthReadGrantStore,
} from "@arrpilot/database";
import type { createLocalPrivateOAuthInteraction } from "./local-private-oauth-interaction.js";
import type { createWebBrowserAdmission } from "./web-browser-admission.js";
import {
  localPrivateInteractionPath,
  localPrivateOAuthScope,
} from "../application/local-private-oauth-provider.js";
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/u;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const expiresMs = 120000;
const maxBytes = 4096;
type Provider = Parameters<
  typeof createLocalPrivateOAuthInteraction
>[0]["provider"];
type CommandRevisions = Readonly<
  Partial<Record<NativeCommandOperation, string>>
>;
type PolicyRevisions = Readonly<Partial<Record<NativePolicyOperation, string>>>;
type Source = Readonly<{
  id: string;
  name: string;
  revision: string;
  monitoringRevision?: string;
  additionRevision?: string;
  commandRevisions?: CommandRevisions;
  policyRevisions?: PolicyRevisions;
}>;
type Browser = ReturnType<typeof createWebBrowserAdmission>;
type Grants = Pick<ProductionOAuthReadGrantStore, "activate" | "revokeGrant">;
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
function reply(response: ServerResponse, status: number) {
  if (!response.destroyed && !response.headersSent)
    response.writeHead(status, headers).end();
}
function safeSources(
  input: readonly Source[] | null,
  monitoring = false,
  addition = false,
  commands: readonly NativeCommandOperation[] = [],
  policies: readonly NativePolicyOperation[] = [],
) {
  if (
    !Array.isArray(input) ||
    input.length > 16 ||
    input.some((row) => !row) ||
    new Set(input.map((row) => row.id)).size !== input.length ||
    input.some(
      (row) =>
        !row ||
        !sourcePattern.test(row.id) ||
        typeof row.name !== "string" ||
        row.name.length < 1 ||
        row.name.length > 120 ||
        !/^[0-9a-f]{64}$/u.test(row.revision) ||
        (monitoring
          ? typeof row.monitoringRevision !== "string" ||
            !/^[0-9a-f]{64}$/u.test(row.monitoringRevision)
          : row.monitoringRevision !== undefined) ||
        (addition
          ? typeof row.additionRevision !== "string" ||
            !/^[0-9a-f]{64}$/u.test(row.additionRevision)
          : row.additionRevision !== undefined) ||
        (commands.length
          ? !row.commandRevisions ||
            Object.keys(row.commandRevisions).length !== commands.length ||
            commands.some(
              (op) =>
                typeof row.commandRevisions?.[op] !== "string" ||
                !/^[0-9a-f]{64}$/u.test(row.commandRevisions[op]!),
            )
          : row.commandRevisions !== undefined) ||
        (policies.length
          ? !row.policyRevisions ||
            Object.keys(row.policyRevisions).length !== policies.length ||
            policies.some(
              (op) =>
                typeof row.policyRevisions?.[op] !== "string" ||
                !/^[0-9a-f]{64}$/u.test(row.policyRevisions[op]!),
            )
          : row.policyRevisions !== undefined),
    )
  )
    return null;
  return input.map(
    ({
      id,
      name,
      revision,
      monitoringRevision,
      additionRevision,
      commandRevisions,
      policyRevisions,
    }) => ({
      id,
      name,
      revision,
      ...(monitoringRevision ? { monitoringRevision } : {}),
      ...(additionRevision ? { additionRevision } : {}),
      ...(commandRevisions
        ? {
            commandRevisions: Object.fromEntries(
              commands.map((op) => [op, commandRevisions[op]!]),
            ),
          }
        : {}),
      ...(policyRevisions
        ? {
            policyRevisions: Object.fromEntries(
              policies.map((op) => [op, policyRevisions[op]!]),
            ),
          }
        : {}),
    }),
  );
}
async function readForm(request: IncomingMessage) {
  const values = new Map<string, string[]>();
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i]!.toLowerCase();
    if (!["content-type", "content-length", "transfer-encoding"].includes(name))
      continue;
    values.set(name, [...(values.get(name) ?? []), request.rawHeaders[i + 1]!]);
  }
  const type = values.get("content-type"),
    length = values.get("content-length");
  if (
    type?.length !== 1 ||
    !/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/iu.test(
      type[0]!,
    ) ||
    length?.length !== 1 ||
    !/^\d{1,4}$/u.test(length[0]!) ||
    Number(length[0]) < 1 ||
    Number(length[0]) > maxBytes ||
    values.has("transfer-encoding")
  )
    return null;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const raw of request) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    size += chunk.length;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  if (size !== Number(length[0])) return null;
  let parsed: URLSearchParams;
  try {
    parsed = new URLSearchParams(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    return null;
  }
  if (
    [...parsed.keys()].some(
      (key) => !["csrf", "decision", "source"].includes(key),
    )
  )
    return null;
  const csrf = parsed.getAll("csrf"),
    decision = parsed.getAll("decision"),
    sources = parsed.getAll("source");
  if (
    csrf.length !== 1 ||
    !/^[a-f0-9]{64}$/u.test(csrf[0]!) ||
    decision.length !== 1 ||
    !["approve", "deny"].includes(decision[0]!) ||
    sources.length > 2 ||
    new Set(sources).size !== sources.length ||
    !sources.every((id) => sourcePattern.test(id)) ||
    (decision[0] === "approve" && sources.length === 0)
  )
    return null;
  return { csrf: csrf[0]!, decision: decision[0]!, sources };
}

/** Production interaction is bound to the provider's interaction cookie AND
 * the current, independently authenticated browser session. No synthetic
 * account or pre-selected cross-user grants. Every approved source is
 * selectively re-read and transactionally bound to the approving session. */
export function createProductionOAuthInteraction({
  provider,
  browser,
  transportAdmitted,
  resource,
  callbackFor,
  resolveSession,
  readSources,
  grants,
  csrfKey,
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
  provider: Provider;
  browser: Browser;
  transportAdmitted: (request: IncomingMessage) => boolean;
  resource: URL;
  callbackFor: (id: unknown) => Promise<string | null>;
  resolveSession: (token: string) => Promise<{ userId: string } | null>;
  readSources: (
    actor: string,
    digest: Uint8Array,
    scopes: readonly string[],
  ) => Promise<readonly Source[] | null>;
  grants: Grants;
  csrfKey: KeyObject;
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
  if (
    csrfKey.type !== "secret" ||
    csrfKey.symmetricKeySize !== 32 ||
    resource.origin !== browser.origin ||
    resource.pathname !== "/mcp"
  )
    throw new Error("Production OAuth consent admission blocked");
  const pending = new Map<
    string,
    {
      actor: string;
      client: string;
      redirect: string;
      scope: string;
      csrf: string;
      sources: readonly string[];
      revisions: Readonly<Record<string, string>>;
      monitoringRevisions?: Readonly<Record<string, string>>;
      additionRevisions?: Readonly<Record<string, string>>;
      commandRevisions?: Readonly<Record<string, CommandRevisions>>;
      policyRevisions?: Readonly<Record<string, PolicyRevisions>>;
      expires: number;
    }
  >();
  const replace = { mergeWithLastSubmission: false } as const;
  const mac = (
    uid: string,
    actor: string,
    client: string,
    redirect: string,
    scope: string,
    digest: Uint8Array,
    sources: readonly string[],
    revisions: Readonly<Record<string, string>>,
    monitoringRevisions: Readonly<Record<string, string>> | undefined,
    additionRevisions: Readonly<Record<string, string>> | undefined,
    commandRevisions: Readonly<Record<string, CommandRevisions>> | undefined,
    policyRevisions: Readonly<Record<string, PolicyRevisions>> | undefined,
    expires: number,
  ) =>
    createHmac("sha256", csrfKey)
      .update(
        JSON.stringify([
          "arrpilot-production-oauth-consent-v1",
          uid,
          actor,
          client,
          redirect,
          scope,
          Buffer.from(digest).toString("hex"),
          sources.map((id) => [
            id,
            revisions[id],
            monitoringRevisions?.[id] ?? null,
            additionRevisions?.[id] ?? null,
            commandRevisions?.[id] ?? null,
            policyRevisions?.[id] ?? null,
          ]),
          expires,
        ]),
      )
      .digest("hex");
  async function denied(req: IncomingMessage, res: ServerResponse) {
    await provider.interactionFinished(
      req,
      res,
      { error: "access_denied" },
      replace,
    );
  }
  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (!transportAdmitted(request)) return reply(response, 403);
    const originHeaders = request.rawHeaders.flatMap((name, index) =>
      index % 2 === 0 && name.toLowerCase() === "origin"
        ? [request.rawHeaders[index + 1]]
        : [],
    );
    if (
      originHeaders.length > 1 ||
      (originHeaders.length === 1 && originHeaders[0] !== browser.origin)
    )
      return reply(response, 403);
    if (
      request.method === "GET" &&
      request.headers["sec-fetch-site"] === "cross-site" &&
      (request.headers["sec-fetch-mode"] !== "navigate" ||
        request.headers["sec-fetch-dest"] !== "document")
    )
      return reply(response, 403);
    const { uid, prompt, params } = await provider.interactionDetails(
      request,
      response,
    );
    const client = params.client_id,
      redirect = params.redirect_uri;
    const requestedScopes = parseAdmittedProductionScopes(
      params.scope,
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
    const scope = requestedScopes?.join(" ");
    const commands: NativeCommandOperation[] = [
      ...(requestedScopes?.includes("downloads:write")
        ? ["targeted-search" as const]
        : []),
      ...(requestedScopes?.includes("release:grab")
        ? ["release-grab" as const]
        : []),
    ];
    const policies: NativePolicyOperation[] = [
      ...(requestedScopes?.includes("series:policy")
        ? ["series-policy" as const]
        : []),
      ...(requestedScopes?.includes("season:policy")
        ? ["season-policy" as const]
        : []),
    ];
    const monitoring = requestedScopes?.includes("monitoring:write") === true;
    const addition =
      requestedScopes?.some((v) => v === "media:add" || v === "series:add") ===
      true;
    if (
      !uidPattern.test(uid) ||
      request.url !== localPrivateInteractionPath + uid ||
      !["GET", "POST"].includes(request.method ?? "") ||
      prompt.name !== "login" ||
      typeof client !== "string" ||
      typeof redirect !== "string" ||
      redirect !== (await callbackFor(client)) ||
      !requestedScopes ||
      !scope ||
      !(
        params.resource === resource.href ||
        (Array.isArray(params.resource) &&
          params.resource.length === 1 &&
          params.resource[0] === resource.href)
      )
    )
      return reply(response, 403);
    const token = browser.cookies.read("session", request.rawHeaders);
    const session = token === null ? null : await resolveSession(token);
    if (!session || !token) {
      if (request.method !== "GET") return reply(response, 401);
      response
        .writeHead(303, { ...headers, Location: "/login#oauth-resume=" + uid })
        .end();
      return;
    }
    const digest = readWebSessionDigest(token);
    if (!digest) return reply(response, 401);
    try {
      const at = now();
      if (!Number.isSafeInteger(at) || at <= 0) return reply(response, 503);
      for (const [id, value] of pending)
        if (value.expires <= at) pending.delete(id);
      if (request.method === "GET") {
        const visible = safeSources(
          await readSources(session.userId, digest, requestedScopes),
          monitoring,
          addition,
          commands,
          policies,
        );
        if (!visible) return reply(response, 403);
        if (!pending.has(uid) && pending.size >= 32)
          return reply(response, 429);
        const ids = visible.map((row) => row.id),
          expires = at + expiresMs;
        const revisions = Object.fromEntries(
          visible.map((row) => [row.id, row.revision]),
        );
        const monitoringRevisions = monitoring
          ? Object.fromEntries(
              visible.map((row) => [row.id, row.monitoringRevision!]),
            )
          : undefined;
        const additionRevisions = addition
          ? Object.fromEntries(
              visible.map((row) => [row.id, row.additionRevision!]),
            )
          : undefined;
        const commandRevisions = commands.length
          ? Object.fromEntries(
              visible.map((row) => [row.id, row.commandRevisions!]),
            )
          : undefined;
        const policyRevisions = policies.length
          ? Object.fromEntries(
              visible.map((row) => [row.id, row.policyRevisions!]),
            )
          : undefined;
        const csrf = mac(
          uid,
          session.userId,
          client,
          redirect,
          scope,
          digest,
          ids,
          revisions,
          monitoringRevisions,
          additionRevisions,
          commandRevisions,
          policyRevisions,
          expires,
        );
        pending.set(uid, {
          revisions,
          ...(monitoringRevisions ? { monitoringRevisions } : {}),
          ...(additionRevisions ? { additionRevisions } : {}),
          ...(commandRevisions ? { commandRevisions } : {}),
          ...(policyRevisions ? { policyRevisions } : {}),
          actor: session.userId,
          client,
          redirect,
          scope,
          csrf,
          sources: ids,
          expires,
        });
        const rows = visible
          .map(
            (row) =>
              `<label><input type="checkbox" name="source" value="${escape(row.id)}"> ${escape(row.name)}</label><br>`,
          )
          .join("");
        const clientName =
          client === "https://chatgpt.com/oauth/client.json"
            ? "Document client ChatGPT vérifié"
            : "Client OAuth enregistré ou configuré";
        const scopeRows = requestedScopes
          .map(
            (value) =>
              `<li>${escape(productionScopeLabels[value])} (${escape(value)})</li>`,
          )
          .join("");
        const writing = requestedScopes.includes("preferences:write");
        const explanation = requestedScopes.includes("quality:rules:write")
          ? "Choisissez une source Radarr HTTPS autorisée pour la recherche ciblée. Le client peut préparer puis enregistrer, après votre confirmation explicite, un brouillon désactivé de règle d’amélioration pour un film. Aucune activation planifiée, recherche ou écriture native Arr. L’activation reste une décision Web distincte."
          : requestedScopes.includes("quality:goals:write")
            ? "Choisissez au plus deux sources Radarr HTTPS. Après votre confirmation explicite, ce client peut créer, évaluer, mettre en pause, reprendre ou supprimer uniquement vos objectifs personnels non planifiés pour un seul film. Ce consentement est révocable. Aucune modification Arr, recherche, téléchargement, planification ou notification."
            : requestedScopes.includes("supervision:statistics")
              ? "Vous autorisez ce client à lire les statistiques agrégées des callbacks MCP de toute l’installation, dont les codes stables pseudonymisés des acteurs et clients OAuth, sans nom, e-mail, conversation, paramètre ni résultat. Les erreurs de transport avant exécution ne sont pas incluses. Choisissez au plus deux sources déjà autorisées comme ancrage. Cet accès distinct est révocable, sans modification technique."
              : requestedScopes.includes("supervision:global")
                ? "Vous autorisez ce client à lire la santé administrative et les agrégats de toute l’installation, y compris les instances qui ne figurent pas dans les sources sélectionnées, ainsi que l’état des sauvegardes et les notifications internes. Choisissez au plus deux sources déjà autorisées comme ancrage de consentement. Aucune clé API, restauration ni modification technique. Accès révocable."
                : policies.length
                  ? "Choisissez au plus deux sources Sonarr HTTPS déjà autorisées séparément pour chaque politique demandée. La surveillance globale, future ou saisonnière ne change qu’après aperçu et confirmation explicite ; aucune recherche ni modification implicite des épisodes. Une activation peut autoriser des recherches automatiques futures dans Arr. Cet accès est révocable, aucune clé API transmise."
                  : commands.length
                    ? "Choisissez au plus deux sources HTTPS déjà autorisées pour chacune des commandes natives demandées. Chaque recherche ou saisie de release requiert votre confirmation explicite, peut provoquer un téléchargement et ne doit jamais être relancée automatiquement. Aucune clé API ne sera transmise. Les autres autorisations éventuelles sont décrites ci-dessus. Cet accès est révocable."
                    : addition
                      ? "Choisissez au plus deux sources HTTPS déjà autorisées séparément pour les ajouts natifs. Ce client pourra préparer un ajout exact et le soumettre uniquement après votre confirmation explicite de la destination et du mode. Une recherche peut être déclenchée uniquement si elle figure dans le choix confirmé. Vos clés API ne sont jamais transmises. Cet accès est révocable."
                      : monitoring
                        ? "Choisissez au plus deux sources HTTPS déjà autorisées séparément pour la surveillance native. Ce client pourra préparer puis modifier la surveillance d’un film ou d’un épisode précis seulement après votre confirmation explicite. Aucune recherche ou commande de téléchargement ne sera déclenchée directement, mais une activation peut autoriser des recherches automatiques futures dans Arr. Vos clés API ne sont jamais transmises. Cet accès est révocable." +
                          (writing
                            ? " Vos préférences locales pourront également être modifiées après confirmation."
                            : "")
                        : writing
                          ? "Choisissez au plus deux sources HTTPS. Vous autorisez ce client à lire et à modifier vos préférences locales d’un titre ou épisode précis après votre confirmation explicite. Vous pouvez révoquer cet accès. Aucune clé API ni commande d’écriture Arr ne sera transmise."
                          : "Choisissez au plus deux sources. Aucune clé API ni action d’écriture ne sera transmise.";
        const groupExplanation = requestedScopes.some(
          (value) =>
            value === "monitoring:bulk" ||
            value === "media:bulk" ||
            value === "series:bulk" ||
            value === "downloads:bulk" ||
            value === "release:bulk",
        )
          ? " Les groupes autorisés nécessitent une confirmation explicite du plan exact et chaque élément est contrôlé séparément. Un résultat ambigu arrête la suite ; aucun élément n’est relancé automatiquement."
          : "";
        const modeExplanation = requestedScopes.includes("monitoring:mode")
          ? " Les modes d’épisodes nécessitent un aperçu de 100 positions modifiées au maximum sur une série Sonarr exacte et la confirmation du plan inchangé. Jusqu’à deux commandes natives distinctes, non atomiques ; un résultat ambigu arrête la suite. Aucun changement de série/saison, recherche ou suppression implicite."
          : "";
        const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Autoriser un client · ArrPilot</title><h1>Autoriser un client MCP</h1><p>${escape(clientName)} (${escape(client)}). Autorisations demandées (${addition || monitoring || commands.length || policies.length ? "lecture et écritures natives explicitement limitées" : writing ? "lecture et écriture locale limitée" : "lecture seule"}) :</p><ul>${scopeRows}</ul><p>${explanation}${groupExplanation}${modeExplanation}</p><form method="post" action="${localPrivateInteractionPath + uid}"><input type="hidden" name="csrf" value="${csrf}">${rows || "<p>Aucune source approuvée disponible.</p>"}<button name="decision" value="approve">Autoriser</button> <button name="decision" value="deny">Refuser</button></form></html>`;
        response
          .writeHead(200, {
            ...headers,
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy":
              "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
          })
          .end(html);
        return;
      }
      if (browser.mutationClient(request) === null) return reply(response, 403);
      const form = await readForm(request),
        row = pending.get(uid);
      if (
        !form ||
        !row ||
        row.expires <= at ||
        row.actor !== session.userId ||
        row.client !== client ||
        row.redirect !== redirect ||
        row.scope !== scope ||
        !timingSafeEqual(Buffer.from(form.csrf), Buffer.from(row.csrf)) ||
        !timingSafeEqual(
          Buffer.from(row.csrf),
          Buffer.from(
            mac(
              uid,
              session.userId,
              client,
              redirect,
              scope,
              digest,
              row.sources,
              row.revisions,
              row.monitoringRevisions,
              row.additionRevisions,
              row.commandRevisions,
              row.policyRevisions,
              row.expires,
            ),
          ),
        )
      )
        return reply(response, 403);
      pending.delete(uid);
      if (form.decision === "deny") {
        await denied(request, response);
        return;
      }
      const current = safeSources(
        await readSources(session.userId, digest, requestedScopes),
        monitoring,
        addition,
        commands,
        policies,
      );
      if (
        !current ||
        form.sources.some(
          (id) =>
            !row.sources.includes(id) ||
            !current.some(
              (source) =>
                source.id === id &&
                source.revision === row.revisions[id] &&
                (!monitoring ||
                  source.monitoringRevision ===
                    row.monitoringRevisions?.[id]) &&
                (!addition ||
                  source.additionRevision === row.additionRevisions?.[id]) &&
                commands.every(
                  (op) =>
                    source.commandRevisions?.[op] ===
                    row.commandRevisions?.[id]?.[op],
                ) &&
                policies.every(
                  (op) =>
                    source.policyRevisions?.[op] ===
                    row.policyRevisions?.[id]?.[op],
                ),
            ),
        ) ||
        (await resolveSession(token))?.userId !== session.userId
      ) {
        await denied(request, response);
        return;
      }
      const grant = new provider.Grant({
        accountId: session.userId,
        clientId: client,
      });
      grant.addResourceScope(resource.href, scope);
      // The registered client may declare the same library:read permission
      // at both authorization-server and resource levels. No additional
      // identity/openid scope is approved here.
      (
        grant as typeof grant & { addOIDCScope: (scope: string) => void }
      ).addOIDCScope(scope);
      const grantId = await grant.save();
      try {
        if (
          !(await grants.activate({
            clientId: client,
            grantId,
            accountId: session.userId,
            sessionDigest: digest,
            ...(scope !== localPrivateOAuthScope ? { scope } : {}),
            sources: form.sources,
            revisions: Object.fromEntries(
              form.sources.map((id) => [id, row.revisions[id]!]),
            ),
            ...(policies.length
              ? {
                  policyRevisions: Object.fromEntries(
                    form.sources.map((id) => [id, row.policyRevisions![id]!]),
                  ),
                }
              : {}),
            ...(commands.length
              ? {
                  commandRevisions: Object.fromEntries(
                    form.sources.map((id) => [id, row.commandRevisions![id]!]),
                  ),
                }
              : {}),
            ...(addition
              ? {
                  additionRevisions: Object.fromEntries(
                    form.sources.map((id) => [id, row.additionRevisions![id]!]),
                  ),
                }
              : {}),
            ...(monitoring
              ? {
                  monitoringRevisions: Object.fromEntries(
                    form.sources.map((id) => [
                      id,
                      row.monitoringRevisions![id]!,
                    ]),
                  ),
                }
              : {}),
          }))
        ) {
          await grant.destroy();
          await denied(request, response);
          return;
        }
        await provider.interactionFinished(
          request,
          response,
          {
            login: { accountId: session.userId, remember: false },
            consent: { grantId },
          },
          replace,
        );
      } catch (error) {
        try {
          await grants.revokeGrant(client, grantId, session.userId);
        } finally {
          await grant.destroy();
        }
        throw error;
      }
    } finally {
      digest.fill(0);
    }
  }
  return Object.freeze({
    handle,
    close() {
      pending.clear();
    },
  });
}
