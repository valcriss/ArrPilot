"""Offline-only guard for the manual candidate Web Compose profiles."""

import importlib.util
import json
from pathlib import Path, PurePosixPath
import re
import sys


DIGEST = re.compile(r"sha256:[0-9a-f]{64}", re.ASCII)
# Reuse the exact existing isolated-candidate guard for the unchanged base.
BASE_SPEC = importlib.util.spec_from_file_location(
    "isolated_candidate_compose", Path(__file__).with_name("verify-compose.py")
)
BASE = importlib.util.module_from_spec(BASE_SPEC)
BASE_SPEC.loader.exec_module(BASE)


def absolute_local(path):
    return (
        isinstance(path, str)
        and path.startswith("/")
        and not path.startswith("//")
        and "\x00" not in path
        and path == path.strip()
        and ".." not in PurePosixPath(path).parts
        and path != "/"
    )


def expected_mounts(key, approval):
    result = {
        "/var/lib/arrpilot": {"type": "volume", "source": "installation-data", "read_only": False},
        "/run/arrpilot/installation.key": {"type": "bind", "source": key, "read_only": True, "create_host_path": False},
    }
    if approval:
        result["/run/arrpilot/approval.json"] = {
            "type": "bind", "source": approval, "read_only": True, "create_host_path": False,
        }
    return result


def normalized_mounts(items):
    result = {}
    if not isinstance(items, list):
        return None
    for item in items:
        if not isinstance(item, dict):
            return None
        target = item.get("target")
        if not absolute_local(target) or target in result:
            return None
        entry = {"type": item.get("type"), "source": item.get("source"),
                 "read_only": item.get("read_only", False)}
        if entry["type"] == "bind":
            bind = item.get("bind", {})
            if not isinstance(bind, dict) or set(bind) - {"create_host_path"}:
                return None
            # Compose v2 can omit false and v5 can omit true. An omitted
            # value is only acceptable with the separately checked raw
            # explicit false. An explicit true is always rejected.
            entry["create_host_path"] = bind.get("create_host_path", False)
        elif entry["type"] == "volume":
            volume = item.get("volume", {})
            if not isinstance(volume, dict) or set(volume) - {"nocopy"} or volume.get("nocopy", False):
                return None
        else:
            return None
        result[target] = entry
    return result


def raw_bind_flags_valid(raw_config, approval):
    """The no-interpolate/no-normalize/no-path-resolution JSON must come
    from the same Compose files. Both v2 and v5 retain explicit booleans
    here, whereas normal JSON omits opposite values in the two versions.
    Never accept an absent or true create_host_path in the raw rendering.
    """
    if not isinstance(raw_config, dict) or raw_config.get("name") != "arrpilot-recette":
        return False
    services = raw_config.get("services")
    if not isinstance(services, dict):
        return False
    web = services.get("private-web-service")
    if not isinstance(web, dict):
        return False
    expected = [
        {"type": "volume", "source": "installation-data", "target": "/var/lib/arrpilot"},
        {"type": "bind",
         "source": "${ARRPILOT_PRIVATE_WEB_KEY_FILE:?Set the absolute private installation key file}",
         "target": "/run/arrpilot/installation.key", "read_only": True,
         "bind": {"create_host_path": False}},
    ]
    if approval:
        expected.append({
            "type": "bind",
            "source": "${ARRPILOT_PRIVATE_WEB_APPROVAL_FILE:?Set the absolute private source approval file}",
            "target": "/run/arrpilot/approval.json", "read_only": True,
            "bind": {"create_host_path": False},
        })
    mounts = web.get("volumes")
    if not isinstance(mounts, list) or len(mounts) != len(expected):
        return False
    if any(not isinstance(item, dict) for item in mounts):
        return False
    actual = {item.get("target"): item for item in mounts if isinstance(item.get("target"), str)}
    if len(actual) != len(expected):
        return False
    for wanted in expected:
        item = actual.get(wanted["target"])
        if item != wanted:
            return False
        # Python considers 0 == False; require a genuine JSON boolean.
        if wanted["type"] == "bind" and (item["bind"]["create_host_path"] is not False or item["read_only"] is not True):
            return False
    return True


