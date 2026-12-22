"""Fail-closed review of a rendered candidate Compose, not deployment."""
import argparse
import json
import re
from pathlib import Path

DIGEST = r"sha256:[0-9a-f]{64}"
REPOSITORIES = {
    "first-run": "ghcr.io/valcriss/arrpilot-initializer-candidate",
    "server": "ghcr.io/valcriss/arrpilot-candidate",
}
COMMON = {"network_mode", "pull_policy", "user", "init", "read_only", "cap_drop",
          "security_opt", "tmpfs", "stop_grace_period", "logging", "volumes",
          "image", "restart", "command", "entrypoint"}

def validate(config, runtime, init, project="arrpilot-recette"):
    if not all(re.fullmatch(DIGEST, value) for value in (runtime, init)) or runtime == init:
        raise ValueError("Both distinct full index digests are required.")
    if config.get("name") != project or set(config.get("services", {})) != set(REPOSITORIES):
        raise ValueError("Unexpected project or services.")
    if set(config) - {"name", "services", "volumes", "x-isolated"}:
        raise ValueError("Unexpected top-level Compose configuration.")
    if set(config.get("volumes", {})) != {"installation-data"}:
        raise ValueError("Expected one dedicated volume.")
    volume = config["volumes"]["installation-data"]
    if volume != {"name": project + "_installation-data"}:
        raise ValueError("External or shared volume refused.")
    for role, expected in (("first-run", init), ("server", runtime)):
        service = config["services"][role]
        allowed = COMMON | ({"environment", "depends_on", "healthcheck"} if role == "server" else set())
        if set(service) - allowed or service.get("command") is not None or service.get("entrypoint") is not None:
            raise ValueError("Unexpected service setting.")
        if (service.get("image") != REPOSITORIES[role] + "@" + expected
                or service.get("network_mode") != "none"
                or service.get("pull_policy") != "always"
                or service.get("user") != "10001:10001"
                or service.get("init") is not True
                or service.get("read_only") is not True
                or service.get("cap_drop") != ["ALL"]
                or service.get("security_opt") not in (["no-new-privileges:true"], ["no-new-privileges=true"])
                or service.get("tmpfs") != ["/tmp:rw,noexec,nosuid,nodev,size=64m"]
                or service.get("stop_grace_period") not in ("1m0s", "60s")
                or service.get("logging") != {"driver":"json-file","options":{"max-size":"10m","max-file":"5"}}
                or service.get("restart") != ("no" if role == "first-run" else "unless-stopped")):
            raise ValueError("Candidate isolation or image reference differs.")
        mounts = service.get("volumes")
        if not isinstance(mounts, list) or len(mounts) != 1:
            raise ValueError("Candidate must have one dedicated mount.")
        mount = mounts[0]
        if (mount.get("type") != "volume" or mount.get("source") != "installation-data"
                or mount.get("target") != "/var/lib/arrpilot"
                or mount.get("read_only", False) is not False
                or set(mount) - {"type", "source", "target", "read_only", "volume"}
                or mount.get("volume", {}) != {}):
            raise ValueError("Unexpected volume mount.")
    server = config["services"]["server"]
    if server.get("environment") != {"ARRPILOT_DATABASE_FILE": "/var/lib/arrpilot/data/arrpilot.sqlite",
                                     "ARRPILOT_PORT": "8080"}:
        raise ValueError("Unexpected runtime environment.")
    dependency = server.get("depends_on", {}).get("first-run", {})
    if (set(server.get("depends_on", {})) != {"first-run"}
            or dependency.get("condition") != "service_completed_successfully"
            or dependency.get("required", True) is not True
            or dependency.get("restart", False) is not False):
        raise ValueError("Initializer success must be required.")
    if server.get("healthcheck", {}).get("test") != ["CMD", "node", "/app/docker/local-healthcheck.mjs"]:
        raise ValueError("Expected local liveness check.")
    return {"status": "isolated-candidate-compose-verified", "project": project,
            "network": "none", "readiness": "not-assessed"}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    parser.add_argument("runtime")
    parser.add_argument("initializer")
    parser.add_argument("--project", default="arrpilot-recette")
    args = parser.parse_args()
    try:
        if args.config.stat().st_size > 128 * 1024:
            raise ValueError("Compose config exceeds bound.")
        result = validate(json.loads(args.config.read_text()), args.runtime, args.initializer, args.project)
        print(json.dumps(result, sort_keys=True))
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        parser.exit(2, "Candidate Compose rejected. No deployment performed.\n")

if __name__ == "__main__":
    main()
