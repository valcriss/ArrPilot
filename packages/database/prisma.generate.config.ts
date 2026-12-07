import { defineConfig } from "prisma/config";

// Generation reads only the schema and has no database URL.
export default defineConfig({ schema: "prisma/schema.prisma" });
