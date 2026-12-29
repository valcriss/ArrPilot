import { App } from "@modelcontextprotocol/ext-apps";

export type Language = "fr" | "en";
type ReadState = {
  selection: Record<string, unknown> | null;
  version: number;
  status: "awaiting" | "loading" | "ready" | "unavailable";
};

export function mountReadOnlyApp<State extends ReadState, Action>(options: {
  name: string;
  hostTool: string;
  timeout: number;
  empty: () => State;
  select: (state: State, input: unknown) => State;
  accept: (state: State, result: unknown, version?: number) => State;
  reject: (state: State, version?: number) => State;
  next: (state: State, action: Action) => Record<string, unknown> | null;
  render: (
    state: State,
    language: Language,
    canNavigate: boolean,
    action: (action: Action) => boolean,
  ) => void;
}) {
  const hostTool = options.hostTool;
  const app = new App(
    { name: options.name, version: "1.0.0" },
    {},
    { strict: true, allowUnsafeEval: false, webMcpBridge: false },
  );
  let state = options.empty(),
    connected = false,
    expectingHostResult = false,
    disposed = false;
  let active: AbortController | undefined;
  let language: Language = navigator.language.toLowerCase().startsWith("fr")
    ? "fr"
    : "en";
  function syncContext() {
    const ctx = app.getHostContext();
    if (ctx?.locale)
      language = ctx.locale.toLowerCase().startsWith("fr") ? "fr" : "en";
    document.documentElement.lang = language;
    document.documentElement.dataset.theme =
      ctx?.theme === "dark" ? "dark" : "light";
  }
  const canNavigate = () =>
    connected &&
    !disposed &&
    !!app.getHostCapabilities()?.serverTools &&
    (!app.getHostContext()?.toolInfo ||
      app.getHostContext()?.toolInfo?.tool.name === hostTool);
  function render() {
    options.render(state, language, canNavigate(), action);
  }
  function invalidate() {
    active?.abort();
    active = undefined;
    expectingHostResult = false;
    state = {
      ...options.empty(),
      version: state.version + 1,
      status: "unavailable",
    };
    render();
  }
  function action(selected: Action): boolean {
    if (!canNavigate()) return false;
    const query = options.next(state, selected);
    if (!query) return false;
    active?.abort();
    const controller = new AbortController();
    active = controller;
    expectingHostResult = false;
    state = options.select(state, query);
    const version = state.version;
    render();
    void (async () => {
      try {
        const response = await app.callServerTool(
          { name: hostTool, arguments: query },
          { signal: controller.signal, timeout: options.timeout },
        );
        if (active === controller && !disposed) {
          state = options.accept(state, response, version);
          render();
        }
      } catch {
        if (active === controller && !disposed) {
          state = options.reject(state, version);
          render();
        }
      } finally {
        if (active === controller) active = undefined;
      }
    })();
    return true;
  }
  app.addEventListener("toolinputpartial", () => {
    if (disposed) return;
    active?.abort();
    active = undefined;
    expectingHostResult = false;
    state = { ...options.empty(), version: state.version + 1 };
    render();
  });
  app.addEventListener("toolinput", (event) => {
    if (disposed) return;
    active?.abort();
    active = undefined;
    const tool = app.getHostContext()?.toolInfo?.tool.name;
    state = options.select(
      state,
      tool && tool !== hostTool ? null : event.arguments,
    );
    expectingHostResult = state.selection !== null;
    render();
  });
  app.addEventListener("toolresult", (result) => {
    if (disposed || !expectingHostResult) return;
    expectingHostResult = false;
    state = options.accept(state, result);
    render();
  });
  app.addEventListener("toolcancelled", () => invalidate());
  app.addEventListener("hostcontextchanged", () => {
    if (disposed) return;
    syncContext();
    const tool = app.getHostContext()?.toolInfo?.tool.name;
    if (tool && tool !== hostTool) invalidate();
    else render();
  });
  app.onteardown = () => {
    disposed = true;
    invalidate();
    return {};
  };
  render();
  if (window.parent === window) {
    invalidate();
  } else {
    void app
      .connect(undefined, { timeout: 6000 })
      .then(() => {
        if (!disposed) {
          connected = true;
          syncContext();
          render();
        }
      })
      .catch(() => {
        connected = false;
        invalidate();
      });
  }
}
