"""Contract checks for the loopback-only candidate Web service profiles."""
import copy
import importlib.util
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "candidate_web_compose",
    ROOT / "docker/recette/verify-private-web-compose.py",
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
DIGEST = "sha256:" + "a" * 64
INITIALIZER = "sha256:" + "b" * 64
KEY = "/fixture/private/installation.key"
APPROVAL = "/fixture/private/approval.json"


def mount(source, target):
    return {"type": "bind", "source": source, "target": target,
            "read_only": True, "bind": {"create_host_path": False}}


def document(active=False):
    service = {
        "image": "ghcr.io/valcriss/arrpilot-candidate@" + DIGEST,
        "profiles": ["private-web-service"],
        "network_mode": "host",
        "pull_policy": "never",
        "restart": "no",
        "user": "10001:10001",
        "init": True,
        "read_only": True,
        "cap_drop": ["ALL"],
        "security_opt": ["no-new-privileges:true"],
        "tmpfs": ["/tmp:rw,noexec,nosuid,nodev,size=64m"],
        "logging": {"driver": "none"},
        "stop_grace_period": "1m0s",
        "entrypoint": ["node", "/app/apps/server/dist/local-admin.js"],
        "command": ["private-service-serve"],
        "environment": {
            "ARRPILOT_DATABASE_FILE": "/var/lib/arrpilot/data/arrpilot.sqlite",
            "ARRPILOT_ENCRYPTION_KEY_FILE": "/run/arrpilot/installation.key",
            "ARRPILOT_PORT": "18080",
            "ARRPILOT_PRIVATE_SERVICE_MODE": "setup",
        },
        "volumes": [
            {"type": "volume", "source": "installation-data", "target": "/var/lib/arrpilot"},
            mount(KEY, "/run/arrpilot/installation.key"),
        ],
        "healthcheck": {"test": ["CMD", "node", "/app/docker/local-healthcheck.mjs"],
                        "interval": "10s", "timeout": "3s", "start_period": "15s", "retries": 3},
    }
    if active:
        service["environment"]["ARRPILOT_PRIVATE_SERVICE_MODE"] = "active"
        service["environment"]["ARRPILOT_PRIVATE_ARR_APPROVAL_FILE"] = "/run/arrpilot/approval.json"
        service["volumes"].append(mount(APPROVAL, "/run/arrpilot/approval.json"))
    common = {
        "network_mode": "none", "pull_policy": "always", "user": "10001:10001",
        "init": True, "read_only": True, "cap_drop": ["ALL"],
        "security_opt": ["no-new-privileges:true"],
        "tmpfs": ["/tmp:rw,noexec,nosuid,nodev,size=64m"],
        "stop_grace_period": "1m0s",
        "logging": {"driver": "json-file", "options": {"max-size": "10m", "max-file": "5"}},
        "volumes": [{"type": "volume", "source": "installation-data", "target": "/var/lib/arrpilot"}],
    }
    return {
        "name": "arrpilot-recette",
        "volumes": {"installation-data": {"name": "arrpilot-recette_installation-data"}},
        "services": {
            "first-run": {**common, "image": "ghcr.io/valcriss/arrpilot-initializer-candidate@" + INITIALIZER, "restart": "no"},
            "server": {**common, "image": "ghcr.io/valcriss/arrpilot-candidate@" + DIGEST, "restart": "unless-stopped",
                       "environment": {"ARRPILOT_DATABASE_FILE": "/var/lib/arrpilot/data/arrpilot.sqlite", "ARRPILOT_PORT": "8080"},
                       "depends_on": {"first-run": {"condition": "service_completed_successfully", "required": True}},
                       "healthcheck": {"test": ["CMD", "node", "/app/docker/local-healthcheck.mjs"]}},
            "private-web-service": service,
        },
    }


def raw_document(active=False):
    cfg = document(active)
    mounts = cfg["services"]["private-web-service"]["volumes"]
    mounts[1]["source"] = "${ARRPILOT_PRIVATE_WEB_KEY_FILE:?Set the absolute private installation key file}"
    if active:
        mounts[2]["source"] = "${ARRPILOT_PRIVATE_WEB_APPROVAL_FILE:?Set the absolute private source approval file}"
    return cfg


