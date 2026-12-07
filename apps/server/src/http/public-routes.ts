import type { FastifyInstance } from "fastify";
import { httpContracts } from "./contracts.js";

type StaticContract = (typeof httpContracts)[keyof typeof httpContracts];

export function registerStaticJson(
  app: FastifyInstance,
  contract: StaticContract,
) {
  const body = contract.schema.parse(contract.example);
  app.get(contract.path, async (_request, reply) => {
    return reply
      .code(contract.status)
      .header("Cache-Control", "no-store")
      .send(body);
  });
}
