const digestPattern = /^[a-f0-9]{64}$/u;
const generationPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

/** Use only the connection to the separately created, disposable fixture
 * database. Never give this adapter an installation database. */
export function openIsolatedArrPublicationStore(database, scopeKey) {
  if (typeof scopeKey !== "string" || !digestPattern.test(scopeKey))
    throw new Error("Invalid isolated publication scope");
  database.exec(`
    CREATE TABLE IF NOT EXISTS isolated_arr_publication (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      scope TEXT NOT NULL CHECK (length(scope) = 64),
      generation TEXT NOT NULL CHECK (generation = 'initial' OR length(generation) = 36),
      draft_binding TEXT CHECK (draft_binding IS NULL OR length(draft_binding) = 64),
      viewer_allowed INTEGER NOT NULL CHECK (viewer_allowed IN (0, 1)),
      CHECK (draft_binding IS NOT NULL OR viewer_allowed = 0)
    ) STRICT
  `);
  database
    .prepare(
      `
    INSERT INTO isolated_arr_publication
      (singleton, scope, generation, draft_binding, viewer_allowed)
    VALUES (1, ?, 'initial', NULL, 0)
    ON CONFLICT(singleton) DO NOTHING
  `,
    )
    .run(scopeKey);
  const select = database.prepare(`
    SELECT generation, draft_binding AS binding, viewer_allowed AS viewer
    FROM isolated_arr_publication WHERE singleton = 1 AND scope = ?
  `);
  const update = database.prepare(`
    UPDATE isolated_arr_publication
       SET generation = ?, draft_binding = ?, viewer_allowed = ?
     WHERE singleton = 1 AND scope = ? AND generation = ?
  `);
  function read() {
    const row = select.get(scopeKey);
    if (
      !row ||
      (row.generation !== "initial" &&
        !generationPattern.test(row.generation)) ||
      (row.binding !== null && !digestPattern.test(row.binding)) ||
      (row.viewer !== 0 && row.viewer !== 1) ||
      (row.binding === null && row.viewer !== 0)
    )
      throw new Error("Isolated publication unavailable");
    return {
      generation: row.generation,
      entry:
        row.binding === null
          ? null
          : {
              binding: row.binding,
              viewerAllowed: row.viewer === 1,
            },
    };
  }
  read();
  return {
    read,
    replace(expected, next) {
      if (
        !generationPattern.test(next.generation) ||
        next.generation === expected ||
        (next.entry !== null &&
          (!digestPattern.test(next.entry.binding) ||
            typeof next.entry.viewerAllowed !== "boolean"))
      )
        return false;
      const result = update.run(
        next.generation,
        next.entry?.binding ?? null,
        next.entry?.viewerAllowed === true ? 1 : 0,
        scopeKey,
        expected,
      );
      return result.changes === 1;
    },
  };
}
