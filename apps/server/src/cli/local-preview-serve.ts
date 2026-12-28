import { createActiveArrDownloadCollector } from "../application/active-arr-download-collector.js";
import {
  createArrWebhookHints,
  supportsArrWebhookBinding,
} from "../application/arr-webhook-hints.js";
import { createArrWebhookBus } from "../application/arr-webhook-bus.js";
import { createActiveArrWebhookReconciler } from "../application/active-arr-webhook-reconcile.js";
import {
  createLocalArrWebhookRoute,
  arrWebhookPrefix,
} from "../http/local-arr-webhook-route.js";
import { createActiveArrHealthCollector } from "../application/active-arr-health-collector.js";
import {
  activeArrBindingStore,
  createActiveArrConnections,
} from "../application/active-arr-connection.js";
import { createApprovedPrivateArrDestinationPreview } from "../application/private-arr-destination-preview.js";
import { createSchedulerHealthObserver } from "../application/scheduled-search-health.js";
import { createSchedulerReconciliation } from "../application/scheduled-search-reconciliation.js";
import { createScheduledSearchWorker } from "../application/scheduled-search-worker.js";
import { startSchedulerLoop } from "../application/scheduled-search-loop.js";
import { createPrivateArrDraftAddition } from "../application/private-arr-draft-addition.js";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:http";
import { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { createPrivateArrDraftInspection } from "../application/private-arr-draft-inspection.js";
import {
  PrivateArrApprovalFileError,
  readPrivateArrApprovalFile,
} from "../infrastructure/private-arr-approval-file.js";
import { createPrivateWebLogin } from "../application/private-web-login.js";
import { resolveWebSession } from "../application/resolve-web-session.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import { loadLocalWebPreviewBundle } from "../infrastructure/local-web-preview-bundle.js";
import { createLocalWebLoginRoutes } from "../http/local-web-login-routes.js";

type Output = Readonly<{
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

function tokenKey(token: string) {
  const digest = readWebSessionDigest(token);
  if (!digest) return null;
  try {
    return Buffer.from(
      digest.buffer,
      digest.byteOffset,
      digest.byteLength,
    ).toString("hex");
  } finally {
    digest.fill(0);
  }
}

export async function runLocalPreviewServe(
  databaseFile: string,
  env: Readonly<Record<string, string | undefined>>,
  io: Output,
  signal?: AbortSignal,
  mode: "preview" | "source-setup" | "mcp-trial" = "preview",
  privateMcpConsent?: Parameters<
    typeof createLocalWebLoginRoutes
  >[0]["privateMcpConsent"],
) {
  if (signal?.aborted) return 0;
  try {
    const bundle = await loadLocalWebPreviewBundle();
    const sourceSetup = mode !== "preview";
    const activeSources =
      sourceSetup && env.ARRPILOT_ACTIVE_LOCAL_SOURCES === "1";
    const trialModule =
      mode === "mcp-trial"
        ? await import("./local-private-mcp-trial.js")
        : undefined;
    const trial = trialModule?.privateMcpTrialConfig(env);
    if (trialModule && !trial) {
      io.stderr(
        "Specify the local MCP account, approved drafts, client and exact callback.\n",
      );
      return 2;
    }
    const approvalFile = sourceSetup
      ? env.ARRPILOT_PRIVATE_ARR_APPROVAL_FILE
      : undefined;
    const approval =
      approvalFile === undefined
        ? undefined
        : await readPrivateArrApprovalFile(approvalFile);
    if (trial && !approval) {
      io.stderr(
        "The private MCP trial requires a local source approval file.\n",
      );
      return 2;
    }
    const healthEnabled = env.ARRPILOT_HEALTH_MONITOR === "1";
    if (healthEnabled && (!activeSources || !approval)) {
      io.stderr(
        "Health monitoring requires explicitly active local sources and a pinned source approval file.\n",
      );
      return 2;
    }
    const webhooksEnabled = env.ARRPILOT_ARR_WEBHOOKS === "1";
    if (webhooksEnabled && (!activeSources || !approval || !healthEnabled)) {
      io.stderr(
        "Incoming Arr webhooks require active pinned local sources and independent health polling.\n",
      );
      return 2;
    }
    const downloadMonitorEnabled = env.ARRPILOT_DOWNLOAD_MONITOR === "1";
    const stagnation = env.ARRPILOT_DOWNLOAD_STAGNATION_MINUTES ?? "120";
    if (
      downloadMonitorEnabled &&
      (!/^[1-9][0-9]{0,3}$/u.test(stagnation) || Number(stagnation) > 1440)
    ) {
      io.stderr("Download stagnation threshold must be 1–1440 minutes.\n");
      return 2;
    }
    if (downloadMonitorEnabled && (!activeSources || !approval)) {
      io.stderr("Download monitoring requires active pinned local sources.\n");
      return 2;
    }
    const schedulerEnabled = env.ARRPILOT_SCHEDULED_SEARCH === "1";
    if (schedulerEnabled && (!activeSources || !approval)) {
      io.stderr(
        "Scheduled search requires explicitly active local sources and a pinned source approval file.\n",
      );
      return 2;
    }
    const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
      privateFile: true,
    });
    if (signal?.aborted) return 0;
    const lease = await acquireStartupDatabase(databaseFile);
    if (lease.status !== "verified") {
      io.stderr("Stop the regular server and verify the local database.\n");
      return 1;
    }
    try {
      if (signal?.aborted) return 0;
      const login = createPrivateWebLogin(lease, vault.open);
      let scheduler: ReturnType<typeof startSchedulerLoop> | undefined;
      let healthMonitor: ReturnType<typeof startSchedulerLoop> | undefined;
      let downloadMonitor: ReturnType<typeof startSchedulerLoop> | undefined;
      let webhookHints: ReturnType<typeof createArrWebhookHints> | undefined;
      let webhookRoute:
        ReturnType<typeof createLocalArrWebhookRoute> | undefined;
      const webhookBus = createArrWebhookBus();
      // A browser session from an earlier preview or another service does
      // not open this instance. This set contains digests, not session tokens.
      const issued = new Set<string>();
      let routes: ReturnType<typeof createLocalWebLoginRoutes> | undefined;
      const server = createServer((request, response) => {
        if (webhookRoute && request.url?.startsWith(arrWebhookPrefix))
          void webhookRoute(request, response);
        else if (routes) void routes(request, response);
        else response.writeHead(503).end();
      });
      const stop = () => {
        if (server.listening) server.close();
        server.closeAllConnections();
      };
      try {
        const listening = once(server, "listening");
        server.listen(0, "127.0.0.1");
        await listening;
        const closed = once(server, "close");
        signal?.addEventListener("abort", stop, { once: true });
        let runtime:
          | Awaited<
              ReturnType<
                NonNullable<typeof trialModule>["startLocalPrivateMcpTrial"]
              >
            >
          | undefined;
        try {
          if (signal?.aborted) return 0;
          const address = server.address();
          if (!address || typeof address === "string")
            throw new Error("Preview address unavailable");
          const webOrigin =
            "http://" +
            (trial || (sourceSetup && privateMcpConsent)
              ? "localhost:"
              : "127.0.0.1:") +
            address.port;
          if (trialModule && trial && approval)
            runtime = await trialModule.startLocalPrivateMcpTrial(
              trial,
              {
                approval,
                store: activeSources
                  ? activeArrBindingStore({ store: lease, approval })
                  : lease,
                openEnvelope: vault.open,
              },
              webOrigin,
              activeSources,
            );
          if (signal?.aborted) return 0;
          const consent = runtime?.pending ?? privateMcpConsent;
          if (healthEnabled && approval) {
            const collectorOptions = {
              store: lease,
              approval,
              openEnvelope: vault.open,
            };
            const collector = createActiveArrHealthCollector(collectorOptions);
            healthMonitor = startSchedulerLoop(collector, 60000);
            if (webhooksEnabled) {
              webhookHints = createArrWebhookHints({
                find: (source) => approval.find(source)?.webhook ?? null,
                readBinding: lease.readHealthCollectorBinding,
                reconcile: createActiveArrWebhookReconciler({
                  ...collectorOptions,
                  healthCollector: collector,
                }),
                publish: webhookBus.publish,
              });
              webhookRoute = createLocalArrWebhookRoute(
                address.port,
                webhookHints,
              );
            }
          }
          if (downloadMonitorEnabled && approval)
            downloadMonitor = startSchedulerLoop(
              createActiveArrDownloadCollector({
                store: lease,
                approval,
                openEnvelope: vault.open,
                stagnationMinutes: Number(stagnation),
              }),
              60000,
            );
          if (schedulerEnabled && approval) {
            const options = {
              store: lease,
              approval,
              openEnvelope: vault.open,
            };
            const worker = createScheduledSearchWorker({
              ...options,
              observeHealth: createSchedulerHealthObserver(options),
            });
            const reconcile = createSchedulerReconciliation(options);
            scheduler = startSchedulerLoop(async (signal) => {
              await reconcile(signal);
              if (!signal.aborted) await worker(signal);
            });
          }
          routes = createLocalWebLoginRoutes({
            port: address.port,
            ...(sourceSetup && consent ? { privateMcpConsent: consent } : {}),
            login: {
              beginBrowser: login.beginBrowser,
              cancelBrowser: login.cancelBrowser,
              async completeBrowser(peerIp, token, code) {
                const session = await login.completeBrowser(
                  peerIp,
                  token,
                  code,
                );
                const key = session === null ? null : tokenKey(session.token);
                if (key === null) return null;
                if (issued.size >= 32) {
                  const first = issued.values().next().value;
                  if (first !== undefined) issued.delete(first);
                }
                issued.add(key);
                return session;
              },
            },
            isSessionIssued: (token) => {
              const key = tokenKey(token);
              return key !== null && issued.has(key);
            },
            resolveSession: async (token) => {
              const key = tokenKey(token);
              return key !== null && issued.has(key)
                ? resolveWebSession(token, lease.readWebSession)
                : null;
            },
            page: sourceSetup
              ? {
                  ...bundle,
                  html: bundle.html.replace(
                    "data-packaged-preview>",
                    "data-packaged-preview data-private-source-setup" +
                      (consent ? " data-private-mcp-catalogue" : "") +
                      ">",
                  ),
                }
              : bundle,
            ...(sourceSetup
              ? {
                  privateSourceSetup: true,
                  ...(approval === undefined
                    ? {}
                    : {
                        privateDraftAddition: createPrivateArrDraftAddition({
                          approval,
                          store: lease,
                          openEnvelope: vault.open,
                        }),
                        previewPrivateDestination:
                          createApprovedPrivateArrDestinationPreview({
                            approval,
                            store: lease,
                            openEnvelope: vault.open,
                          }),
                        ...(activeSources
                          ? {
                              activeConnections: createActiveArrConnections({
                                approval,
                                store: lease,
                                openEnvelope: vault.open,
                                schedulerAvailable: () =>
                                  scheduler?.available() === true,
                                ...(webhookHints
                                  ? {
                                      readWebhookSummary: async (
                                        actor: string,
                                        source: string,
                                      ) => {
                                        const pin = approval.find(source);
                                        if (!pin?.webhook) return null;
                                        const first =
                                          await lease.readHealthCollectorBinding(
                                            source,
                                          );
                                        if (
                                          first?.activationId !==
                                            pin.webhook.activationId ||
                                          !supportsArrWebhookBinding(first)
                                        )
                                          return null;
                                        const digest = Buffer.from(
                                          pin.keySha256,
                                          "hex",
                                        );
                                        try {
                                          const bound =
                                            await lease.readActiveArrBinding(
                                              actor,
                                              source,
                                              pin.baseUrl,
                                              pin.address,
                                              digest,
                                              vault.open,
                                            );
                                          if (!bound) return null;
                                          const current =
                                            await lease.readHealthCollectorBinding(
                                              source,
                                            );
                                          if (
                                            current?.activationId !==
                                              first.activationId ||
                                            current.version !== first.version ||
                                            current.kind !== first.kind
                                          )
                                            return null;
                                          const latest = webhookBus.read(
                                            source,
                                            first.activationId,
                                          );
                                          const still =
                                            await lease.readActiveArrBinding(
                                              actor,
                                              source,
                                              pin.baseUrl,
                                              pin.address,
                                              digest,
                                              vault.open,
                                            );
                                          if (
                                            still?.revision !== bound.revision
                                          )
                                            return null;
                                          if (!latest)
                                            return {
                                              state: "waiting" as const,
                                            };
                                          const {
                                            category,
                                            observedAt,
                                            api,
                                            queue,
                                            history,
                                            targetFile,
                                            causal,
                                          } = latest;
                                          return {
                                            state: "observed" as const,
                                            category,
                                            observedAt,
                                            api,
                                            queue,
                                            history,
                                            targetFile,
                                            causal,
                                          };
                                        } finally {
                                          digest.fill(0);
                                        }
                                      },
                                    }
                                  : {}),
                              }),
                            }
                          : {}),
                        inspectPrivateDraft: createPrivateArrDraftInspection(
                          {
                            approval,
                            store: lease,
                            openEnvelope: vault.open,
                          },
                          "private-web",
                        ),
                      }),
                  drafts: {
                    async list(actor) {
                      const result = await lease.listArrDrafts(actor);
                      if (result === null) return null;
                      return {
                        truncated: result.truncated,
                        items: result.items.map(
                          ({ id, kind, name, state, baseUrl, hasApiKey }) => ({
                            id,
                            kind,
                            name,
                            state,
                            baseUrl,
                            hasApiKey,
                          }),
                        ),
                      };
                    },
                    create: (actor, input) =>
                      lease.createArrDraft(actor, input, vault),
                    rename: lease.renameArrDraft,
                    changeAddress: lease.changeArrDraftAddress,
                    addKey: (actor, input) =>
                      lease.addArrDraftKey(actor, input, vault),
                  },
                }
              : {}),
          });
          io.stdout(webOrigin + "\n");
          if (runtime) {
            io.stdout("OAuth issuer: " + runtime.issuer + "\n");
            io.stdout("Read-only MCP: " + runtime.resource.href + "\n");
          }
          await closed;
          return 0;
        } finally {
          signal?.removeEventListener("abort", stop);
          stop();
          await Promise.all([
            closed,
            runtime?.close(),
            scheduler?.close(),
            healthMonitor?.close(),
            downloadMonitor?.close(),
            webhookHints?.close(),
          ]);
          webhookBus.clear();
        }
      } finally {
        issued.clear();
        stop();
        await login.close();
      }
    } finally {
      await lease.release();
    }
  } catch (error) {
    if (error instanceof PrivateArrApprovalFileError) {
      const message = {
        "invalid-path":
          "Private source approval path is invalid. Configure a local absolute path.",
        missing:
          "Private source approval file is missing. Verify the read-only mount.",
        unreadable:
          "Private source approval file is unreadable or not private. Verify its type, ownership and permissions.",
        invalid:
          "Private source approval file is invalid. Verify its format and complete the required fields.",
      }[error.reason];
      io.stderr(message + "\n");
      return 1;
    }
    io.stderr(
      "Unable to run the private preview. Verify the packaged interface, local database and encryption key.\n",
    );
    return 1;
  }
}
