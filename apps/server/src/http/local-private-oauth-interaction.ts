import type { IncomingMessage, ServerResponse } from "node:http";
import type { createLocalPrivateWebConsentRequests } from "../application/local-mcp-oauth-consent-requests.js";
import type { createLocalMcpPrivateConsent } from "../application/local-mcp-private-consent.js";
import {
  localPrivateInteractionPath,
  localPrivateOAuthScope,
  localPrivatePreferenceWriteScope,
  localPrivateTargetedSearchScope,
  localPrivateSupervisionScope,
  localPrivateMediaSearchScope,
  localPrivateMediaAddScope,
  localPrivateSeriesAddScope,
  localPrivateSeriesMonitorScope,
  localPrivateSeriesPolicyScope,
  localPrivateSeasonPolicyScope,
  localPrivateMovieMonitorScope,
  localPrivateReleaseGrabScope,
  parsePrivateOAuthScope,
} from "../application/local-private-oauth-provider.js";

type Pending = ReturnType<typeof createLocalPrivateWebConsentRequests>;
type ExistingApprovals = ReturnType<typeof createLocalMcpPrivateConsent>;
export type LocalPrivateOAuthApprovals = Pick<
  ExistingApprovals,
  "activate" | "close"
> & {
  read(id: string, clientId?: string): ReturnType<ExistingApprovals["read"]>;
  revokeSource(
    accountId: string,
    id: string,
    source: string,
    clientId?: string,
  ): boolean | Promise<boolean>;
  revokeGrant?(
    accountId: string,
    id: string,
    clientId?: string,
  ): boolean | Promise<boolean>;
};
type Active = LocalPrivateOAuthApprovals;
type Grant = {
  addResourceScope: (resource: string, scope: string) => void;
  save: () => Promise<string>;
  destroy: () => Promise<void>;
};
type Provider = {
  interactionDetails: (
    req: IncomingMessage,
    res: ServerResponse,
  ) => Promise<
    Readonly<{
      uid: string;
      prompt: { name: string };
      params: Record<string, unknown>;
    }>
  >;
  interactionFinished: (
    req: IncomingMessage,
    res: ServerResponse,
    result:
      | { error: "access_denied" }
      | {
          login: { accountId: string; remember: false };
          consent: { grantId: string };
        },
    options: { mergeWithLastSubmission: false },
  ) => Promise<void>;
  Grant: new (options: { accountId: string; clientId: string }) => Grant;
};

/** The provider has already verified the interaction cookie and exact
 * registration. No browser auth cookie is accepted or returned here. */
