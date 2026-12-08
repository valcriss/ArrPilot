import { createHash } from "node:crypto";
import { startLocalBootstrapTransport } from "./local-bootstrap-transport.js";
import { createLocalEnrollmentPage } from "./local-enrollment-page.js";
import { expect, test } from "vitest";

test("the dedicated local enrollment page is static, localized and hash-restricted", async () => {
  const page = createLocalEnrollmentPage({
    admit: "/api/v1/local-enrollment/admit",
    begin: "/api/v1/local-enrollment/begin",
    confirm: "/api/v1/local-enrollment/confirm",
  });
  const listener = await startLocalBootstrapTransport(
    { host: "127.0.0.1", port: 0 },
    (_req, res) => res.writeHead(404).end(),
    page,
  );
  expect(listener).not.toBeNull();
  const base = `http://127.0.0.1:${listener!.port}`;
  try {
    for (const [locale, lang] of [
      ["fr-FR", "fr"],
      ["en-GB", "en"],
      ["fr'header-marker", "en"],
    ]) {
      const result = await fetch(base, {
        headers: { "Accept-Language": locale! },
      });
      expect(result.status).toBe(200);
      expect(result.headers.get("content-language")).toBe(lang);
      expect(result.headers.get("cache-control")).toBe("no-store");
      expect(result.headers.get("referrer-policy")).toBe("no-referrer");
      expect(result.headers.get("set-cookie")).toBeNull();
      const content = await result.text();
      expect(content).not.toContain("header-marker");
      const csp = result.headers.get("content-security-policy");
      for (const [tag, source] of [
        ["script", "script-src"],
        ["style", "style-src"],
      ]) {
        const inline = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "u").exec(
          content,
        )?.[1];
        expect(inline).toBeDefined();
        const digest = createHash("sha256").update(inline!).digest("base64");
        expect(csp).toContain(`${source} 'sha256-${digest}'`);
      }
      expect(csp).toContain("form-action 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
    }
    const missing = await fetch(base + "/?token=unrecognized");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("");
  } finally {
    await listener!.close();
  }
});
