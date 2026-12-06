import Fastify from "fastify";

export function buildApp() {
  const app = Fastify({ logger: false, trustProxy: false });

  app.get("/health/live", async (_request, reply) => {
    return reply.header("Cache-Control", "no-store").send({ status: "ok" });
  });

  // Until the persistence and startup checks are wired, fail closed for readiness.
  app.get("/health/ready", async (_request, reply) => {
    return reply
      .code(503)
      .header("Cache-Control", "no-store")
      .send({ status: "not_ready" });
  });

  return app;
}
