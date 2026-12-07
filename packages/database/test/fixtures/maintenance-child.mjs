import { once } from "node:events";
import process from "node:process";
import { withDatabaseMaintenance } from "../../src/maintenance-lock.mjs";

const [, , file, mode] = process.argv;
await withDatabaseMaintenance(file, async () => {
  if (mode === "interrupt") process.exit(0);
  const release = once(process, "message");
  process.send("locked");
  await release;
});
process.disconnect();
