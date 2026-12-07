# ADR 0001: Start with a modular monolith

Status: accepted for the foundation. The [canonical architecture](../specifications/18-architecture.md) remains authoritative.

Use Node.js 24 LTS, TypeScript (strict), pnpm workspaces and Turborepo. Build only
packages that have a concrete responsibility. Start with a Fastify composition
root; add shared use cases, React/Vite, Prisma/SQLite and the MCP adapter in the
corresponding backlog lots. Deploy these together, not as separate services.

Presentation depends on application services, which depend on domain rules and
ports. Infrastructure implements ports and is wired by the composition root.
Another workspace imports a package by its public exports, never via its
internal source tree. Business code does not import HTTP, UI or database clients.
The initial lint rule prevents common deep imports; the workspace boundaries
will gain checks as new packages appear.

Readiness stays unavailable until lifecycle dependencies are actually checked.
The initial HTTP process listens only on loopback and has no authentication,
MCP, Arr connection or deployment configuration.
