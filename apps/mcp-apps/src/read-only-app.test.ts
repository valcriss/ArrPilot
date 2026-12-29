import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mountReadOnlyApp, type Language } from "./read-only-app";

const h = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown) => void>(),
  context: {
    locale: "fr-FR",
    theme: "dark",
    toolInfo: { tool: { name: "get_fixture" } },
  },
  caps: { serverTools: {} } as { serverTools?: object },
  connect: vi.fn(),
  call: vi.fn(),
  teardown: (() => ({})) as () => object,
  settings: null as unknown,
}));
vi.mock("@modelcontextprotocol/ext-apps", () => ({
  App: class {
    constructor(_info: unknown, _caps: unknown, settings: unknown) {
      h.settings = settings;
    }
    getHostContext() {
      return h.context;
    }
    getHostCapabilities() {
      return h.caps;
    }
    connect(...args: unknown[]) {
      return h.connect(...args);
    }
    callServerTool(...args: unknown[]) {
      return h.call(...args);
    }
    addEventListener(name: string, cb: (event: unknown) => void) {
      h.handlers.set(name, cb);
    }
    set onteardown(cb: () => object) {
      h.teardown = cb;
    }
  },
}));

type State = {
  selection: { page: number } | null;
  data: string | null;
  version: number;
  status: "awaiting" | "loading" | "ready" | "unavailable";
};
const empty = (): State => ({
  selection: null,
  data: null,
  version: 0,
  status: "awaiting",
});
const reject = (s: State, version = s.version): State =>
  version === s.version ? { ...s, status: "unavailable", data: null } : s;
const select = (s: State, x: unknown): State =>
  typeof x === "object" &&
  x !== null &&
  "page" in x &&
  typeof x.page === "number"
    ? {
        selection: { page: x.page },
        data: null,
        version: s.version + 1,
        status: "loading",
      }
    : { ...empty(), version: s.version + 1, status: "unavailable" };
const accept = (s: State, result: unknown, version = s.version): State =>
  version !== s.version
    ? s
    : typeof result === "string"
      ? { ...s, data: result, status: "ready" }
      : reject(s);
const element = { lang: "", dataset: { theme: "" } };
function fixture(top = false) {
  const win = { parent: {} };
  if (top) win.parent = win;
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", { documentElement: element });
  vi.stubGlobal("navigator", { language: "en-GB" });
  let state = empty(),
    lang: Language = "en",
    can = false,
    action: (a: "next") => boolean = () => false;
  mountReadOnlyApp<State, "next">({
    name: "fixture",
    hostTool: "get_fixture",
    timeout: 28000,
    empty,
    select,
    accept,
    reject,
    next: (s, a) =>
      a === "next" && s.status === "ready" && s.selection
        ? { page: s.selection.page + 1 }
        : null,
    render(s, l, c, a) {
      state = s;
      lang = l;
      can = c;
      action = a;
    },
  });
  return {
    state: () => state,
    lang: () => lang,
    can: () => can,
    action: () => action("next"),
    event: (name: string, value?: unknown) => h.handlers.get(name)!(value),
  };
}
beforeEach(() => {
  h.handlers.clear();
  h.context = {
    locale: "fr-FR",
    theme: "dark",
    toolInfo: { tool: { name: "get_fixture" } },
  };
  h.caps = { serverTools: {} };
  h.connect.mockReset().mockResolvedValue(undefined);
  h.call.mockReset();
  element.lang = "";
  element.dataset.theme = "";
});
afterEach(() => vi.unstubAllGlobals());
test("mounts with strict no-eval bridge, requests only current tool and rejects results after new input", async () => {
  const f = fixture();
  expect(h.settings).toEqual({
    strict: true,
    allowUnsafeEval: false,
    webMcpBridge: false,
  });
  expect(f.action()).toBe(false);
  await vi.waitFor(() => expect(f.can()).toBe(true));
  expect(f.lang()).toBe("fr");
  expect(element.dataset.theme).toBe("dark");
  f.event("toolinput", { arguments: { page: 1 } });
  f.event("toolresult", "page one");
  expect(f.state().data).toBe("page one");
  let finish: (v: unknown) => void = () => {};
  h.call.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  expect(f.action()).toBe(true);
  expect(f.state().data).toBeNull();
  const [params, opts] = h.call.mock.calls[0]!;
  expect(params).toEqual({ name: "get_fixture", arguments: { page: 2 } });
  expect(opts.timeout).toBe(28000);
  expect(f.action()).toBe(false);
  f.event("toolinputpartial", { arguments: { page: 3 } });
  expect(opts.signal.aborted).toBe(true);
  finish("old");
  await Promise.resolve();
  expect(f.state().status).toBe("awaiting");
  f.event("toolresult", "stale");
  expect(f.state().data).toBeNull();
  f.event("toolinput", { arguments: { page: 3 } });
  f.event("toolresult", "page three");
  h.call.mockRejectedValueOnce(Error("denied"));
  expect(f.action()).toBe(true);
  await vi.waitFor(() => expect(f.state().status).toBe("unavailable"));
  expect(f.state().data).toBeNull();
});
test("host capability, changed tool, cancellation and teardown never permit the wrong source read", async () => {
  const f = fixture();
  await vi.waitFor(() => expect(f.can()).toBe(true));
  f.event("toolinput", { arguments: { page: 1 } });
  f.event("toolresult", "secret");
  h.caps = {};
  h.context = {
    locale: "en",
    theme: "light",
    toolInfo: { tool: { name: "other" } },
  };
  f.event("hostcontextchanged");
  expect(f.lang()).toBe("en");
  expect(f.can()).toBe(false);
  expect(f.state().data).toBeNull();
  expect(f.action()).toBe(false);
  f.event("toolinput", { arguments: { page: 1 } });
  f.event("toolresult", "other");
  expect(f.state().data).toBeNull();
  h.context.toolInfo.tool.name = "get_fixture";
  h.caps = { serverTools: {} };
  f.event("hostcontextchanged");
  f.event("toolinput", { arguments: { page: 1 } });
  f.event("toolresult", "new");
  expect(f.state().data).toBe("new");
  f.event("toolcancelled");
  expect(f.state().data).toBeNull();
  expect(h.teardown()).toEqual({});
  expect(f.can()).toBe(false);
  f.event("hostcontextchanged");
  f.event("toolinputpartial");
  f.event("toolinput", { arguments: { page: 1 } });
  f.event("toolresult", "late");
  expect(f.state().data).toBeNull();
  expect(h.call).not.toHaveBeenCalled();
});
test("standalone page and rejected host initialization fail closed", async () => {
  const top = fixture(true);
  expect(top.state().status).toBe("unavailable");
  expect(h.connect).not.toHaveBeenCalled();
  h.connect.mockRejectedValueOnce(Error("Not a host"));
  const failed = fixture();
  await vi.waitFor(() => expect(failed.state().status).toBe("unavailable"));
  expect(failed.can()).toBe(false);
  expect(h.call).not.toHaveBeenCalled();
});
