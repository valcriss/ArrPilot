"""Validate the exact shape of a rendered candidate Compose, never deploy it."""
import argparse
import ipaddress
import json
from pathlib import Path, PurePosixPath
import re
from urllib.parse import urlsplit

LIMIT = 128 * 1024
RUNTIME = r"ghcr\.io/valcriss/arrpilot(?:-candidate)?@sha256:[0-9a-f]{64}"
INITIALIZER = r"ghcr\.io/valcriss/arrpilot-initializer(?:-candidate)?@sha256:[0-9a-f]{64}"
COMMON = {"image", "user", "init", "read_only", "cap_drop", "security_opt",
          "tmpfs", "stop_grace_period", "logging", "healthcheck", "restart", "volumes", "command", "entrypoint"}
RUNTIME_KEYS = COMMON | {"ports", "environment", "mem_limit", "cpus", "networks", "secrets", "labels"}
MAINTENANCE_KEYS = COMMON | {"profiles", "network_mode", "pull_policy", "entrypoint", "command", "environment"}
ENV = {"NODE_ENV", "TZ", "ARRPILOT_RUNTIME_MODE", "ARRPILOT_PUBLIC_URL", "ARRPILOT_BIND_IP", "ARRPILOT_PORT",
       "ARRPILOT_TRUST_PROXY", "ARRPILOT_DEFAULT_LANGUAGE", "ARRPILOT_ENCRYPTION_KEY", "ARRPILOT_SESSION_SECRET",
       "ARRPILOT_DATA_PATH", "ARRPILOT_BACKUP_PATH", "ARRPILOT_LOG_LEVEL", "ARRPILOT_METRICS_ENABLED"}
SECRET_FILES = {"encryption_key", "session_secret"}


def require(condition):
    if not condition:
        raise ValueError("Candidate Compose did not match its contract.")


def pairs_without_duplicates(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result)
        result[key] = value
    return result


def safe_path(value):
    require(isinstance(value, str) and value.startswith("/") and not value.startswith("//")
            and value != "/" and not any(ord(ch) < 32 or ord(ch) == 127 for ch in value)
            and str(PurePosixPath(value)) == value and ".." not in PurePosixPath(value).parts)
    return PurePosixPath(value)


def independent_paths(*paths):
    for i, first in enumerate(paths):
        for second in paths[i + 1:]:
            require(first != second and first not in second.parents and second not in first.parents)


def bindings(service, targets):
    mounts = service.get("volumes")
    require(isinstance(mounts, list) and len(mounts) == len(targets))
    results = {}
    for mount in mounts:
        require(set(mount) <= {"type", "source", "target", "read_only", "bind"}
                and mount.get("type") == "bind" and mount.get("read_only", False) is False
                and mount.get("bind") in ({}, {"create_host_path": False})
                and mount.get("target") in targets and mount["target"] not in results)
        results[mount["target"]] = safe_path(mount.get("source"))
    independent_paths(*results.values())
    return results


def isolation(service, maintenance=False):
    require(set(service) <= (MAINTENANCE_KEYS if maintenance else RUNTIME_KEYS)
            and service.get("user") == "10001:10001" and service.get("init") is True
            and service.get("read_only") is True and service.get("cap_drop") == ["ALL"]
            and service.get("security_opt") in (["no-new-privileges:true"], ["no-new-privileges=true"])
            and service.get("tmpfs") == ["/tmp:rw,noexec,nosuid,nodev,size=64m"]
            and service.get("stop_grace_period") in ("1m0s", "60s"))
    if maintenance:
        require(service.get("restart") == "no" and service.get("network_mode") == "none"
                and service.get("pull_policy") == "never" and service.get("logging") == {"driver": "none"}
                and service.get("healthcheck") == {"disable": True})
    else:
        require(service.get("command") is None and service.get("entrypoint") is None and service.get("restart") == "unless-stopped"
                and service.get("logging") == {"driver": "json-file", "options": {"max-size": "10m", "max-file": "5"}}
                and service.get("healthcheck", {}).get("test") == ["CMD", "node", "/app/docker/local-healthcheck.mjs"]
                and int(service.get("mem_limit", 0)) > 0 and float(service.get("cpus", 0)) > 0)


