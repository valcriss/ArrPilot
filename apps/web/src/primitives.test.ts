import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("shared UI primitives", () => {
  it("uses a non-submit button by default and preserves native disabled semantics", () => {
    const html = renderToStaticMarkup(
      createElement(Button, { disabled: true }, "Unavailable"),
    );
    expect(html).toContain('type="button"');
    expect(html).toContain('disabled=""');
    expect(html).toContain("Unavailable");
    expect(
      renderToStaticMarkup(
        createElement(Button, { type: "submit", className: "custom" }),
      ),
    ).toContain('class="arr-button custom"');
  });

  it("keeps a textual badge and gives the panel a unique accessible name", () => {
    const badge = createElement(StatusBadge, {
      children: "Unreachable",
      tone: "warn",
    });
    const panel = (title: string, children: ReactNode) =>
      createElement(Panel, { title, note: "Demo", children });
    const html = renderToStaticMarkup(
      createElement(
        "main",
        null,
        panel("Radarr", badge),
        panel("Sonarr", null),
      ),
    );
    const ids = [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('data-tone="warn">Unreachable');
  });
});