class PrivateCandidateWebComposeTests(unittest.TestCase):
    def assert_review(self, config, valid, approval=None, raw=None):
        self.assertEqual(module.review(config, DIGEST, INITIALIZER, "18080", KEY, approval,
                                       raw_config=raw if raw is not None else raw_document(bool(approval))), valid)

    def test_normalized_omission_is_not_enough_on_compose_v2_or_v5(self):
        for normalized in ({}, {"create_host_path": False}):
            cfg = document()
            cfg["services"]["private-web-service"]["volumes"][1]["bind"] = normalized
            self.assert_review(cfg, True)
            for raw_flag in ({}, {"create_host_path": True}, {"create_host_path": 0}):
                raw = raw_document()
                raw["services"]["private-web-service"]["volumes"][1]["bind"] = raw_flag
                self.assert_review(cfg, False, raw=raw)
            self.assertFalse(module.review(cfg, DIGEST, INITIALIZER, "18080", KEY))
        raw = raw_document(True)
        raw["services"]["private-web-service"]["volumes"][2]["bind"] = {}
        self.assert_review(document(True), False, APPROVAL, raw=raw)

    def test_raw_bind_sources_explicitly_forbid_host_path_creation(self):
        for name in ("private-web-service.compose.yaml", "private-web-active.compose.yaml"):
            text = (ROOT / "docker/recette" / name).read_text()
            self.assertIn("create_host_path: false", text)
            self.assertNotIn("create_host_path: true", text)
        cfg = document()
        cfg["services"]["private-web-service"]["volumes"][1]["bind"] = {}
        self.assert_review(cfg, True)

    def test_setup_and_active_configuration_are_distinct(self):
        self.assert_review(document(), True)
        self.assert_review(document(True), True, APPROVAL)
        self.assert_review(document(True), False)
        self.assert_review(document(), False, APPROVAL)

    def test_no_public_ports_extra_networks_mounts_or_automatic_start(self):
        cases = {
            "ports": [{"host_ip": "0.0.0.0", "target": 8080, "published": "8080"}],
            "network_mode": "bridge",
            "networks": ["outside"],
            "privileged": True,
            "cap_add": ["NET_ADMIN"],
            "profiles": [],
            "restart": "always",
            "labels": {"traefik.enable": "true"},
            "depends_on": {"server": {"condition": "service_started"}},
            "build": {"context": "."},
            "logging": {"driver": "json-file"},
            "group_add": ["0"],
            "userns_mode": "host",
            "entrypoint": ["sh", "-c"],
        }
        for field, value in cases.items():
            with self.subTest(field=field):
                cfg = document()
                cfg["services"]["private-web-service"][field] = value
                self.assert_review(cfg, False)

    def test_all_monitors_public_settings_and_raw_secret_are_rejected(self):
        for key in ("ARRPILOT_PUBLIC_URL", "ARRPILOT_ENCRYPTION_KEY",
                    "ARRPILOT_ACTIVE_LOCAL_SOURCES", "ARRPILOT_MONITORING_AUTOMATION",
                    "ARRPILOT_PRIVATE_MCP_ACCOUNT", "ARRPILOT_NOTIFICATION_DELIVERY"):
            with self.subTest(key=key):
                cfg = document(True)
                cfg["services"]["private-web-service"]["environment"][key] = "1"
                self.assert_review(cfg, False, APPROVAL)

    def test_mount_is_explicit_private_and_not_created(self):
        cases = [{"read_only": False}, {"source": "/other.key"},
                 {"bind": {"create_host_path": True}},
                 {"target": "/var/run/docker.sock"}]
        for update in cases:
            with self.subTest(update=update):
                cfg = document()
                cfg["services"]["private-web-service"]["volumes"][1].update(update)
                self.assert_review(cfg, False)
        cfg = document()
        cfg["services"]["private-web-service"]["volumes"].append(
            mount("/var/run/docker.sock", "/var/run/docker.sock"))
        self.assert_review(cfg, False)
        cfg = document(True)
        cfg["services"]["private-web-service"]["volumes"].append(
            copy.deepcopy(cfg["services"]["private-web-service"]["volumes"][2]))
        self.assert_review(cfg, False, APPROVAL)

    def test_base_stack_stays_isolated_with_exact_candidate_digest(self):
        cfg = document()
        cfg["services"]["server"]["network_mode"] = "host"
        self.assert_review(cfg, False)
        cfg = document()
        cfg["services"]["first-run"]["image"] = "ghcr.io/valcriss/arrpilot-initializer-candidate@" + DIGEST
        self.assert_review(cfg, False)
        cfg = document()
        cfg["volumes"]["installation-data"]["external"] = True
        self.assert_review(cfg, False)

        for image in ("ghcr.io/valcriss/arrpilot-candidate:latest",
                      "ghcr.io/other/candidate@" + DIGEST):
            cfg = document()
            cfg["services"]["private-web-service"]["image"] = image
            self.assert_review(cfg, False)
        cfg = document()
        cfg["services"]["private-web-service"]["healthcheck"]["disable"] = True
        self.assert_review(cfg, False)

    def test_relative_paths_and_noncanonical_ports_are_rejected(self):
        for key in ("relative.key", "//fixture/key", "/", "/fixture/../secret", "/fixture/key "):
            self.assertFalse(module.review(document(), DIGEST, INITIALIZER, "18080", key, raw_config=raw_document()))
        for port in ("0", "01024", "1023", "65536", "18080.0", "1:8080"):
            self.assertFalse(module.review(document(), DIGEST, INITIALIZER, port, KEY, raw_config=raw_document()))
        self.assertFalse(module.review(document(True), DIGEST, INITIALIZER, "18080", KEY, KEY, raw_config=raw_document(True)))


