import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

export async function makeFixtureCertificate(
  identity,
  caName = "ArrPilot fixture CA",
) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-tls-fixture-"));
  try {
    await writeFile(
      join(dir, "server.ext"),
      [
        "subjectAltName=DNS:" + identity,
        "basicConstraints=critical,CA:FALSE",
        "extendedKeyUsage=serverAuth",
      ].join("\n"),
    );
    const run = (...args) =>
      execFileSync("openssl", args, {
        cwd: dir,
        stdio: "ignore",
        timeout: 15_000,
      });
    run(
      "req",
      "-new",
      "-x509",
      "-nodes",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-days",
      "1",
      "-subj",
      "/CN=" + caName,
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
      "-keyout",
      "ca.key",
      "-out",
      "ca.pem",
    );
    run(
      "req",
      "-new",
      "-nodes",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-subj",
      "/CN=" + identity,
      "-keyout",
      "server.key",
      "-out",
      "server.csr",
    );
    run(
      "x509",
      "-req",
      "-days",
      "1",
      "-in",
      "server.csr",
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-extfile",
      "server.ext",
      "-out",
      "server.pem",
    );
    return {
      key: await readFile(join(dir, "server.key")),
      cert: await readFile(join(dir, "server.pem")),
      ca: await readFile(join(dir, "ca.pem"), "utf8"),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function makeLoopbackMcpFixtureCertificate() {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-mcp-tls-"));
  try {
    const keyFile = join(temp, "fixture.key");
    const caFile = join(temp, "fixture.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-new",
        "-x509",
        "-nodes",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-days",
        "1",
        "-subj",
        "/CN=arrpilot-mcp-rehearsal.test",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        keyFile,
        "-out",
        caFile,
      ],
      { stdio: "ignore", timeout: 5000 },
    );
    const ca = await readFile(caFile, "utf8");
    return { key: await readFile(keyFile), cert: ca, ca };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export function readPackagedFixtureCertificate(name) {
  if (
    process.env.ARRPILOT_SMOKE_PACKAGED_OAUTH !== "1" ||
    !["mcp", "sonarr", "radarr"].includes(name)
  )
    return undefined;
  const entry = JSON.parse(process.env.ARRPILOT_SMOKE_OAUTH_PEMS ?? "{}")[name];
  if (
    !entry ||
    !["key", "cert", "ca"].every((key) => typeof entry[key] === "string")
  )
    throw new Error("Missing packaged OAuth fixture certificate");
  return {
    key: Buffer.from(entry.key, "utf8"),
    cert: entry.cert,
    ca: entry.ca,
  };
}
