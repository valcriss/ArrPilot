#!/usr/bin/env bash
# Render only, using a nonexistent daemon and completely fictional settings.
set -euo pipefail
umask 077
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
runtime="ghcr.io/valcriss/arrpilot-candidate@sha256:$(printf 'a%.0s' {1..64})"
initializer="ghcr.io/valcriss/arrpilot-initializer-candidate@sha256:$(printf 'b%.0s' {1..64})"
: > "$scratch/empty.env"
base=(docker compose --env-file "$scratch/empty.env" --project-directory "$scratch" -p arrpilot-qualification -f "$root/docker-compose.yml")
render() {
  env -i HOME="$scratch" PATH="$PATH" DOCKER_HOST="unix://$scratch/no-daemon.sock" \
    ARRPILOT_IMAGE="$runtime" ARRPILOT_INIT_IMAGE="$initializer" \
    ARRPILOT_PUBLIC_URL=https://arrpilot.example.com ARRPILOT_TRUST_PROXY=192.0.2.10 \
    ARRPILOT_PORT=18080 ARRPILOT_DOMAIN=arrpilot.example.com TRAEFIK_NETWORK=private-arrpilot-proxy ARRPILOT_ARR_NETWORK=private-arr-fixture \
    ARRPILOT_DATA_PATH="$scratch/data" ARRPILOT_BACKUP_PATH="$scratch/backups" \
    ARRPILOT_QUALIFICATION_APPROVAL="$scratch/approvals.json" ARRPILOT_PRODUCTION_OBSERVATIONS="${ARRPILOT_PRODUCTION_OBSERVATIONS:-0}" \
    ARRPILOT_PRODUCTION_NATIVE_ADDITIONS="${ARRPILOT_PRODUCTION_NATIVE_ADDITIONS:-0}" \
    ARRPILOT_PRODUCTION_NATIVE_MONITORING="${ARRPILOT_PRODUCTION_NATIVE_MONITORING:-0}" \
    ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE="${ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE="${ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT="${ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT:-0}" \
    ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY="${ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY:-0}" \
    ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE="${ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_POLICY_WRITE="${ARRPILOT_PRODUCTION_MCP_POLICY_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_MODE_WRITE="${ARRPILOT_PRODUCTION_MCP_MODE_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE="${ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE="${ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE="${ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE="${ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE="${ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE="${ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE:-0}" \
    ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE="${ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE:-0}" \
    ARRPILOT_PRODUCTION_GROUP_MONITORING="${ARRPILOT_PRODUCTION_GROUP_MONITORING:-0}" \
    ARRPILOT_PRODUCTION_TARGETED_SEARCH="${ARRPILOT_PRODUCTION_TARGETED_SEARCH:-0}" \
    ARRPILOT_PRODUCTION_SCHEDULER="${ARRPILOT_PRODUCTION_SCHEDULER:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER="${ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS="${ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER="${ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES="${ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES="${ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES="${ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER="${ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER:-0}" \
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER="${ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER:-0}" \
    ARRPILOT_PRODUCTION_RELEASE_GRAB="${ARRPILOT_PRODUCTION_RELEASE_GRAB:-0}" \
    ARRPILOT_METRICS_TOKEN_HOST_FILE="${ARRPILOT_METRICS_TOKEN_HOST_FILE-$scratch/metrics-token}" \
    ARRPILOT_LIVE_BACKUP_KEY_HOST_FILE="${ARRPILOT_LIVE_BACKUP_KEY_HOST_FILE-$scratch/archive-key}" \
    ARRPILOT_LIVE_BACKUP_KEEP_DAILY="${ARRPILOT_LIVE_BACKUP_KEEP_DAILY:-7}" \
    ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY="${ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY:-4}" \
    ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY="${ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY:-6}" \
    ARRPILOT_ENCRYPTION_KEY_PATH="$scratch/secrets/encryption_key" ARRPILOT_SESSION_SECRET_PATH="$scratch/secrets/session_secret" \
    "${base[@]}" "$@" config --format json
}
verify() {
  python3 "$root/docker/production/verify-compose.py" "$scratch/$1.json" "$runtime" "$1" --initializer "$initializer"
}
render > "$scratch/base.json"
verify base
render -f "$root/docker/secrets/docker-compose.secrets.yml" > "$scratch/secrets.json"
verify secrets
render -f "$root/docker/secrets/docker-compose.secrets.yml" -f "$root/docker/traefik/docker-compose.traefik.yml" > "$scratch/traefik.json"
verify traefik
render -f "$root/docker/secrets/docker-compose.secrets.yml" -f "$root/docker/traefik/docker-compose.traefik.yml" \
  -f "$root/docker/production/docker-compose.arr-network.yml" > "$scratch/traefik-arr.json"
verify traefik-arr
# Metrics opt-in changes only the dedicated flag and read-only token mount.
metrics_overlay=(-f "$root/docker/secrets/docker-compose.secrets.yml" -f "$root/docker/traefik/docker-compose.traefik.yml" -f "$root/docker/production/compose.web-metrics.example.yml")
render "${metrics_overlay[@]}" > "$scratch/metrics.json"
python3 - "$scratch/traefik.json" "$scratch/metrics.json" "$scratch/metrics-token" <<'PYTHON'
import json, sys
base, metrics = [json.load(open(path, encoding="utf-8")) for path in sys.argv[1:3]]
runtime = metrics["services"]["arrpilot"]
assert runtime["environment"]["ARRPILOT_METRICS_ENABLED"] == "true"
runtime["environment"]["ARRPILOT_METRICS_ENABLED"] = "false"
assert runtime["environment"].pop("ARRPILOT_METRICS_TOKEN_FILE") == "/run/arrpilot-metrics/token"
mount = [entry for entry in runtime["volumes"] if entry["target"] == "/run/arrpilot-metrics/token"]
assert len(mount) == 1
assert mount[0]["type"] == "bind" and mount[0]["source"] == sys.argv[3]
assert mount[0]["read_only"] is True and mount[0].get("bind", {}).get("create_host_path", False) is False
runtime["volumes"].remove(mount[0])
assert metrics == base
PYTHON
if ARRPILOT_METRICS_TOKEN_HOST_FILE="" render "${metrics_overlay[@]}" >/dev/null 2>&1; then
  echo "Missing private metrics token path unexpectedly rendered." >&2
  exit 1
fi
test ! -e "$scratch/metrics-token"
# Backup can be opted in separately or alongside metrics without changing
# ports, networks, runtime user, existing storage, resource limits or edge.
backup_overlay=(-f "$root/docker/secrets/docker-compose.secrets.yml" -f "$root/docker/traefik/docker-compose.traefik.yml" -f "$root/docker/production/compose.web-backup.example.yml")
render "${backup_overlay[@]}" > "$scratch/backup.json"
ARRPILOT_LIVE_BACKUP_KEEP_DAILY=9 render "${metrics_overlay[@]}" -f "$root/docker/production/compose.web-backup.example.yml" > "$scratch/backup-metrics.json"
python3 - "$scratch/traefik.json" "$scratch/backup.json" "$scratch/metrics.json" "$scratch/backup-metrics.json" "$scratch/archive-key" <<'PYTHON'
import json, sys
base, backup, metrics, combined = [json.load(open(path, encoding="utf-8")) for path in sys.argv[1:5]]
for expected, actual, daily in ((base, backup, "7"), (metrics, combined, "9")):
    runtime = actual["services"]["arrpilot"]
    values = {
      "ARRPILOT_PRODUCTION_LIVE_BACKUP": "1",
      "ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR": "/app/backups/daily",
      "ARRPILOT_LIVE_BACKUP_JOURNAL_FILE": "/app/backups/journal/daily.sqlite",
      "ARRPILOT_LIVE_BACKUP_SCRATCH_DIR": "/run/arrpilot-live-backup",
      "ARRPILOT_LIVE_BACKUP_KEY_FILE": "/run/arrpilot-archive-key/key",
      "ARRPILOT_LIVE_BACKUP_KEEP_DAILY": daily,
      "ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY": "4",
      "ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY": "6",
    }
    for key,value in values.items():
        assert runtime["environment"].pop(key) == value
    mounts = [entry for entry in runtime["volumes"] if entry["target"] == "/run/arrpilot-archive-key/key"]
    assert len(mounts) == 1
    assert mounts[0]["type"] == "bind" and mounts[0]["source"] == sys.argv[5]
    assert mounts[0]["read_only"] is True and mounts[0].get("bind", {}).get("create_host_path", False) is False
    runtime["volumes"].remove(mounts[0])
    scratch = [entry for entry in runtime["tmpfs"] if entry.split(":",1)[0] == "/run/arrpilot-live-backup"]
    assert len(scratch) == 1
    assert set(scratch[0].split(":",1)[1].split(",")) == {"rw","noexec","nosuid","nodev","size=128m","uid=10001","gid=10001","mode=0700"}
    runtime["tmpfs"].remove(scratch[0])
    assert actual == expected
PYTHON
if ARRPILOT_LIVE_BACKUP_KEY_HOST_FILE="" render "${backup_overlay[@]}" >/dev/null 2>&1; then
  echo "Missing private archive key unexpectedly rendered." >&2
  exit 1
fi
test ! -e "$scratch/archive-key"
# The source overlay independently opts in to the collector and qualified Web singleton additions.
source_overlay=(-f "$root/docker/secrets/docker-compose.secrets.yml" -f "$root/docker/traefik/docker-compose.traefik.yml" -f "$root/docker/production/docker-compose.arr-network.yml" -f "$root/docker/production/compose.web-sources.example.yml")
render "${source_overlay[@]}" > "$scratch/source-off.json"
ARRPILOT_PRODUCTION_OBSERVATIONS=1 render "${source_overlay[@]}" > "$scratch/source-on.json"
ARRPILOT_PRODUCTION_NATIVE_ADDITIONS=1 render "${source_overlay[@]}" > "$scratch/source-additions.json"
ARRPILOT_PRODUCTION_NATIVE_MONITORING=1 render "${source_overlay[@]}" > "$scratch/source-monitoring.json"
ARRPILOT_PRODUCTION_TARGETED_SEARCH=1 render "${source_overlay[@]}" > "$scratch/source-targeted.json"
ARRPILOT_PRODUCTION_TARGETED_SEARCH=1 ARRPILOT_PRODUCTION_SCHEDULER=1 render "${source_overlay[@]}" > "$scratch/source-scheduler.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER=1 render "${source_overlay[@]}" > "$scratch/source-goal-group-scheduler.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS=1 render "${source_overlay[@]}" > "$scratch/source-goal-groups.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES=1 render "${source_overlay[@]}" > "$scratch/source-goal-series.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES=1 render "${source_overlay[@]}" > "$scratch/source-goal-series-aggregates.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER=1 render "${source_overlay[@]}" > "$scratch/source-goal-series-aggregate-scheduler.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES=1 render "${source_overlay[@]}" > "$scratch/source-goal-film-references.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER=1 ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER=1 render "${source_overlay[@]}" > "$scratch/source-goal-named-scheduler.json"
ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER=1 render "${source_overlay[@]}" > "$scratch/source-goal-scheduler.json"
ARRPILOT_PRODUCTION_RELEASE_GRAB=1 render "${source_overlay[@]}" > "$scratch/source-grab.json"
ARRPILOT_PRODUCTION_NATIVE_MONITORING=1 ARRPILOT_PRODUCTION_GROUP_MONITORING=1 render "${source_overlay[@]}" > "$scratch/source-group-monitoring.json"
ARRPILOT_PRODUCTION_NATIVE_MONITORING=1 ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY=1 render "${source_overlay[@]}" > "$scratch/source-policy.json"
python3 - "$scratch/traefik-arr.json" "$scratch/source-off.json" "$scratch/source-on.json" "$scratch/source-additions.json" "$scratch/source-monitoring.json" "$scratch/source-targeted.json" "$scratch/source-grab.json" "$scratch/source-group-monitoring.json" "$scratch/source-policy.json" "$scratch/source-scheduler.json" "$scratch/source-goal-scheduler.json" "$scratch/source-goal-groups.json" "$scratch/source-goal-group-scheduler.json" "$scratch/source-goal-series.json" "$scratch/source-goal-film-references.json" "$scratch/source-goal-named-scheduler.json" "$scratch/source-goal-series-aggregates.json" "$scratch/source-goal-series-aggregate-scheduler.json" <<'PYTHON'
import json, sys
base, off, on, additions, monitoring, targeted, grabbing, group_monitoring, policy_monitoring, scheduler, goal_scheduler, goal_groups, goal_group_scheduler, goal_series, goal_film_references, goal_named_scheduler, goal_series_aggregates, goal_aggregate_scheduler = [json.load(open(path, encoding="utf-8")) for path in sys.argv[1:]]
for model, value, native, monitor, search, grab in [(off, "0", "0", "0", "0", "0"), (on, "1", "0", "0", "0", "0"), (additions, "0", "1", "0", "0", "0"), (monitoring, "0", "0", "1", "0", "0"), (targeted, "0", "0", "0", "1", "0"), (grabbing, "0", "0", "0", "0", "1"), (group_monitoring, "0", "0", "1", "0", "0"), (policy_monitoring, "0", "0", "1", "0", "0"), (scheduler, "0", "0", "0", "1", "0"), (goal_scheduler, "0", "0", "0", "0", "0"), (goal_groups, "0", "0", "0", "0", "0"), (goal_group_scheduler, "0", "0", "0", "0", "0"), (goal_series, "0", "0", "0", "0", "0"), (goal_film_references, "0", "0", "0", "0", "0"), (goal_named_scheduler, "0", "0", "0", "0", "0"), (goal_series_aggregates, "0", "0", "0", "0", "0"), (goal_aggregate_scheduler, "0", "0", "0", "0", "0")]:
    runtime = model["services"]["arrpilot"]
    expected = base["services"]["arrpilot"]
    assert runtime["environment"]["ARRPILOT_PRODUCTION_OBSERVATIONS"] == value
    assert runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_ADDITIONS"] == native
    assert runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_MONITORING"] == monitor
    assert runtime["environment"]["ARRPILOT_PRODUCTION_TARGETED_SEARCH"] == search
    assert runtime["environment"]["ARRPILOT_PRODUCTION_SCHEDULER"] == ("1" if model is scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS"] == ("1" if model is goal_groups or model is goal_group_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER"] == ("1" if model is goal_scheduler or model is goal_group_scheduler or model is goal_named_scheduler or model is goal_aggregate_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER"] == ("1" if model is goal_named_scheduler or model is goal_aggregate_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES"] == ("1" if model is goal_film_references or model is goal_named_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER"] == ("1" if model is goal_aggregate_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES"] == ("1" if model is goal_series_aggregates or model is goal_aggregate_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES"] == ("1" if model is goal_series or model is goal_named_scheduler or model is goal_series_aggregates or model is goal_aggregate_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER"] == ("1" if model is goal_group_scheduler else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_RELEASE_GRAB"] == grab
    assert runtime["environment"]["ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY"] == ("1" if model is policy_monitoring else "0")
    assert runtime["environment"]["ARRPILOT_PRODUCTION_GROUP_MONITORING"] == ("1" if model is group_monitoring else "0")
    assert runtime["environment"]["ARRPILOT_SOURCE_APPROVAL_FILE"] == "/run/arrpilot-approvals/sources.json"
    assert runtime["ports"] == expected["ports"] if "ports" in expected else "ports" not in runtime
    assert runtime["networks"] == expected["networks"]
    assert {k:v for k,v in runtime["environment"].items() if k not in {"ARRPILOT_PRODUCTION_OBSERVATIONS","ARRPILOT_PRODUCTION_NATIVE_ADDITIONS","ARRPILOT_PRODUCTION_NATIVE_MONITORING","ARRPILOT_PRODUCTION_GROUP_MONITORING","ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY","ARRPILOT_PRODUCTION_TARGETED_SEARCH","ARRPILOT_PRODUCTION_SCHEDULER","ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER","ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS","ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER","ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES","ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES","ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER","ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES","ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER","ARRPILOT_PRODUCTION_RELEASE_GRAB","ARRPILOT_SOURCE_APPROVAL_FILE"}} == expected["environment"]
    approval = [mount for mount in runtime["volumes"] if mount["target"] == "/run/arrpilot-approvals/sources.json"]
    assert len(approval) == 1 and approval[0]["read_only"] is True and approval[0].get("bind", {}).get("create_host_path", False) is False
PYTHON
# The separate MCP overlay is read-only unless explicitly opted in; it cannot change the approved source or publication configuration.
mcp_overlay=("${source_overlay[@]}" -f "$root/docker/production/compose.web-mcp.example.yml")
render "${mcp_overlay[@]}" > "$scratch/mcp-off.json"
ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-write.json"
ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-goal-write.json"
ARRPILOT_PRODUCTION_TARGETED_SEARCH=1 ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT=1 render "${mcp_overlay[@]}" > "$scratch/mcp-upgrade-draft.json"
ARRPILOT_PRODUCTION_NATIVE_MONITORING=1 ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-monitoring.json"
ARRPILOT_PRODUCTION_NATIVE_ADDITIONS=1 ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-addition.json"
ARRPILOT_PRODUCTION_TARGETED_SEARCH=1 ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-targeted.json"
ARRPILOT_PRODUCTION_TARGETED_SEARCH=1 ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE=1 ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-targeted-bulk.json"
ARRPILOT_PRODUCTION_RELEASE_GRAB=1 ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-grab.json"
ARRPILOT_PRODUCTION_RELEASE_GRAB=1 ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE=1 ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-grab-bulk.json"
ARRPILOT_PRODUCTION_NATIVE_MONITORING=1 ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE=1 ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-monitor-group.json"
ARRPILOT_PRODUCTION_NATIVE_ADDITIONS=1 ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE=1 ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-add-group.json"
ARRPILOT_PRODUCTION_NATIVE_MONITORING=1 ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY=1 ARRPILOT_PRODUCTION_MCP_POLICY_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-policy.json"
ARRPILOT_PRODUCTION_NATIVE_MONITORING=1 ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE=1 ARRPILOT_PRODUCTION_MCP_MODE_WRITE=1 render "${mcp_overlay[@]}" > "$scratch/mcp-mode.json"
python3 - "$scratch/source-off.json" "$scratch/mcp-off.json" "$scratch/mcp-write.json" "$scratch/mcp-goal-write.json" "$scratch/mcp-upgrade-draft.json" "$scratch/mcp-monitoring.json" "$scratch/mcp-addition.json" "$scratch/mcp-targeted.json" "$scratch/mcp-targeted-bulk.json" "$scratch/mcp-grab.json" "$scratch/mcp-grab-bulk.json" "$scratch/mcp-monitor-group.json" "$scratch/mcp-add-group.json" "$scratch/mcp-policy.json" "$scratch/mcp-mode.json" <<'PYTHON'
import json, sys
base, off, on, goal_write, upgrade_draft, monitoring, addition, targeted, targeted_bulk, grabbing, grabbing_bulk, monitoring_group, addition_group, policy, mode = [json.load(open(path, encoding="utf-8")) for path in sys.argv[1:]]
for model, enabled, monitor, add in ((off, "0", "0","0"), (on, "1", "0","0"), (goal_write,"0","0","0"), (upgrade_draft,"0","0","0"), (monitoring, "0", "1","0"), (addition,"0","0","1"),(targeted,"0","0","0"),(targeted_bulk,"0","0","0"),(grabbing,"0","0","0"),(grabbing_bulk,"0","0","0"),(monitoring_group,"0","1","0"),(addition_group,"0","0","1"),(policy,"0","0","0"),(mode,"0","1","0")):
    runtime=model["services"]["arrpilot"]
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP") == "1"
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE") == enabled
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE") == ("1" if model is goal_write else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT") == ("1" if model is upgrade_draft else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE") == monitor
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_POLICY_WRITE") == ("1" if model is policy else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_MODE_WRITE") == ("1" if model is mode else "0")
    if model is policy:
        assert runtime["environment"]["ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY"] == "1"
        assert runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_MONITORING"] == "1"
        runtime["environment"]["ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY"] = "0"
        runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_MONITORING"] = "0"
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE") == add
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE") == ("1" if model is monitoring_group else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE") == ("1" if model is addition_group else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE") == ("1" if model is targeted or model is targeted_bulk else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE") == ("1" if model is targeted_bulk else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE") == ("1" if model is grabbing or model is grabbing_bulk else "0")
    assert runtime["environment"].pop("ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE") == ("1" if model is grabbing_bulk else "0")
    if model is targeted or model is targeted_bulk or model is upgrade_draft:
        assert runtime["environment"]["ARRPILOT_PRODUCTION_TARGETED_SEARCH"] == "1"
        runtime["environment"]["ARRPILOT_PRODUCTION_TARGETED_SEARCH"] = "0"
    if model is grabbing or model is grabbing_bulk:
        assert runtime["environment"]["ARRPILOT_PRODUCTION_RELEASE_GRAB"] == "1"
        runtime["environment"]["ARRPILOT_PRODUCTION_RELEASE_GRAB"] = "0"
    if add == "1":
        assert runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_ADDITIONS"] == "1"
        runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_ADDITIONS"] = "0"
    if monitor == "1":
        assert runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_MONITORING"] == "1"
        runtime["environment"]["ARRPILOT_PRODUCTION_NATIVE_MONITORING"] = "0"
    assert model == base
PYTHON
if [[ -n "${ARRPILOT_PROXY_RENDER_OUTPUT:-}" ]]; then
  # This is the fictional reviewed model, not an operator configuration.
  (set -o noclobber; cat "$scratch/traefik.json" > "$ARRPILOT_PROXY_RENDER_OUTPUT")
fi
render -f "$root/docker/production/operator.compose.yaml" --profile maintenance --profile operator > "$scratch/maintenance.json"
verify maintenance
# The sample must refuse to render until its exact image, URL and proxy exist.
if env -i HOME="$scratch" PATH="$PATH" DOCKER_HOST="unix://$scratch/no-daemon.sock" \
  docker compose --env-file "$root/.env.example" -f "$root/docker-compose.yml" config --quiet >/dev/null 2>&1; then
  echo "Empty production sample unexpectedly rendered." >&2
  exit 1
fi
test ! -e "$scratch/data"
test ! -e "$scratch/backups"
test ! -e "$scratch/secrets"