# Shell lifecycle contract only: no Docker daemon, actual network or sudo call.
# The same script will be exercised against real native images in protected CI.
NATIVE_HARNESS = r"""
import json, os, pathlib, runpy, sys
command = pathlib.Path(sys.argv[0]).name
args = sys.argv[1:]
state_path = pathlib.Path(os.environ["NATIVE_FIXTURE_STATE"])
log = pathlib.Path(os.environ["NATIVE_FIXTURE_LOG"])
with log.open("a") as out:
    out.write(command + " " + json.dumps(args) + "\n")
state = json.loads(state_path.read_text()) if state_path.exists() else {}
def save():
    state_path.write_text(json.dumps(state))
def fail():
    sys.exit(7)
runtime = "sha256:" + "1" * 64
initializer = "sha256:" + "2" * 64
if command == "sudo":
    if args[:2] != ["-n", "chown"]:
        fail()
elif command == "ss":
    if state.get("running"):
        address = "0.0.0.0" if os.environ.get("NATIVE_FIXTURE_WILDCARD") == "1" else "127.0.0.1"
        print(f'LISTEN 0 511 {address}:{os.environ["ARRPILOT_PRIVATE_WEB_PORT"]} 0.0.0.0:*')
elif command == "curl":
    url = args[-1]
    if not url.startswith("http://127.0.0.1:"):
        fail()
    if "--write-out" not in args:
        print('{"status":"ok"}')
    elif "-H" in args:
        print("403")
    elif url.endswith("/api/v1/demo/instance-drafts"):
        print("401")
    elif url.endswith("/"):
        print("303")
    else:
        fail()
elif command == "docker":
    if args[:2] == ["context", "show"]:
        print("default")
    elif args[:2] == ["context", "inspect"]:
        print("unix:///var/run/docker.sock")
    elif args[:2] == ["image", "inspect"]:
        print(initializer if args[-1].endswith("init") else runtime)
    elif args[0] == "ps" or args[:2] == ["volume", "ls"]:
        pass
    elif args[0] == "inspect":
        fmt = args[args.index("--format") + 1]
        if ".HostConfig.NetworkMode" in fmt:
            print(runtime + ":host:true:0:false:none:no:10001:10001")
        elif "/var/lib/arrpilot" in fmt:
            print(state["project"] + "_installation-data")
        elif "/run/arrpilot/installation.key" in fmt:
            print("bind:false")
        elif ".State.Health.Status" in fmt:
            print("healthy")
        elif ".State.ExitCode" in fmt:
            print("0:false")
        else:
            fail()
    elif args[0] == "compose":
        if "-p" in args:
            state["project"] = args[args.index("-p") + 1]
        if "config" in args:
            fixtures = runpy.run_path(os.environ["NATIVE_FIXTURE_TEST"])
            if "--no-interpolate" in args:
                d = fixtures["raw_document"]()
            else:
                d = fixtures["document"]()
                web = d["services"]["private-web-service"]
                web["environment"]["ARRPILOT_PORT"] = os.environ["ARRPILOT_PRIVATE_WEB_PORT"]
                web["volumes"][1]["source"] = os.environ["ARRPILOT_PRIVATE_WEB_KEY_FILE"]
            print(json.dumps(d))
        elif "run" in args:
            if "doctor" in args:
                print('{"database":"verified","administrator":"missing","secondFactor":"unchecked"}')
        elif "up" in args:
            if "--no-deps" not in args or "--pull" not in args:
                fail()
            state["running"] = True
        elif "ps" in args:
            print("fixture-web")
        elif "stop" in args or "down" in args:
            state["running"] = False
        else:
            fail()
        save()
    else:
        fail()
else:
    fail()
"""


