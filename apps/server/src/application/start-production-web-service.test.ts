import { EventEmitter } from "node:events";
import { beforeEach, expect, test, vi } from "vitest";
import { startProductionWebService } from "./start-production-web-service.js";

const mock = vi.hoisted(() => ({ assembly: vi.fn(), create: vi.fn() }));
vi.mock("./assemble-production-web-runtime.js", () => ({
  assembleProductionWebRuntime: mock.assembly,
}));
vi.mock("node:http", () => ({ createServer: mock.create }));
const runtime = {
  config: { listener: { host: "0.0.0.0", port: 8080 } },
  handler: vi.fn(),
  close: vi.fn(async () => {}),
};
class FixtureServer extends EventEmitter {
  listening = false;
  maxRequestsPerSocket = 0;
  listen = vi.fn(() => {
    this.listening = true;
    queueMicrotask(() => this.emit("listening"));
    return this;
  });
  close = vi.fn((callback: () => void) => {
    this.listening = false;
    callback();
    return this;
  });
  closeAllConnections = vi.fn();
}
let server: FixtureServer;
const env = { ARRPILOT_RUNTIME_MODE: "production" };
beforeEach(() => {
  vi.resetAllMocks();
  server = new FixtureServer();
  mock.assembly.mockResolvedValue(runtime);
  mock.create.mockReturnValue(server);
  runtime.handler.mockResolvedValue(undefined);
});
test("explicit listener passes validated bound options and drains on abort without a double close", async () => {
  const abort = new AbortController();
  const started = await startProductionWebService(env, abort.signal);
  expect(started.releaseReady).toBe(false);
  expect(mock.assembly).toHaveBeenCalledWith(env, abort.signal);
  expect(server.listen).toHaveBeenCalledWith(runtime.config.listener);
  expect(server.maxRequestsPerSocket).toBe(100);
  const handle = mock.create.mock.calls[0]![1] as (
    req: unknown,
    res: unknown,
  ) => void;
  const response = {
    headersSent: false,
    writeHead: vi.fn().mockReturnThis(),
    end: vi.fn(),
    destroy: vi.fn(),
  };
  handle({}, response);
  expect(runtime.handler).toHaveBeenCalledWith({}, response);
  runtime.handler.mockRejectedValueOnce(new Error("unavailable"));
  handle({}, response);
  await Promise.resolve();
  expect(response.writeHead).toHaveBeenCalledWith(503, expect.any(Object));
  response.headersSent = true;
  runtime.handler.mockRejectedValueOnce(new Error("partial response"));
  handle({}, response);
  await Promise.resolve();
  expect(response.destroy).toHaveBeenCalledOnce();
  abort.abort();
  await started.close();
  await started.close();
  expect(server.close).toHaveBeenCalledOnce();
  expect(server.closeAllConnections).toHaveBeenCalledOnce();
  expect(runtime.close).toHaveBeenCalledOnce();
  handle({}, response);
  expect(response.writeHead).toHaveBeenCalledTimes(2);
});
test("cannot listen when admission rejects, socket fails or startup is cancelled", async () => {
  mock.assembly.mockRejectedValueOnce(new Error("admission blocked"));
  await expect(startProductionWebService(env)).rejects.toThrow(
    "admission blocked",
  );
  expect(mock.create).not.toHaveBeenCalled();
  server.listen.mockImplementationOnce(() => {
    queueMicrotask(() => server.emit("error", new Error("bind refused")));
    return server;
  });
  await expect(startProductionWebService(env)).rejects.toThrow("bind refused");
  expect(runtime.close).toHaveBeenCalledOnce();
  const already = new AbortController();
  already.abort();
  await expect(startProductionWebService(env, already.signal)).rejects.toThrow(
    "startup cancelled",
  );
  const during = new AbortController();
  server.listen.mockImplementationOnce(() => {
    during.abort();
    server.listening = true;
    queueMicrotask(() => server.emit("listening"));
    return server;
  });
  await expect(startProductionWebService(env, during.signal)).rejects.toThrow(
    "startup cancelled",
  );
  expect(server.closeAllConnections).toHaveBeenCalled();
});