def exact_proxy(value):
    require(isinstance(value, str) and len(value) <= 512)
    peers = value.split(",")
    require(1 <= len(peers) <= 16)
    seen = set()
    for peer in peers:
        peer = peer.strip()
        require("%" not in peer)
        # Only exact addresses, or a full-length single-address prefix.
        address = ipaddress.ip_network(peer, strict=True)
        require(address.prefixlen == address.max_prefixlen and not address.network_address.is_unspecified
                and address not in seen)
        seen.add(address)


def validate(model, image, mode, *, initializer=None):
    require(mode in {"base", "secrets", "traefik", "traefik-arr", "maintenance"} and re.fullmatch(RUNTIME, image) is not None)
    require(set(model) <= {"name", "services", "networks", "secrets", "x-isolated"})
    require(isinstance(model.get("name"), str) and model["name"])
    default_network = model.get("networks", {}).get("default", {})
    require(set(default_network) <= {"name", "ipam"}
            and default_network.get("name") == model["name"] + "_default"
            and default_network.get("ipam", {}) == {})
    require(set(model.get("services", {})) == ({"arrpilot", "operator", "first-run"} if mode == "maintenance" else {"arrpilot"}))
    service = model["services"]["arrpilot"]
    isolation(service)
    require(service.get("image") == image)
    env = service.get("environment", {})
    file_mode = mode in {"secrets", "traefik", "traefik-arr"}
    require(set(env) == ENV | ({"ARRPILOT_ENCRYPTION_KEY_FILE", "ARRPILOT_SESSION_SECRET_FILE"} if file_mode else set()))
    expected = {"NODE_ENV": "production", "ARRPILOT_RUNTIME_MODE": "production", "ARRPILOT_BIND_IP": "127.0.0.1",
                "ARRPILOT_PORT": "8080", "ARRPILOT_DATA_PATH": "/app/data", "ARRPILOT_BACKUP_PATH": "/app/backups",
                "ARRPILOT_METRICS_ENABLED": "false"}
    require(all(env.get(key) == value for key, value in expected.items()))
    origin = env.get("ARRPILOT_PUBLIC_URL")
    require(isinstance(origin, str) and re.fullmatch(r"https://[a-z0-9.-]+(?::[1-9][0-9]{0,4})?", origin) is not None)
    parsed = urlsplit(origin)
    require(parsed.hostname and "." in parsed.hostname and not parsed.hostname.endswith(".")
            and parsed.port != 443 and not parsed.hostname.endswith((".test", ".invalid", ".localhost")))
    exact_proxy(env.get("ARRPILOT_TRUST_PROXY"))
    paths = bindings(service, {"/app/data", "/app/backups"})
    if file_mode:
        require(env["ARRPILOT_ENCRYPTION_KEY"] == env["ARRPILOT_SESSION_SECRET"] == ""
                and env["ARRPILOT_ENCRYPTION_KEY_FILE"] == "/run/secrets/encryption_key"
                and env["ARRPILOT_SESSION_SECRET_FILE"] == "/run/secrets/session_secret")
        secrets = model.get("secrets", {})
        require(set(secrets) == SECRET_FILES and len(service.get("secrets", [])) == 2)
        require({item.get("source") for item in service["secrets"]} == SECRET_FILES)
        for item in service["secrets"]:
            require(set(item) <= {"source", "target"} and item.get("target", item["source"]) in (item["source"], "/run/secrets/" + item["source"]))
        secret_paths = []
        for item in secrets.values():
            require(set(item) <= {"name", "file"})
            secret_paths.append(safe_path(item.get("file")))
        independent_paths(*paths.values(), *secret_paths)
    else:
        require(not model.get("secrets") and not service.get("secrets"))
        # Review without collecting or echoing any secret values.
        require(all(isinstance(env[key], str) for key in ("ARRPILOT_ENCRYPTION_KEY", "ARRPILOT_SESSION_SECRET")))
    if mode in {"traefik", "traefik-arr"}:
        names = {"default", "proxy"} | ({"arr_private"} if mode == "traefik-arr" else set())
        require(not service.get("ports") and set(service.get("networks", {})) == names)
        require(set(model.get("networks", {})) == names)
        net = model["networks"]["proxy"]
        require(set(net) <= {"external", "name", "ipam"} and net.get("ipam", {}) == {} and net.get("external") is True and isinstance(net.get("name"), str) and net["name"])
        if mode == "traefik-arr":
            arr = model["networks"]["arr_private"]
            require(set(arr) <= {"external", "name", "ipam"} and arr.get("ipam", {}) == {} and arr.get("external") is True
                    and isinstance(arr.get("name"), str) and arr["name"] and arr["name"] != net["name"])
        labels = service.get("labels", {})
        require(labels.get("traefik.enable") == "true" and labels.get("traefik.docker.network") == net["name"]
                and labels.get("traefik.http.routers.arrpilot.rule") == f"Host(`{parsed.hostname}`)"
                and labels.get("traefik.http.routers.arrpilot.entrypoints") == "websecure"
                and labels.get("traefik.http.routers.arrpilot.tls") == "true"
                and labels.get("traefik.http.services.arrpilot.loadbalancer.server.port") == "8080")
    else:
        require(not service.get("labels") and set(service.get("networks", {})) <= {"default"}
                and set(model.get("networks", {})) <= {"default"})
        ports = service.get("ports", [])
        require(len(ports) == 1)
        port = ports[0]
        require(set(port) <= {"host_ip", "mode", "target", "published", "protocol"} and port.get("host_ip") == "127.0.0.1"
                and port.get("target") == 8080 and port.get("protocol", "tcp") == "tcp"
                and port.get("mode", "ingress") in ("host", "ingress")
                and 1 <= int(port["published"]) <= 65535)
    if mode == "maintenance":
        require(isinstance(initializer, str) and re.fullmatch(INITIALIZER, initializer) is not None and initializer != image)
        first = model["services"]["first-run"]
        operator = model["services"]["operator"]
        isolation(first, True)
        isolation(operator, True)
        require(first.get("image") == initializer and first.get("profiles") == ["maintenance"]
                and not first.get("entrypoint") and not first.get("command"))
        require(env.get("ARRPILOT_DEFAULT_LANGUAGE") in {"fr", "en"}
                and isinstance(env.get("TZ"), str)
                and re.fullmatch(r"[A-Za-z][A-Za-z0-9_+/-]{0,127}", env["TZ"]) is not None
                and first.get("environment") == {"ARRPILOT_DEFAULT_LANGUAGE": env["ARRPILOT_DEFAULT_LANGUAGE"], "TZ": env["TZ"]})
        require(operator.get("image") == image and operator.get("profiles") == ["operator"]
                and operator.get("entrypoint") == ["node", "/app/apps/server/dist/local-admin.js"]
                and operator.get("command") == ["--help"]
                and operator.get("environment") == {"ARRPILOT_DATABASE_FILE": "/app/data/arrpilot.sqlite"})
        require(bindings(first, {"/var/lib/arrpilot/data"})["/var/lib/arrpilot/data"] == paths["/app/data"]
                and bindings(operator, {"/app/data", "/app/backups"}) == paths)
    return {"status": "candidate-compose-shape-verified", "mode": mode, "releaseReady": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    parser.add_argument("image")
    parser.add_argument("mode", choices=["base", "secrets", "traefik", "traefik-arr", "maintenance"])
    parser.add_argument("--initializer")
    args = parser.parse_args()
    try:
        require(args.config.is_file() and not args.config.is_symlink() and args.config.stat().st_size <= LIMIT)
        with args.config.open("rb") as stream:
            raw = stream.read(LIMIT + 1)
        require(len(raw) <= LIMIT)
        model = json.loads(raw, object_pairs_hook=pairs_without_duplicates)
        print(json.dumps(validate(model, args.image, args.mode, initializer=args.initializer)))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError):
        parser.exit(2, "Candidate Compose rejected; no deployment performed.\n")

if __name__ == "__main__":
    main()