def review(config, digest, initializer, port, key, approval=None, *, raw_config=None):
    if (
        not isinstance(config, dict)
        or not DIGEST.fullmatch(digest)
        or not DIGEST.fullmatch(initializer)
        or digest == initializer
        or not re.fullmatch(r"[1-9][0-9]{0,4}", port)
        or not 1024 <= int(port) <= 65535
        or not absolute_local(key)
        or (approval is not None and (not absolute_local(approval) or approval == key))
    ):
        return False
    if config.get("name") != "arrpilot-recette" or not raw_bind_flags_valid(raw_config, approval):
        return False
    services = config.get("services")
    if not isinstance(services, dict) or set(services) != {"first-run", "server", "private-web-service"}:
        return False
    # Do not let an overlay silently weaken the original isolated services or
    # switch to another image/volume, even if the private Web stanza is correct.
    try:
        BASE.validate({**config, "services": {
            name: services[name] for name in ("first-run", "server")
        }}, digest, initializer)
    except (ValueError, KeyError, TypeError, AttributeError):
        return False
    web = services["private-web-service"]
    allowed = {
        "profiles", "cap_drop", "command", "entrypoint", "environment",
        "healthcheck", "image", "init", "logging", "network_mode",
        "pull_policy", "read_only", "restart", "security_opt",
        "stop_grace_period", "tmpfs", "user", "volumes",
    }
    if not isinstance(web, dict) or set(web) - allowed:
        return False
    expected_env = {
        "ARRPILOT_DATABASE_FILE": "/var/lib/arrpilot/data/arrpilot.sqlite",
        "ARRPILOT_ENCRYPTION_KEY_FILE": "/run/arrpilot/installation.key",
        "ARRPILOT_PORT": port,
        "ARRPILOT_PRIVATE_SERVICE_MODE": "active" if approval else "setup",
    }
    if approval:
        expected_env["ARRPILOT_PRIVATE_ARR_APPROVAL_FILE"] = "/run/arrpilot/approval.json"
    health = web.get("healthcheck")
    if not isinstance(health, dict):
        return False
    return (
        web.get("image") == "ghcr.io/valcriss/arrpilot-candidate@" + digest
        and web.get("profiles") == ["private-web-service"]
        and web.get("network_mode") == "host"
        and web.get("pull_policy") == "never"
        and web.get("restart") == "no"
        and web.get("user") == "10001:10001"
        and web.get("init") is True
        and web.get("read_only") is True
        and web.get("cap_drop") == ["ALL"]
        and web.get("security_opt") == ["no-new-privileges:true"]
        and web.get("tmpfs") == ["/tmp:rw,noexec,nosuid,nodev,size=64m"]
        and web.get("stop_grace_period") in ("60s", "1m0s")
        and web.get("logging") == {"driver": "none"}
        and web.get("entrypoint") == ["node", "/app/apps/server/dist/local-admin.js"]
        and web.get("command") == ["private-service-serve"]
        and web.get("environment") == expected_env
        and health.get("test") == ["CMD", "node", "/app/docker/local-healthcheck.mjs"]
        and health.get("disable", False) is False
        and health.get("interval") == "10s"
        and health.get("timeout") == "3s"
        and health.get("start_period") == "15s"
        and health.get("retries") == 3
        and normalized_mounts(web.get("volumes")) == expected_mounts(key, approval)
    )


def main(args):
    if len(args) not in (7, 8) or args[0] != "--raw-config":
        return 2
    _, raw_source, source, digest, initializer, port, key, *approval = args
    try:
        if any(Path(p).stat().st_size > 128 * 1024 for p in (source, raw_source)):
            raise ValueError("Oversized Compose configuration")
        with open(source, encoding="utf-8") as handle:
            document = json.load(handle)
        with open(raw_source, encoding="utf-8") as handle:
            raw = json.load(handle)
        valid = review(document, digest, initializer, port, key,
                       approval[0] if approval else None, raw_config=raw)
    except (OSError, ValueError, TypeError):
        valid = False
    print(json.dumps({"status": "private-web-config-verified" if valid else "refused",
                      "started": False, "publicIngress": False, "releaseReady": False}))
    return 0 if valid else 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