export function createLocalPrivateOAuthInteraction({
  provider,
  accountId,
  clientId: configuredClientId,
  admitsClient,
  redirectUri,
  resource,
  sourceIds,
  pending,
  approvals,
  onPending,
  now = Date.now,
  enablePreferences = false,
  enablePreferenceWrite = false,
  enableTargetedSearch = false,
  enableSupervision = false,
  enableMediaSearch = false,
  enableMediaAdd = false,
  enableSeriesAdd = false,
  enableSeriesMonitor = false,
  enableMovieMonitor = false,
  enableSeriesPolicy = false,
  enableSeasonPolicy = false,
  enableReleaseGrab = false,
}: {
  provider: Provider;
  accountId: string;
  clientId: string;
  admitsClient?: (clientId: string) => Promise<boolean>;
  redirectUri: string;
  resource: URL;
  sourceIds: readonly string[];
  pending: Pending;
  approvals: Active;
  onPending: (handle: string, res: ServerResponse) => void;
  now?: () => number;
  enablePreferences?: boolean;
  enablePreferenceWrite?: boolean;
  enableTargetedSearch?: boolean;
  enableSupervision?: boolean;
  enableMediaSearch?: boolean;
  enableMediaAdd?: boolean;
  enableSeriesAdd?: boolean;
  enableSeriesMonitor?: boolean;
  enableMovieMonitor?: boolean;
  enableSeriesPolicy?: boolean;
  enableSeasonPolicy?: boolean;
  enableReleaseGrab?: boolean;
}) {
  const handles = new Map<
    string,
    { handle: string; expiresAt: number; clientId: string }
  >();
  const sources = [...sourceIds];
  const audience = resource.href;
  const replace = { mergeWithLastSubmission: false } as const;

  return async (req: IncomingMessage, res: ServerResponse) => {
    const { uid, prompt, params } = await provider.interactionDetails(req, res);
    const clientId = params.client_id;
    const scope = parsePrivateOAuthScope(
      params.scope,
      enablePreferences,
      enablePreferenceWrite,
      enableTargetedSearch,
      enableSupervision,
      enableMediaSearch,
      enableMediaAdd,
      enableSeriesAdd,
      enableSeriesMonitor,
      enableMovieMonitor,
      enableSeriesPolicy,
      enableSeasonPolicy,
      enableReleaseGrab,
    );
    if (
      req.method !== "GET" ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(uid) ||
      req.url !== localPrivateInteractionPath + uid ||
      typeof clientId !== "string" ||
      (clientId !== configuredClientId &&
        (!admitsClient || !(await admitsClient(clientId)))) ||
      params.redirect_uri !== redirectUri ||
      scope === null ||
      !(
        params.resource === audience ||
        (Array.isArray(params.resource) &&
          params.resource.length === 1 &&
          params.resource[0] === audience)
      ) ||
      prompt.name !== "login"
    ) {
      res.writeHead(403, { "Cache-Control": "no-store" }).end();
      return;
    }
    const at = now();
    for (const [id, row] of handles)
      if (row.expiresAt <= at) handles.delete(id);

    const row = handles.get(uid);
    if (row && row.clientId !== clientId) {
      res.writeHead(403, { "Cache-Control": "no-store" }).end();
      return;
    }
    const decision = await pending.take(uid);
    if (decision === null) {
      // A retry can redisplay its handle while the operator is on the
      // separate Web prompt. A pending handle is not an authenticated user.
      const current = handles.get(uid);
      if (current) {
        onPending(current.handle, res);
        return;
      }
      const handle =
        handles.size < 32
          ? pending.open({
              providerRequest: uid,
              accountId,
              client: clientId,
              sources,
              ...(scope === localPrivateMediaSearchScope ||
              scope === localPrivateMediaAddScope ||
              scope === localPrivateSeriesAddScope
                ? { mediaSearch: true as const }
                : {}),
              ...(scope === localPrivateMediaAddScope
                ? { mediaAdd: true as const }
                : {}),
              ...(scope === localPrivateSeriesMonitorScope
                ? { seriesMonitor: true as const }
                : {}),
              ...(scope === localPrivateSeriesPolicyScope
                ? { seriesPolicy: true as const }
                : {}),
              ...(scope === localPrivateSeasonPolicyScope
                ? { seasonPolicy: true as const }
                : {}),
              ...(scope === localPrivateReleaseGrabScope
                ? { releaseGrab: true as const }
                : {}),
              ...(scope === localPrivateMovieMonitorScope
                ? { movieMonitor: true as const }
                : {}),
              ...(scope === localPrivateSeriesAddScope
                ? { seriesAdd: true as const }
                : {}),
              ...(scope === localPrivateSupervisionScope
                ? { supervisionRead: true as const }
                : {}),
              ...(scope === localPrivateTargetedSearchScope
                ? { targetedSearch: true as const }
                : {}),
              ...(scope === localPrivatePreferenceWriteScope
                ? { preferencesWrite: true as const }
                : {}),
              ...(scope !== localPrivateOAuthScope &&
              scope !== localPrivateSupervisionScope &&
              scope !== localPrivateMediaSearchScope &&
              scope !== localPrivateMediaAddScope &&
              scope !== localPrivateSeriesAddScope &&
              scope !== localPrivateSeriesMonitorScope &&
              scope !== localPrivateSeriesPolicyScope &&
              scope !== localPrivateSeasonPolicyScope &&
              scope !== localPrivateMovieMonitorScope &&
              scope !== localPrivateReleaseGrabScope
                ? { preferencesRead: true as const }
                : {}),
            })
          : null;
      if (!handle) {
        res.writeHead(403, { "Cache-Control": "no-store" }).end();
        return;
      }
      handles.set(uid, { handle, expiresAt: at + 120_000, clientId });
      onPending(handle, res);
      return;
    }
    handles.delete(uid);
    if (
      !row ||
      row.expiresAt <= now() ||
      decision.kind === "deny" ||
      (decision.preferencesRead === true) !==
        (scope !== localPrivateOAuthScope &&
          scope !== localPrivateSupervisionScope &&
          scope !== localPrivateMediaSearchScope &&
          scope !== localPrivateMediaAddScope &&
          scope !== localPrivateSeriesAddScope &&
          scope !== localPrivateSeriesMonitorScope &&
          scope !== localPrivateSeriesPolicyScope &&
          scope !== localPrivateSeasonPolicyScope &&
          scope !== localPrivateMovieMonitorScope &&
          scope !== localPrivateReleaseGrabScope) ||
      (decision.preferencesWrite === true) !==
        (scope === localPrivatePreferenceWriteScope) ||
      (decision.targetedSearch === true) !==
        (scope === localPrivateTargetedSearchScope) ||
      (decision.supervisionRead === true) !==
        (scope === localPrivateSupervisionScope) ||
      (decision.mediaSearch === true) !==
        (scope === localPrivateMediaSearchScope ||
          scope === localPrivateMediaAddScope ||
          scope === localPrivateSeriesAddScope) ||
      (decision.mediaAdd === true) !== (scope === localPrivateMediaAddScope) ||
      (decision.seriesAdd === true) !==
        (scope === localPrivateSeriesAddScope) ||
      (decision.seriesMonitor === true) !==
        (scope === localPrivateSeriesMonitorScope) ||
      (decision.seriesPolicy === true) !==
        (scope === localPrivateSeriesPolicyScope) ||
      (decision.seasonPolicy === true) !==
        (scope === localPrivateSeasonPolicyScope) ||
      (decision.movieMonitor === true) !==
        (scope === localPrivateMovieMonitorScope) ||
      (decision.releaseGrab === true) !==
        (scope === localPrivateReleaseGrabScope)
    ) {
      await provider.interactionFinished(
        req,
        res,
        { error: "access_denied" },
        replace,
      );
      return;
    }

    const grant = new provider.Grant({ accountId, clientId });
    grant.addResourceScope(audience, scope);
    const grantId = await grant.save();
    try {
      if (
        !(await approvals.activate({
          ...decision,
          id: grantId,
          accountId,
          clientId,
        }))
      ) {
        await grant.destroy();
        await provider.interactionFinished(
          req,
          res,
          { error: "access_denied" },
          replace,
        );
        return;
      }
      await provider.interactionFinished(
        req,
        res,
        {
          login: { accountId, remember: false },
          consent: { grantId },
        },
        replace,
      );
    } catch (error) {
      try {
        for (const source of decision.sources)
          await approvals.revokeSource(accountId, grantId, source, clientId);
      } finally {
        await grant.destroy();
      }
      throw error;
    }
  };
}
