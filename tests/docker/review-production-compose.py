"""Review an offline host-proxy Compose candidate. Never start or pull an image."""

import argparse
import ipaddress
import json
from pathlib import Path, PurePosixPath
import re
from urllib.parse import urlsplit

LIMIT = 128 * 1024
DIGEST = r"sha256:[0-9a-f]{64}"
REPOSITORY = "ghcr.io/valcriss/arrpilot"
SECRET_TARGETS = {"encryption_key", "session_secret"}
SERVICE_KEYS = {
    "image", "user", "init", "read_only", "cap_drop", "security_opt", "ports",
    "volumes", "secrets", "environment", "restart", "stop_grace_period", "command", "entrypoint",
    "healthcheck", "tmpfs", "logging", "mem_limit", "cpus", "networks", "profiles", "pull_policy",
}
ENV_KEYS = {
    "NODE_ENV", "TZ", "ARRPILOT_PUBLIC_URL", "ARRPILOT_BIND_ADDRESS",
    "ARRPILOT_PORT", "ARRPILOT_DEFAULT_LANGUAGE", "ARRPILOT_TRUST_PROXY",
    "ARRPILOT_DATA_PATH", "ARRPILOT_BACKUP_PATH", "ARRPILOT_LOG_LEVEL",
    "ARRPILOT_METRICS_ENABLED", "ARRPILOT_ENCRYPTION_KEY_FILE",
    "ARRPILOT_SESSION_SECRET_FILE",
}


def object_without_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate key.")
        result[key] = value
    return result


def load(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected a regular file.")
    with path.open("rb") as stream:
        raw = stream.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("Compose candidate exceeds its size limit.")
    return json.loads(raw, object_pairs_hook=object_without_duplicate_keys)


def loopback_port(ports):
    if not isinstance(ports, list) or len(ports) != 1 or not isinstance(ports[0], dict):
        return False
    item = ports[0]
    published = item.get("published")
    return (set(item) <= {"mode", "host_ip", "target", "published", "protocol"}
            and item.get("host_ip") in ("127.0.0.1", "::1")
            and item.get("target") == 8080 and item.get("protocol", "tcp") == "tcp"
            and item.get("mode", "ingress") in ("ingress", "host")
            and isinstance(published, (str, int)) and type(published) is not bool
            and re.fullmatch(r"[1-9][0-9]{0,4}", str(published)) is not None
            and int(published) <= 65535)


def local_path(value):
    return (isinstance(value, str) and value.startswith("/") and not value.startswith("//")
            and value == value.strip() and not any(ord(ch) < 32 for ch in value)
            and ".." not in PurePosixPath(value).parts and PurePosixPath(value) != PurePosixPath("/"))


def persistent_paths(volumes, project):
    if not isinstance(volumes, list) or len(volumes) != 2:
        return False
    mounts = {}
    for item in volumes:
        if (not isinstance(item, dict)
                or set(item) - {"type", "source", "target", "bind", "read_only"}
                or item.get("type") != "bind" or item.get("read_only", False) is not False
                or item.get("bind", {}) != {"create_host_path": False}
                or not local_path(item.get("source")) or item.get("target") not in
                ("/app/data", "/app/backups")):
            return False
        mounts[item["target"]] = PurePosixPath(item["source"])
    if len(mounts) != 2:
        return False
    return mounts == {"/app/data": project / "data", "/app/backups": project / "backups"}


def declared_secrets(top, attached, env, project, project_name):
    if not (isinstance(top, dict) and set(top) == SECRET_TARGETS and isinstance(attached, list)
            and len(attached) == 2):
        return False
    if (env.get("ARRPILOT_ENCRYPTION_KEY_FILE") != "/run/secrets/encryption_key"
            or env.get("ARRPILOT_SESSION_SECRET_FILE") != "/run/secrets/session_secret"):
        return False
    for name, value in top.items():
        if (not isinstance(value, dict) or set(value) - {"file", "name"}
                or not local_path(value.get("file"))):
            return False
        if ("name" in value and value["name"] != f"{project_name}_{name}"
                or PurePosixPath(value["file"]) != project / "secrets" / name):
            return False
    return all(
        isinstance(item, dict) and item.get("source") in SECRET_TARGETS
        and set(item) <= {"source", "target"}
        and item.get("target", item["source"]) in (item["source"], "/run/secrets/" + item["source"])
        for item in attached
    ) and {item["source"] for item in attached} == SECRET_TARGETS


def https_origin(value):
    # Match the production preparation contract: canonical DNS origin only.
    if (not isinstance(value, str) or len(value) > 512
            or re.fullmatch(r"https://[a-z0-9.-]+(?::[1-9][0-9]{0,4})?", value) is None):
        return False
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError:
        return False
    host = parsed.hostname
    if not host or "." not in host or host.endswith(".localhost") or port == 443:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        labels = host.split(".")
        return (all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                    for label in labels)
                and not re.fullmatch(r"(?:[0-9]+|0x[0-9a-f]+)", labels[-1]))