class NativeServiceSmokeLifecycleTests(unittest.TestCase):
    def invoke(self, *, hosted=True, wildcard=False):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            bin_path = path / "bin"
            bin_path.mkdir()
            harness = bin_path / "fake"
            harness.write_text("#!/usr/bin/env python3\n" + NATIVE_HARNESS)
            harness.chmod(0o700)
            for name in ("docker", "curl", "ss", "sudo"):
                (bin_path / name).symlink_to(harness)
            env = {k: v for k, v in os.environ.items()
                   if not k.startswith(("DOCKER_", "COMPOSE_", "ARRPILOT_"))}
            state = path / "state.json"
            log = path / "calls.txt"
            env.update({
                "PATH": str(bin_path) + os.pathsep + os.environ["PATH"],
                "GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted" if hosted else "self-hosted",
                "RUNNER_OS": "Linux", "NATIVE_FIXTURE_WILDCARD": "1" if wildcard else "0",
                "NATIVE_FIXTURE_STATE": str(state), "NATIVE_FIXTURE_LOG": str(log),
                "NATIVE_FIXTURE_TEST": str(Path(__file__).resolve()),
            })
            run = subprocess.run(
                ["bash", str(ROOT / "tests/docker/private-web-service-native-smoke.sh"),
                 "arrpilot-local:fixture-runtime", "arrpilot-local:fixture-init"],
                env=env, capture_output=True, text=True, timeout=30,
            )
            calls = log.read_text() if log.exists() else ""
            return run, calls

    def test_self_hosted_runner_is_refused_before_any_docker_call(self):
        run, calls = self.invoke(hosted=False)
        self.assertNotEqual(run.returncode, 0)
        self.assertEqual(calls, "")

    def test_fixture_lifecycle_checks_host_auth_and_shutdown(self):
        run, calls = self.invoke()
        self.assertEqual(run.returncode, 0, run.stderr + run.stdout)
        self.assertIn('"Host: fixture.invalid"', calls)
        self.assertIn('"stop", "private-web-service"', calls)
        self.assertIn('"down", "-v", "--remove-orphans"', calls)
        self.assertIn("released the initialized volume", run.stdout)

    def test_wildcard_listener_refused_and_cleaned_before_http(self):
        run, calls = self.invoke(wildcard=True)
        self.assertNotEqual(run.returncode, 0)
        self.assertNotIn("curl ", calls)
        self.assertIn('"down", "-v", "--remove-orphans"', calls)


if __name__ == "__main__":
    unittest.main()
