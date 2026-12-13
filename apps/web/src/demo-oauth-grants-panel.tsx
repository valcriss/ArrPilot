import { demoSourceIdPattern } from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy } from "./i18n";

const path = "/api/v1/demo/mcp/oauth-grants";
const options = {
  credentials: "same-origin",
  cache: "no-store",
  redirect: "error",
  mode: "same-origin",
} as const;

type Grant = { id: string; client: string; sources: string[] };
type Listing = { csrf: string; grants: Grant[] };

function fields(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}
async function load(signal: AbortSignal): Promise<Listing> {
  const response = await fetch(path, { ...options, signal });
  if (!response.ok) throw new Error("Authorization list unavailable");
  const { csrf, grants } = fields(await response.json());
  if (
    typeof csrf !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(csrf) ||
    !Array.isArray(grants) ||
    grants.length > 64
  )
    throw new Error("Invalid authorization list");
  const seen = new Set<string>();
  return {
    csrf,
    grants: grants.map((item: unknown) => {
      const { id, client, scope, sources } = fields(item);
      if (
        typeof id !== "string" ||
        !/^[a-f0-9]{32}$/u.test(id) ||
        seen.has(id) ||
        typeof client !== "string" ||
        !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(client) ||
        scope !== "library:read" ||
        !Array.isArray(sources) ||
        sources.length > 32 ||
        !sources.every(
          (source: unknown): source is string =>
            typeof source === "string" && demoSourceIdPattern.test(source),
        )
      )
        throw new Error("Invalid authorization");
      seen.add(id);
      return { id, client, sources };
    }),
  };
}

export function DemoOAuthGrantsPanel({ t }: { t: Copy }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [stage, setStage] = useState<"loading" | "ready" | "revoked" | "error">(
    "loading",
  );
  const [confirm, setConfirm] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  function refresh(removed?: { id: string; csrf: string }) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setListing(null);
    setConfirm(null);
    setStage("loading");
    void (async () => {
      try {
        if (removed) {
          const response = await fetch(path, {
            ...options,
            signal: controller.signal,
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-arrpilot-csrf": removed.csrf,
            },
            body: JSON.stringify({ id: removed.id }),
          });
          if (response.status !== 204)
            throw new Error("Revocation not confirmed");
        }
        const data = await load(controller.signal);
        if (!controller.signal.aborted) {
          setListing(data);
          setStage(removed ? "revoked" : "ready");
        }
      } catch {
        if (!controller.signal.aborted) setStage("error");
      } finally {
        if (active.current === controller) active.current = null;
      }
    })();
  }
  useEffect(() => {
    refresh();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, []);
  return (
    <section
      className="arr-panel demo-oauth-grants"
      aria-labelledby="demo-oauth-grants-title"
    >
      <div className="arr-panel-head">
        <div>
          <h2 ref={title} tabIndex={-1} id="demo-oauth-grants-title">
            {t("demoOAuthGrants")}
          </h2>
          <p>{t("demoOAuthGrantsNote")}</p>
        </div>
        <button
          className="link"
          type="button"
          disabled={stage === "loading"}
          onClick={() => refresh()}
        >
          {t("demoOAuthRefresh")}
        </button>
      </div>
      {stage === "loading" && (
        <p className="notice" role="status">
          {t("demoOAuthLoading")}
        </p>
      )}
      {stage === "error" && (
        <p className="notice" role="alert">
          {t("demoOAuthUnavailable")}
        </p>
      )}
      {stage === "revoked" && (
        <p className="notice" role="status">
          {t("demoOAuthRevoked")}
        </p>
      )}
      {listing?.grants.length === 0 && (
        <p className="notice">{t("demoOAuthEmpty")}</p>
      )}
      {listing?.grants.map((grant) => (
        <div
          className="line"
          key={grant.id}
          role="group"
          aria-label={grant.client}
        >
          <div>
            <strong>{grant.client}</strong>
            <p>{t("demoOAuthRead")}</p>
            <p>
              {grant.sources.length
                ? grant.sources.join(", ")
                : t("demoOAuthNoSources")}
            </p>
          </div>
          {confirm === grant.id ? (
            <div>
              <p>{t("demoOAuthPrompt")}</p>
              <button
                type="button"
                onClick={() => {
                  title.current?.focus();
                  refresh({ id: grant.id, csrf: listing.csrf });
                }}
              >
                {t("demoOAuthConfirm")}
              </button>{" "}
              <button type="button" onClick={() => setConfirm(null)}>
                {t("demoOAuthCancel")}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirm(grant.id)}>
              {t("demoOAuthRevoke")}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
