-- Production callback aggregates use installation-keyed opaque identifiers.
-- Never migrate historical local fixture identities into this namespace.
BEGIN IMMEDIATE;
CREATE TABLE arr_production_mcp_daily_statistics (
 day_start_ms INTEGER NOT NULL CHECK(typeof(day_start_ms)='integer' AND day_start_ms>0 AND day_start_ms%86400000=0),
 tool TEXT NOT NULL CHECK(length(tool) BETWEEN 1 AND 64 AND substr(tool,1,1) GLOB '[a-z]' AND tool NOT GLOB '*[^a-z0-9_]*'),
 actor TEXT NOT NULL CHECK(actor='unknown' OR (length(actor)=70 AND substr(actor,1,6)='actor-' AND substr(actor,7) NOT GLOB '*[^0-9a-f]*')),
 client TEXT NOT NULL CHECK(client='unknown' OR (length(client)=71 AND substr(client,1,7)='client-' AND substr(client,8) NOT GLOB '*[^0-9a-f]*')),
 calls INTEGER NOT NULL CHECK(typeof(calls)='integer' AND calls BETWEEN 1 AND 100000),
 errors INTEGER NOT NULL CHECK(typeof(errors)='integer' AND errors BETWEEN 0 AND calls),
 latency_total_ms INTEGER NOT NULL CHECK(typeof(latency_total_ms)='integer' AND latency_total_ms>=0),
 latency_min_ms INTEGER NOT NULL CHECK(typeof(latency_min_ms)='integer' AND latency_min_ms BETWEEN 0 AND 600000),
 latency_max_ms INTEGER NOT NULL CHECK(typeof(latency_max_ms)='integer' AND latency_max_ms BETWEEN latency_min_ms AND 600000),
 CHECK(latency_total_ms>=latency_min_ms*calls AND latency_total_ms<=latency_max_ms*calls),
 PRIMARY KEY(day_start_ms,tool,actor,client)
);
COMMIT;
