import { expect, test } from "@playwright/test";
import { startLocalBootstrapSession } from "../../apps/server/dist/infrastructure/local-bootstrap-session.js";
import { fixture } from "../../apps/server/test/bootstrap-fixture.mjs";

test.use({ locale: "fr-FR" });

test("first administrator can be created on the separate local screen", async ({
  page,
  request,
}, testInfo) => {
  const cleanup = [];
  const { file, input, withDb } = await fixture({
    after: (work) => cleanup.push(work),
  });
  const session = await startLocalBootstrapSession(file, {
    host: "127.0.0.1",
    port: 0,
  });
  try {
    expect(session.kind).toBe("listening");
    const origin = `http://127.0.0.1:${session.port}`;
    const normal = await request.get("/");
    expect(normal.status()).toBe(404);
    const opened = await page.goto(origin);
    expect(opened.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Créer le premier administrateur" }),
    ).toBeVisible();
    const create = page.getByRole("button", { name: "Créer le compte" });
    await expect(create).toBeEnabled();
    const body = page.locator("body");
    await expect(body).toHaveCSS("margin", "0px");
    expect(
      await body.evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize().width);
    await page.screenshot({
      path: testInfo.outputPath("arrpilot-local-setup.png"),
    });

    const email = page.getByLabel("Adresse e-mail");
    const token = page.getByLabel("Jeton d’installation");
    const password = page.getByLabel(/^Mot de passe$/);
    const confirm = page.getByLabel("Confirmer le mot de passe");
    await email.fill("fixture-admin@example.invalid");
    await token.fill(input.token);
    await password.fill(input.password);
    await confirm.fill("Mismatching fictitious confirmation");
    await create.click();
    await expect(page.getByRole("status")).toHaveText(
      "Les mots de passe ne correspondent pas.",
    );
    await confirm.fill(input.password);
    await token.fill("A".repeat(43));
    await create.click();
    await expect(page.getByRole("status")).toHaveText(
      "Vérifie le jeton, l’adresse e-mail et le mot de passe.",
    );
    await expect(token).toHaveValue("");
    await expect(password).toHaveValue("");
    await expect(confirm).toHaveValue("");
    await token.fill(input.token);
    await password.fill(input.password);
    await confirm.fill(input.password);
    await create.click();
    await expect(page.getByRole("status")).toHaveText(
      "Compte créé. La session d’installation est fermée.",
    );
    await expect(create).toBeHidden();
    expect(page.url()).toBe(origin + "/");
    await session.done;
    expect(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
      ),
    ).toBe(1);
  } finally {
    if (session.kind === "listening") await session.close();
    for (const work of cleanup.reverse()) await work();
  }
});
