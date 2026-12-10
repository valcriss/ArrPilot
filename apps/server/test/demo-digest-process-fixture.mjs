import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { createDemoDigestPreferences } from "../dist/application/demo-digest-preferences.js";
import { createSqliteDemoDigestOccurrenceStore } from "../dist/infrastructure/demo-digest-occurrence-sqlite.js";

const [file, phase] = process.argv.slice(2);
if (!file || !["initial", "resume"].includes(phase))
  throw new Error("Expected the temporary test file and a fixture phase");

const source = { id: "sonarr-east", kind: "sonarr", status: "available" };
const selection = {
  source: source.id,
  cadence: "weekly",
  time: "07:45",
  zone: "Europe/Paris",
  kind: "file-appeared",
};
const fileObservation = {
  source: source.id,
  kind: "episode",
  title: "L’Archive de test",
  mediaId: 21,
  nativeEpisodeId: 102,
  season: 1,
  episode: 2,
};
const calendar = {
  asOf: "2026-12-10",
  sources: [source],
  events: [
    {
      id: "test-archive:broadcast",
      kind: "broadcast",
      date: "2026-12-13",
      season: 1,
      episode: 2,
      copies: [
        {
          source: source.id,
          title: fileObservation.title,
          mediaId: fileObservation.mediaId,
          nativeEpisodeId: fileObservation.nativeEpisodeId,
          monitored: true,
          hasFile: true,
          announcedOn: "2026-12-13",
          broadcastAt: null,
        },
      ],
    },
  ],
  comparisonSources: [source.id],
  newFiles: [fileObservation],
};
const admin = "fixture-admin";
const observer = "fixture-observer";
let accessible = true;
const db = new DatabaseSync(file);
try {
  const prefs = createDemoDigestPreferences(
    async (owner) =>
      (owner === admin && accessible) || owner === observer ? calendar : null,
    () => Date.UTC(2026, 11, 10, 13, 15),
    createSqliteDemoDigestOccurrenceStore(db),
  );
  const at = "2026-12-14T06:45:00.000Z";
  const run = (owner) => prefs.simulate(owner, at, selection);
  const preferenceBefore = (await prefs.read(admin))?.preference;
  const beforeSave = await run(admin);
  const saved = await prefs.save(admin, selection);
  if (saved?.simulation?.nextAt !== at) throw new Error("Invalid fixture slot");
  const adminResult = await run(admin);
  const report = { preferenceBefore, beforeSave, adminResult };
  if (phase === "resume") {
    accessible = false;
    const revoked = await run(admin);
    if ((await prefs.save(observer, selection))?.simulation?.nextAt !== at)
      throw new Error("Invalid observer fixture slot");
    Object.assign(report, { revoked, observerResult: await run(observer) });
  }
  process.stdout.write(JSON.stringify(report));
} finally {
  db.close();
}
