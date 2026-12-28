-- Aggregate executed MCP tool callbacks only, with verified local OAuth
-- actor/client identities or an explicit unknown marker. No conversation,
-- input, output, token, resource id, URL, or media title is retained.
BEGIN IMMEDIATE;
CREATE TABLE "arr_mcp_daily_statistics" (
 "day_start_ms" INTEGER NOT NULL CHECK(typeof("day_start_ms")='integer' AND "day_start_ms">0 AND "day_start_ms"%86400000=0),
 "tool" TEXT NOT NULL CHECK(length("tool") BETWEEN 1 AND 64 AND "tool" NOT GLOB '*[^a-z0-9_]*'),
 "actor" TEXT NOT NULL CHECK(length("actor") BETWEEN 1 AND 128 AND "actor" NOT GLOB '*[^A-Za-z0-9_-]*'),
 "client" TEXT NOT NULL CHECK(length("client") BETWEEN 1 AND 128 AND "client" NOT GLOB '*[^A-Za-z0-9_-]*'),
 "calls" INTEGER NOT NULL CHECK(typeof("calls")='integer' AND "calls" BETWEEN 1 AND 100000),
 "errors" INTEGER NOT NULL CHECK(typeof("errors")='integer' AND "errors" BETWEEN 0 AND "calls"),
 "latency_total_ms" INTEGER NOT NULL CHECK(typeof("latency_total_ms")='integer' AND "latency_total_ms">=0),
 "latency_min_ms" INTEGER NOT NULL CHECK(typeof("latency_min_ms")='integer' AND "latency_min_ms" BETWEEN 0 AND 600000),
 "latency_max_ms" INTEGER NOT NULL CHECK(typeof("latency_max_ms")='integer' AND "latency_max_ms" BETWEEN "latency_min_ms" AND 600000),
 CHECK("latency_total_ms">="latency_min_ms"*"calls" AND "latency_total_ms"<="latency_max_ms"*"calls"),
 PRIMARY KEY("day_start_ms","tool","actor","client")
);
COMMIT;