def explicit_proxy(value):
    if not isinstance(value, str) or len(value) > 512 or value != value.strip() or "%" in value:
        return False
    fields = [part.strip() for part in value.split(",")]
    if not 1 <= len(fields) <= 16:
        return False
    networks = {4: [], 6: []}
    try:
        for field in fields:
            address, separator, prefix = field.partition("/")
            peer = ipaddress.ip_address(address)
            mapped = getattr(peer, "ipv4_mapped", None)
            if peer.is_unspecified or (mapped is not None and (separator or mapped.is_unspecified)):
                return False
            if separator and re.fullmatch(r"[1-9][0-9]{0,2}", prefix) is None:
                return False
            peer = mapped or peer
            network = ipaddress.ip_network(field if separator else str(peer), strict=True)
            if network in networks[network.version]:
                return False
            networks[network.version].append(network)
        return all(not any(network.prefixlen == 0 for network in ipaddress.collapse_addresses(family))
                   for family in networks.values())
    except ValueError:
        return False


def review(config, expected_digest, project):
    if not isinstance(expected_digest, str) or re.fullmatch(DIGEST, expected_digest) is None:
        raise ValueError("Expected an independently recorded digest.")
    services = config.get("services") if isinstance(config, dict) else None
    if not isinstance(services, dict) or set(services) != {"arrpilot"}:
        raise ValueError("Expected an isolated ArrPilot candidate document.")
    service = services["arrpilot"]
    if not isinstance(service, dict):
        raise ValueError("Expected a service object.")
    env = service.get("environment")
    env = env if isinstance(env, dict) else {}
    runtime = (env.get("NODE_ENV") == "production" and env.get("ARRPILOT_BIND_ADDRESS") == "0.0.0.0"
               and env.get("ARRPILOT_PORT") == "8080" and env.get("ARRPILOT_DATA_PATH") == "/app/data"
               and env.get("ARRPILOT_BACKUP_PATH") == "/app/backups")
    network = config.get("networks", {})
    valid_network = (isinstance(network, dict) and set(network) <= {"default"}
                     and all(isinstance(item, dict) and set(item) <= {"name", "ipam"}
                             and item.get("ipam", {}) == {} for item in network.values())
                     and service.get("networks", {}) in ({}, {"default": None}, {"default": {}}))
    checks = {
        "knownShape": (set(config) <= {"name", "services", "networks", "secrets"}
                       and set(service) <= SERVICE_KEYS and set(env) <= ENV_KEYS and valid_network
                       and service.get("command") is None and service.get("entrypoint") is None
                       and service.get("profiles", []) in ([], ["review-only"])
                       and service.get("pull_policy", "missing") in ("missing", "never")),
        "exactImage": service.get("image") == REPOSITORY + "@" + expected_digest,
        "sandbox": (service.get("user") == "10001:10001" and service.get("init") is True
                    and service.get("read_only") is True and service.get("cap_drop") == ["ALL"]
                    and service.get("security_opt") in (["no-new-privileges:true"], ["no-new-privileges=true"])),
        "loopback": loopback_port(service.get("ports")),
        "httpsAndProxyDeclared": (https_origin(env.get("ARRPILOT_PUBLIC_URL"))
                                 and explicit_proxy(env.get("ARRPILOT_TRUST_PROXY"))),
        "persistence": persistent_paths(service.get("volumes"), project),
        "keyFilesDeclared": declared_secrets(config.get("secrets"), service.get("secrets"), env, project, config.get("name")),
        "runtimeSettingsDeclared": runtime,
    }
    return {"status": "shape-checked" if all(checks.values()) else "needs-review",
            "checks": checks, "readiness": "not-assessed", "releaseReady": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("compose_json")
    parser.add_argument("expected_index_digest")
    args = parser.parse_args()
    try:
        project = PurePosixPath(Path(args.compose_json).absolute().parent)
        result = review(load(args.compose_json), args.expected_index_digest, project)
    except (OSError, ValueError, RecursionError, TypeError):
        parser.exit(2, "Production Compose candidate rejected. Check JSON shape and expected digest.\n")
    print(json.dumps(result, sort_keys=True))
    return 0 if result["status"] == "shape-checked" else 3


if __name__ == "__main__":
    raise SystemExit(main())
