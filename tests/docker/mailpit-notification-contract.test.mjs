import { URL } from "node:url";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const script = await readFile(
  new URL("./mailpit-notification-smoke.sh", import.meta.url),
  "utf8",
);
const probe = await readFile(
  new URL("./mailpit-notification-probe.mjs", import.meta.url),
  "utf8",
);
const workflow = await readFile(
  new URL("../../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

test("Mailpit CI fixture is isolated, pinned, synthetic and has no relay", () => {
  assert.match(
    script,
    /ghcr\.io\/axllent\/mailpit:v1\.35\.1@sha256:[a-f0-9]{64}/u,
  );
  assert.match(
    script,
    /docker network create --driver bridge --internal "\$network"/u,
  );
  assert.match(script, /MP_SMTP_REQUIRE_TLS=true/u);
  assert.match(
    script,
    /MP_SMTP_ALLOWED_RECIPIENTS='\^recipient@fixture\[\.\]invalid\$'/u,
  );
  assert.doesNotMatch(
    script,
    /--publish|--privileged|--network host|MP_SMTP_RELAY_|MP_SMTP_FORWARD_|MP_WEBHOOK_URL/u,
  );
  assert.match(
    script,
    /--mount "type=bind,src=\$scratch\/cert\.pem,dst=\/fixture-ca\.pem,readonly"/u,
  );
  assert.match(script, /--read-only --cap-drop=ALL/u);
  assert.match(probe, /\/proc\/net\/route/u);
  assert.match(probe, /recipient@fixture\.invalid/u);
  assert.match(probe, /blocked@fixture\.invalid/u);
  assert.match(probe, /accepted\.messages\.length, 1/u);
  assert.match(
    probe,
    /fixture-mailpit-password\|fixture-account\|apiKey\|credentialEnvelope/u,
  );
  assert.match(
    workflow,
    /bash tests\/docker\/mailpit-notification-smoke\.sh arrpilot-local:smoke/u,
  );
});
