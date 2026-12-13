// Report only check states. Never emit a rendered model, raw image reference,
// host path, or environment value. No Docker command is run by this reviewer.
import console from "node:console";
import { readFileSync, statSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const absent = (value) =>
  value == null ||
  (Array.isArray(value) && value.length === 0) ||
  (record(value) && Object.keys(value).length === 0);
const names = (object) => (record(object) ? Object.keys(object).sort() : []);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const serviceFields = new Set([
  "cap_drop",
  "command",
  "entrypoint",
  "environment",
  "image",
  "init",
  "logging",
  "network_mode",
  "profiles",
  "pull_policy",
  "read_only",
  "restart",
  "security_opt",
  "stop_grace_period",
  "tmpfs",
  "user",
  "volumes",
]);

function pinnedImage(value) {
  if (
    typeof value !== "string" ||
    value.length > 255 ||
    !/^[a-zA-Z0-9._:/@-]+$/u.test(value)
  )
    return false;
  const [name, digest, extra] = value.split("@");
  if (extra !== undefined || !name || !/^[a-z0-9]/u.test(name)) return false;
  if (digest !== undefined) return /^sha256:[a-f0-9]{64}$/u.test(digest);
  const component = name.slice(name.lastIndexOf("/") + 1);
  const tag =
    /^[a-z0-9][a-z0-9._-]*:([a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127})$/u.exec(
      component,
    )?.[1];
  return tag !== undefined && tag.toLowerCase() !== "latest";
}

function dedicatedVolume(service) {
  const volume = service?.volumes;
  if (!Array.isArray(volume) || volume.length !== 1) return false;
  const [mount] = volume;
  return (
    mount?.type === "volume" &&
    mount.source === "installation-data" &&
    mount.target === "/var/lib/arrpilot" &&
    names(mount).every((key) =>
      ["type", "source", "target", "read_only", "bind", "volume"].includes(key),
    ) &&
    !mount.read_only &&
    absent(mount.bind) &&
    absent(mount.volume)
  );
}

function isolation(service, operator = false) {
  if (!record(service)) return false;
  return (
    service.network_mode === "none" &&
    service.user === "10001:10001" &&
    service.read_only === true &&
    service.init === true &&
    service.pull_policy === "never" &&
    service.restart === "no" &&
    same(service.cap_drop, ["ALL"]) &&
    same(service.security_opt, ["no-new-privileges:true"]) &&
    same(service.tmpfs, ["/tmp:rw,noexec,nosuid,nodev,size=64m"]) &&
    ["1m0s", "1m", "60s"].includes(service.stop_grace_period) &&
    names(service).every((key) => serviceFields.has(key)) &&
    (operator
      ? service.logging?.driver === "none" &&
        absent(service.logging.options) &&
        same(service.entrypoint, [
          "node",
          "/app/apps/server/dist/local-admin.js",
        ]) &&
        same(service.command, ["--help"])
      : service.logging?.driver === "json-file" &&
        service.logging?.options?.["max-size"] === "10m" &&
        service.logging?.options?.["max-file"] === "5" &&
        absent(service.entrypoint) &&
        absent(service.command))
  );
}

export function reviewInstallationCompose(model) {
  const project = model?.name;
  const server = model?.services?.server;
  const init = model?.services?.["first-run"];
  const operator = model?.services?.operator;
  const port = server?.environment?.ARRPILOT_PORT;
  const volume = model?.volumes?.["installation-data"];
  const checks = {
    project:
      typeof project === "string" &&
      /^[a-z0-9][a-z0-9_-]{0,62}$/u.test(project),
    services:
      same(names(model?.services), ["first-run", "operator", "server"]) &&
      same(server?.profiles, ["preflight"]) &&
      same(init?.profiles, ["maintenance"]) &&
      same(operator?.profiles, ["operator"]),
    images:
      pinnedImage(server?.image) &&
      pinnedImage(init?.image) &&
      server.image !== init.image &&
      operator?.image === server.image,
    isolation:
      isolation(server) &&
      isolation(init) &&
      isolation(operator, true) &&
      ["networks", "secrets", "configs"].every((key) => absent(model?.[key])),
    volume:
      same(names(model?.volumes), ["installation-data"]) &&
      typeof project === "string" &&
      volume?.name === project + "_installation-data" &&
      names(volume).every((key) =>
        ["name", "external", "driver", "driver_opts"].includes(key),
      ) &&
      !volume.external &&
      (!volume.driver || volume.driver === "local") &&
      absent(volume.driver_opts) &&
      dedicatedVolume(server) &&
      dedicatedVolume(init) &&
      dedicatedVolume(operator),
    settings:
      same(names(server?.environment), [
        "ARRPILOT_DATABASE_FILE",
        "ARRPILOT_PORT",
      ]) &&
      server.environment.ARRPILOT_DATABASE_FILE ===
        "/var/lib/arrpilot/data/arrpilot.sqlite" &&
      typeof port === "string" &&
      /^\d{1,5}$/u.test(port) &&
      Number(port) >= 1 &&
      Number(port) <= 65535 &&
      absent(init?.environment) &&
      same(names(operator?.environment), ["ARRPILOT_DATABASE_FILE"]) &&
      operator.environment.ARRPILOT_DATABASE_FILE ===
        server.environment.ARRPILOT_DATABASE_FILE,
  };
  return {
    status: Object.values(checks).every(Boolean)
      ? "isolated-plan"
      : "needs-review",
    checks,
    readiness: "not-assessed",
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv.length !== 3) throw new Error();
    const file = process.argv[2];
    const metadata = statSync(file);
    if (!metadata.isFile() || metadata.size > 65_536) throw new Error();
    const raw = readFileSync(file, "utf8");
    if (raw.length > 65_536) throw new Error();
    const report = reviewInstallationCompose(JSON.parse(raw));
    console.log(JSON.stringify(report));
    if (report.status !== "isolated-plan") process.exitCode = 1;
  } catch {
    console.error("Installation configuration unavailable or invalid.");
    process.exitCode = 2;
  }
}
