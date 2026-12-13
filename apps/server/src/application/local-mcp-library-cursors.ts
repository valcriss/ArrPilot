import { randomBytes } from "node:crypto";
import { demoLibraryCursorPattern } from "@arrpilot/core";

export const fixtureLibraryPageHandle = /^[a-f0-9]{32}$/u;
type Binding = Readonly<{
  account: string;
  client: string;
  consent: string;
  filters: string;
}>;

function sameBinding(a: Binding, b: Binding) {
  return (
    a.account === b.account &&
    a.client === b.client &&
    a.consent === b.consent &&
    a.filters === b.filters
  );
}

/** Bounded, ephemeral pagination for the isolated OAuth catalogue. A handle
 * is only a position; callers must perform a fresh authorized read. */
export function createLocalMcpLibraryCursors(now = Date.now) {
  const handles = new Map<
    string,
    { binding: Binding; cursor: string; expires: number }
  >();

  function issue(binding: Binding, cursor: string): string | null {
    if (!demoLibraryCursorPattern.test(cursor)) return null;
    const time = now();
    if (!Number.isSafeInteger(time) || !Number.isSafeInteger(time + 120_000))
      return null;
    let owned = 0;
    for (const [id, record] of handles) {
      if (record.expires <= time || time < record.expires - 120_000) {
        handles.delete(id);
        continue;
      }
      if (record.binding.account === binding.account) owned++;
      if (record.cursor === cursor && sameBinding(binding, record.binding))
        return id;
    }
    if (owned >= 16 || handles.size >= 128) return null;
    const id = randomBytes(16).toString("hex");
    handles.set(id, {
      binding: { ...binding },
      cursor,
      expires: time + 120_000,
    });
    return id;
  }

  function read(binding: Binding, id: string): string | null {
    if (!fixtureLibraryPageHandle.test(id)) return null;
    const record = handles.get(id);
    if (!record || !sameBinding(binding, record.binding)) return null;
    const time = now();
    if (!(
      Number.isSafeInteger(time) &&
      time < record.expires &&
      time >= record.expires - 120_000
    )) {
      handles.delete(id);
      return null;
    }
    return record.cursor;
  }

  return { issue, read };
}
