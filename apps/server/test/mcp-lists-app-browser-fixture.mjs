import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";
export async function makeListsAppBrowserFixture() {
  const source = "arr-00000000-0000-0000-0000-000000000001",
    token = randomBytes(32).toString("base64url"),
    query = { source, operation: { action: "list", page: 1 } },
    listId = "10000000-0000-4000-8000-000000000001",
    sharedId = "10000000-0000-4000-8000-000000000002";
  let granted = true,
    scopes = ["library:read", "preferences:read"];
  const reads = [];
  const summary = {
    id: listId,
    name: "Example personal list",
    kind: "favorites",
    version: 2,
    createdAtMs: 1,
    updatedAtMs: 2,
    owned: true,
    canEdit: false,
    itemCount: 21,
    shared: true,
  };
  const shared = {
    ...summary,
    id: sharedId,
    name: "Example shared list",
    owned: false,
    itemCount: 0,
  };
  const items = Array.from({ length: 21 }, (_, i) => ({
    kind: i % 2 ? "series" : "film",
    canonicalId: i + 1,
    title:
      i === 0 ? "<img src=x onerror=alert(1)>" : "Fixture title " + (i + 1),
    position: i + 1,
    addedAtMs: 1,
  }));
  const listener = await startLocalMcpPrivateCatalogueListener(
    (resourceOrigin) => {
      const resource = new URL("/mcp", resourceOrigin);
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
        verifier: {
          async verifyAccessToken(candidate) {
            if (candidate !== token)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid fixture token",
              );
            return {
              token,
              clientId: "fixture-app-host",
              resource,
              scopes,
              expiresAt: Math.floor(Date.now() / 1000) + 120,
            };
          },
        },
        readPage: async () => null,
        libraryLists: {
          read: async (auth, input) => {
            if (
              !granted ||
              auth.token !== token ||
              !auth.scopes.includes("preferences:read") ||
              input.source !== source
            )
              return null;
            reads.push(input);
            const q = input.operation;
            if (q.action === "list")
              return {
                state: "listed",
                page: q.page,
                total: 2,
                nextPage: null,
                lists: q.page === 1 ? [summary, shared] : [],
                canCreate: false,
              };
            if (q.listId !== listId && q.listId !== sharedId) return null;
            const list = q.listId === listId ? summary : shared;
            const pageItems = list.owned
              ? items.slice((q.page - 1) * 20, q.page * 20)
              : [];
            return {
              state: "visible",
              page: q.page,
              total: list.itemCount,
              nextPage: list.itemCount > q.page * 20 ? q.page + 1 : null,
              list,
              items: pageItems,
              recipients: list.owned ? ["private-fixture-recipient"] : [],
            };
          },
          presence: async () => {
            throw Error("The view never calls this tool");
          },
        },
      });
    },
  );
  const client = new Client({ name: "fixture-app-host", version: "1.0.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", listener.origin), {
        authProvider: { token: async () => token },
      }),
    );
  } catch (e) {
    await client.close();
    await listener.close();
    throw e;
  }
  return {
    client,
    query,
    listId,
    sharedId,
    reads: () => reads.map((item) => ({ ...item })),
    revoke: () => {
      granted = false;
    },
    dropScope: () => {
      scopes = ["library:read"];
    },
    close: async () => {
      await client.close();
      await listener.close();
    },
  };
}
