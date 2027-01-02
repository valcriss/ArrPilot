import assert from "node:assert/strict";
import { createSecretKey, randomBytes, randomUUID } from "node:crypto";

/** Exercise the actual pinned Sonarr transport through an opaque production
 * grant credential on the shared startup lease, without a Web-session
 * substitute at the execution seam. Caller supplies only its hermetic source.
 * Full browser OAuth/PKCE and the MCP tool registry are independently proven
 * by production-oauth-native-policy.test.mjs. */
export async function assertNativeSonarrPolicyOAuth({
  lease,
  execution,
  actor,
  sessionDigest,
  source,
  revision,
  seriesId,
  tvdbId,
  operation,
  change,
  undoChange,
  writes,
}) {
  const scope =
    operation === "series-policy" ? "series:policy" : "season:policy";
  const client = "https://chatgpt.com/oauth/client.json",
    id = randomUUID();
  const key = createSecretKey(randomBytes(32));
  const grants = await lease.openProductionOAuthReadGrants({
    issuer: "https://arrpilot.example.com",
    grantKey: key,
    enablePolicyWrite: true,
  });
  const signal = globalThis.AbortSignal.timeout(180000);
  try {
    const consentRevision = await grants.policyConsentRevision(
      actor,
      source,
      operation,
      sessionDigest,
    );
    assert.match(consentRevision, /^[a-f0-9]{64}$/u);
    assert.equal(
      await grants.activate({
        clientId: client,
        grantId: id,
        accountId: actor,
        sessionDigest,
        scope: "library:read " + scope,
        sources: [source],
        revisions: { [source]: revision },
        policyRevisions: { [source]: { [operation]: consentRevision } },
      }),
      true,
    );
    const mint = (op) =>
      grants.nativePolicyAuthority(
        client,
        id,
        actor,
        source,
        op,
        Math.floor(Date.now() / 1000) + 600,
        signal,
      );
    const other =
      operation === "series-policy" ? "season-policy" : "series-policy";
    assert.equal(await mint(other), null);
    const authority = await mint(operation);
    assert.ok(authority);
    const cap = {
      actor,
      scope: "library:read " + scope,
      channel: "mcp",
      productionAuthority: authority,
      permission: {
        signal,
        stillSignedIn: async () => !!(await grants.read(client, id)),
      },
    };
    const before = writes.length;
    const review = await execution.prepare(cap, {
      source,
      seriesId,
      tvdbId,
      change,
    });
    assert.equal(review.state, operation + "-review");
    assert.equal(writes.length, before);
    const receipt = await execution.execute(cap, {
      source,
      proof: review.proof,
    });
    assert.equal(receipt.result.receipt.state, "change-observed");
    assert.equal(receipt.result.receipt.channel, "mcp");
    assert.equal(writes.length, before + 1);
    assert.deepEqual(
      await execution.execute(cap, { source, proof: review.proof }),
      { state: "not-submitted" },
    );
    const q = { source, operationId: review.proof };
    const observed = await execution.readReceipt(cap, q);
    assert.equal(observed.receipt.operationId, review.proof);
    const inverse = await execution.prepareUndo(cap, q);
    assert.equal(inverse.state, operation + "-undo-review");
    assert.deepEqual(inverse.change, undoChange);
    const undone = await execution.executeUndo(cap, {
      source,
      proof: inverse.proof,
    });
    assert.equal(undone.result.receipt.state, "change-observed");
    assert.equal(writes.length, before + 2);
    assert.equal(await grants.revokeGrant(client, id, actor), true);
    assert.equal(await mint(operation), null);
    assert.deepEqual(await execution.readReceipt(cap, q), {
      state: "not-submitted",
    });
    assert.equal(writes.length, before + 2);
  } finally {
    await grants.close();
  }
}
