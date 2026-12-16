import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";

type RecordFields = {
  uid?: string;
  grantId?: string;
  consumed?: number;
};

type Entry = {
  model: string;
  payload: RecordFields;
  deadline: number;
};

const removableFromGrant = new Set(["AccessToken", "AuthorizationCode"]);
const maxEntries = 256;
const maxLifetimeSeconds = 600;

function digest(value: string) {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}

/** Provider state for one local process only. Full capacity rejects new
 * records instead of dropping a live code, consumption marker or grant. */
export function createLocalPrivateOAuthState(clock = Date.now) {
  const entries = new Map<string, Entry>();
  let highWater = 0;
  let closed = false;
  function now() {
    const current = clock();
    if (
      !Number.isSafeInteger(current) ||
      current < 0 ||
      !Number.isSafeInteger(current + maxLifetimeSeconds * 1000)
    )
      throw new RangeError("Invalid local authority clock");
    highWater = Math.max(highWater, current);
    return highWater;
  }
  function sweep(time: number) {
    for (const [key, row] of entries)
      if (row.deadline <= time) entries.delete(key);
  }

  return {
    adapter(model: string) {
      function key(id: string) {
        return model + ":" + digest(id);
      }
      function findEntry(id: string) {
        sweep(now());
        return entries.get(key(id));
      }
      return {
        async upsert(id: string, payload: RecordFields, expiresIn: number) {
          const time = now();
          sweep(time);
          const k = key(id);
          if (
            closed ||
            !Number.isSafeInteger(expiresIn) ||
            expiresIn < 1 ||
            expiresIn > maxLifetimeSeconds ||
            (!entries.has(k) && entries.size >= maxEntries)
          )
            throw new Error("Cannot save local OAuth state");
          const old = entries.get(k);
          const snapshot = structuredClone(payload);
          if (old?.payload.consumed !== undefined)
            snapshot.consumed = old.payload.consumed;
          entries.set(k, {
            model,
            payload: snapshot,
            deadline: time + expiresIn * 1000,
          });
        },
        async find(id: string) {
          const row = findEntry(id);
          return row ? structuredClone(row.payload) : undefined;
        },
        async findByUid(uid: string) {
          sweep(now());
          for (const row of entries.values())
            if (row.model === model && row.payload.uid === uid)
              return structuredClone(row.payload);
          return undefined;
        },
        async consume(id: string) {
          const row = findEntry(id);
          if (!row || row.payload.consumed !== undefined)
            throw new Error("Local OAuth record cannot be consumed");
          row.payload.consumed = Math.floor(now() / 1000);
        },
        async destroy(id: string) {
          entries.delete(key(id));
        },
        async revokeByGrantId(grantId: string) {
          for (const [k, row] of entries)
            if (
              removableFromGrant.has(row.model) &&
              row.payload.grantId === grantId
            )
              entries.delete(k);
        },
      };
    },
    close() {
      closed = true;
      entries.clear();
    },
  };
}

/** Fresh signing and cookie keys for each start. Nothing reusable is written
 * to disk or shared with a test authority or another local process. */
export function generateLocalPrivateOAuthKeys() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    cookies: { keys: [randomBytes(32).toString("base64url")] },
    jwks: {
      keys: [
        { ...privateKey.export({ format: "jwk" }), use: "sig", alg: "RS256" },
      ],
    },
  };
}
