# Architecture

The [canonical architecture](docs/specifications/18-architecture.md) governs implementation. See also [adapter boundaries](docs/specifications/19-adapters.md) and [security](docs/specifications/17-security.md).

ArrPilot targets a modular TypeScript monolith: Fastify serves the React/Vite site and HTTP interfaces; SQLite persists ArrPilot data through Prisma. An MCP adapter, CLI and scheduler share application services. Arr instances are the source of truth for media, profiles and downloads.

```text
REST / MCP / CLI / jobs → use cases and authorization → domain and ports
                                          ↑
                               infrastructure adapters
```

Validate inputs at boundaries, but enforce rights again in the shared use case. Bind native resource IDs to their instance. Do not retry an uncertain write until its outcome has been reconciled. Treat external metadata as untrusted data.

Readiness depends on real startup prerequisites. ADRs record implementation decisions without copying or silently changing canonical product requirements.
