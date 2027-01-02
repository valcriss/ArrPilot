import { productionAdmittedScopes } from "../application/production-oauth-read-scope-policy.js";
import { readProductionOrigin } from "../network/production-origin.js";
import {
  getOAuthProtectedResourceMetadataUrl,
  buildOAuthProtectedResourceMetadata,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  type OAuthMetadata,
  type OAuthTokenVerifier,
  type AuthInfo,
} from "@modelcontextprotocol/server";

const scope = "library:read";

function loopbackOrigin(value: string) {
  const url = new URL(value);
  if (
    url.hostname !== "127.0.0.1" ||
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    !url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    value !== url.origin
  )
    throw new Error("Expected an exact loopback fixture origin");
  return url.origin;
}

/** Resource-side proof for an opt-in fixture. No verifier, authorization
 * server, public listener or caller identity is created here. */
export function createLocalMcpOAuthResource({
  resourceOrigin,
  issuer,
  verifier,
  resourceName = "ArrPilot local OAuth fixture",
  originMode = "loopback-fixture",
  enablePreferences = false,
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
  enableTargetedSearch = false,
  enableSupervision = false,
  enableMediaSearch = false,
  enableMediaAdd = false,
  enableReleaseGrab = false,
  productionReadScopes = false,
  read,
}: {
  resourceOrigin: string;
  issuer: string;
  verifier: OAuthTokenVerifier;
  resourceName?: string;
  originMode?: "loopback-fixture" | "trusted-https-edge";
  enablePreferences?: boolean;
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
  enableTargetedSearch?: boolean;
  enableSupervision?: boolean;
  enableMediaSearch?: boolean;
  enableMediaAdd?: boolean;
  enableReleaseGrab?: boolean;
  productionReadScopes?: boolean;
  read: (request: Request, auth: AuthInfo) => Promise<Response>;
}) {
  let expectedOrigin: string;
  let authorizationOrigin: string;
  if (originMode === "loopback-fixture") {
    expectedOrigin = loopbackOrigin(resourceOrigin);
    authorizationOrigin = loopbackOrigin(issuer);
  } else {
    const origin = readProductionOrigin(resourceOrigin);
    // Initial production contract is one exact HTTPS authority for MCP and
    // its OAuth issuer. Separate issuer routing is not silently permitted.
    if (
      originMode !== "trusted-https-edge" ||
      !origin ||
      issuer !== origin.origin
    )
      throw new Error("Expected the exact production OAuth authority");
    expectedOrigin = authorizationOrigin = origin.origin;
  }
  if (
    (enableMonitoringWrite ||
      enableAdditionWrite ||
      enableTargetedSearchWrite ||
      enableReleaseGrabWrite ||
      enableMonitoringBulk ||
      enableAdditionBulk ||
      enablePolicyWrite ||
      enableModeWrite ||
      enableTargetedSearchBulk ||
      enableReleaseGrabBulk ||
      enableGlobalSupervision ||
      enableMcpStatistics ||
      enableGoalWrite ||
      enableUpgradeDraft) &&
    !productionReadScopes
  )
    throw new Error("Native monitoring scope requires production admission");
  if (productionReadScopes && originMode !== "trusted-https-edge")
    throw new Error("Production scopes require an admitted HTTPS edge");
  const resource = new URL("/mcp", expectedOrigin);
  const resourceMetadata = new URL(
    getOAuthProtectedResourceMetadataUrl(resource),
  );
  const document = buildOAuthProtectedResourceMetadata({
    oauthMetadata: {
      issuer: authorizationOrigin,
      authorization_endpoint:
        authorizationOrigin +
        (originMode === "trusted-https-edge" ? "/auth" : "/authorize"),
      token_endpoint: authorizationOrigin + "/token",
      response_types_supported: ["code"],
    } satisfies OAuthMetadata,
    resourceServerUrl: resource,
    scopesSupported: productionReadScopes
      ? [
          ...productionAdmittedScopes(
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
          ),
        ]
      : [
          scope,
          ...(enablePreferences
            ? [
                "preferences:read",
                ...(enablePreferenceWrite ? ["preferences:write"] : []),
                ...(enableTargetedSearch
                  ? ["releases:search", "downloads:write"]
                  : []),
              ]
            : []),
          ...(enableSupervision ? ["supervision:read"] : []),
          ...(enableReleaseGrab ? ["release:grab"] : []),
          ...(enableMediaSearch ? ["media:search"] : []),
          ...(enableMediaSearch && enableMediaAdd ? ["media:add"] : []),
        ],
    resourceName,
  });
  const requireRead = requireBearerAuth({
    verifier: {
      async verifyAccessToken(token) {
        const auth = await verifier.verifyAccessToken(token);
        if (
          auth.token !== token ||
          auth.resource?.href !== resource.href ||
          !Number.isSafeInteger(auth.expiresAt)
        )
          throw new OAuthError(
            OAuthErrorCode.InvalidToken,
            "Invalid access token",
          );
        return auth;
      },
    },
    requiredScopes: [scope],
    expectedResource: resource,
    resourceMetadataUrl: resourceMetadata.href,
  });
  return async (
    request: Request,
    onAuthorized?: (auth: AuthInfo) => void,
  ): Promise<Response> => {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    if (url.origin !== expectedOrigin || (origin && origin !== expectedOrigin))
      return new Response(null, { status: 403 });
    if (url.search) return new Response(null, { status: 404 });
    if (url.pathname === resourceMetadata.pathname) {
      if (request.method === "GET") return Response.json(document);
      return new Response(null, { status: 405, headers: { Allow: "GET" } });
    }
    if (url.pathname !== resource.pathname)
      return new Response(null, { status: 404 });
    // Fetch coalesces duplicate Authorization fields into a comma list.
    const authorized = await requireRead(
      request.headers.get("authorization")?.includes(",")
        ? new Request(resource.href)
        : request,
    );
    if (!(authorized instanceof Response)) onAuthorized?.(authorized);
    const result =
      authorized instanceof Response
        ? authorized
        : await read(request, authorized);
    const responseHeaders = new Headers(result.headers);
    responseHeaders.set("cache-control", "no-store");
    return new Response(result.body, {
      status: result.status,
      headers: responseHeaders,
    });
  };
}
