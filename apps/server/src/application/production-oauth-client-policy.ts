/** Stable ChatGPT identifiers documented by OpenAI for RFC 9207-capable
 * authorization servers. This is a pure metadata projection after a
 * separately admitted HTTPS fetch; it is not proof of client identity.
 * https://developers.openai.com/plugins/build/auth
 * https://chatgpt.com/oauth/client.json
 */
export const chatgptMetadataDocument = "https://chatgpt.com/oauth/client.json";
export const chatgptRedirect =
  "https://chatgpt.com/connector_platform_oauth_redirect";
export const claudeManualRedirect = "https://claude.ai/api/mcp/auth_callback";

function exact(value: unknown, expected: readonly string[]) {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    new Set(value).size === value.length &&
    expected.every((item) => value.includes(item))
  );
}
function includesBoth(values: unknown, a: string, b: string) {
  return (
    Array.isArray(values) &&
    values.length <= 8 &&
    values.every((value) => typeof value === "string") &&
    new Set(values).size === values.length &&
    values.includes(a) &&
    values.includes(b)
  );
}

/** The live ChatGPT document advertises two token authentication methods
 * and an extra grant. ArrPilot's public-client flow uses only its admitted
 * authorization-code + refresh intersection. Never pass optional URLs,
 * keys, signing algorithms, alternate callbacks or unsupported grants to
 * the OIDC provider. The caller must enforce exact URI and TLS policy. */
export function projectChatgptPublicClientMetadata(
  documentUrl: unknown,
  input: unknown,
) {
  if (
    documentUrl !== chatgptMetadataDocument ||
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  )
    return null;
  const value = input as Record<string, unknown>;
  const methods = value.token_endpoint_auth_methods_supported;
  const allowsNone =
    methods === undefined
      ? value.token_endpoint_auth_method === "none"
      : Array.isArray(methods) &&
        methods.length <= 8 &&
        methods.every((method) => typeof method === "string") &&
        new Set(methods).size === methods.length &&
        methods.includes("none") &&
        (value.token_endpoint_auth_method === undefined ||
          (typeof value.token_endpoint_auth_method === "string" &&
            methods.includes(value.token_endpoint_auth_method)));
  if (
    value.client_id !== chatgptMetadataDocument ||
    !exact(value.redirect_uris, [chatgptRedirect]) ||
    !exact(value.response_types, ["code"]) ||
    !includesBoth(value.grant_types, "authorization_code", "refresh_token") ||
    !allowsNone ||
    value.client_secret !== undefined ||
    value.client_secret_expires_at !== undefined ||
    value.sector_identifier_uri !== undefined ||
    value.request_uris !== undefined ||
    (value.application_type !== undefined && value.application_type !== "web")
  )
    return null;
  return Object.freeze({
    client_id: chatgptMetadataDocument,
    client_name: "ChatGPT",
    redirect_uris: [chatgptRedirect],
    response_types: ["code"],
    grant_types: ["authorization_code", "refresh_token"],
    token_endpoint_auth_method: "none",
    application_type: "web",
  });
}
