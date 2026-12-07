import { createOpenApiDocument } from "./http/openapi.js";

process.stdout.write(JSON.stringify(createOpenApiDocument(), null, 2) + "\n");
