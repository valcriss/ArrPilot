import copy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]


def module(name, relative):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


review = module("production_review", "docker/production/verify-compose.py")
builder = module("deployment_kit", "docker/production/build-deployment-kit.py")
legacy = module("legacy_kit", "docker/build-private-read-kit.py")
RUNTIME = "ghcr.io/valcriss/arrpilot-candidate@sha256:" + "a" * 64
INIT = "ghcr.io/valcriss/arrpilot-initializer-candidate@sha256:" + "b" * 64


def mount(source, target):
    return {"type": "bind", "source": source, "target": target, "bind": {"create_host_path": False}}


def model():
    env = {"NODE_ENV": "production", "TZ": "Europe/Paris", "ARRPILOT_RUNTIME_MODE": "production",
           "ARRPILOT_PUBLIC_URL": "https://arrpilot.example.com", "ARRPILOT_BIND_IP": "127.0.0.1",
           "ARRPILOT_PORT": "8080", "ARRPILOT_TRUST_PROXY": "192.0.2.10", "ARRPILOT_DEFAULT_LANGUAGE": "fr",
           "ARRPILOT_ENCRYPTION_KEY": "", "ARRPILOT_SESSION_SECRET": "", "ARRPILOT_DATA_PATH": "/app/data",
           "ARRPILOT_BACKUP_PATH": "/app/backups", "ARRPILOT_LOG_LEVEL": "info", "ARRPILOT_METRICS_ENABLED": "false"}
    service = {"image": RUNTIME, "user": "10001:10001", "init": True, "read_only": True, "cap_drop": ["ALL"],
               "security_opt": ["no-new-privileges:true"], "tmpfs": ["/tmp:rw,noexec,nosuid,nodev,size=64m"],
               "stop_grace_period": "1m0s", "restart": "unless-stopped", "environment": env,
               "mem_limit": "536870912", "cpus": 2.0,
               "logging": {"driver": "json-file", "options": {"max-size": "10m", "max-file": "5"}},
               "healthcheck": {"test": ["CMD", "node", "/app/docker/local-healthcheck.mjs"]},
               "volumes": [mount("/fixture/data", "/app/data"), mount("/fixture/backups", "/app/backups")],
               "networks": {"default": None}, "ports": [{"host_ip": "127.0.0.1", "target": 8080, "published": "18080", "protocol": "tcp", "mode": "ingress"}]}
    return {"name": "arrpilot", "services": {"arrpilot": service}, "networks": {"default": {"name": "arrpilot_default"}}}


def with_secrets(value):
    service = value["services"]["arrpilot"]
    service["environment"].update(ARRPILOT_ENCRYPTION_KEY_FILE="/run/secrets/encryption_key", ARRPILOT_SESSION_SECRET_FILE="/run/secrets/session_secret")
    service["secrets"] = [{"source": key} for key in sorted(review.SECRET_FILES)]
    value["secrets"] = {key: {"file": "/fixture/private/" + key} for key in review.SECRET_FILES}
    return value


def with_traefik(value):
    value = with_secrets(value)
    service = value["services"]["arrpilot"]
    del service["ports"]
    service["networks"]["proxy"] = None
    value["networks"]["proxy"] = {"external": True, "name": "dedicated"}
    service["labels"] = {"traefik.enable": "true", "traefik.docker.network": "dedicated",
                         "traefik.http.routers.arrpilot.rule": "Host(`arrpilot.example.com`)",
                         "traefik.http.routers.arrpilot.entrypoints": "websecure",
                         "traefik.http.routers.arrpilot.tls": "true",
                         "traefik.http.services.arrpilot.loadbalancer.server.port": "8080"}
    return value


def with_private_arr(value):
    value = with_traefik(value)
    value["services"]["arrpilot"]["networks"]["arr_private"] = None
    value["networks"]["arr_private"] = {"external": True, "name": "dedicated-arr"}
    return value


def with_maintenance(value):
    app = value["services"]["arrpilot"]
    common = {key: copy.deepcopy(app[key]) for key in ("user", "init", "read_only", "cap_drop", "security_opt", "tmpfs", "stop_grace_period")}
    common.update(pull_policy="never", network_mode="none", restart="no", healthcheck={"disable": True}, logging={"driver": "none"})
    value["services"]["first-run"] = {**common, "image": INIT, "profiles": ["maintenance"], "environment": {key: app["environment"][key] for key in ("ARRPILOT_DEFAULT_LANGUAGE", "TZ")}, "volumes": [mount("/fixture/data", "/var/lib/arrpilot/data")]}
    value["services"]["operator"] = {**common, "image": RUNTIME, "profiles": ["operator"],
                                    "entrypoint": ["node", "/app/apps/server/dist/local-admin.js"], "command": ["--help"],
                                    "environment": {"ARRPILOT_DATABASE_FILE": "/app/data/arrpilot.sqlite"}, "volumes": copy.deepcopy(app["volumes"])}
    return value


class Review(unittest.TestCase):
    def test_all_shapes_are_only_candidate_evidence(self):
        for mode, value in (("base", model()), ("secrets", with_secrets(model())), ("traefik", with_traefik(model())), ("traefik-arr", with_private_arr(model())), ("maintenance", with_maintenance(model()))):
            with self.subTest(mode=mode):
                self.assertFalse(review.validate(value, RUNTIME, mode, initializer=INIT)["releaseReady"])

    def test_refuses_untrusted_runtime_configuration(self):
        changes = [lambda s: s.update(build="."), lambda s: s.update(privileged=True),
                   lambda s: s.update(image=RUNTIME.rsplit("@", 1)[0] + ":latest"),
                   lambda s: s["ports"][0].update(host_ip="0.0.0.0"),
                   lambda s: s["environment"].update(ARRPILOT_PORT="18080"),
                   lambda s: s["environment"].update(ARRPILOT_TRUST_PROXY="192.0.2.0/24"),
                   lambda s: s["environment"].update(ARRPILOT_PRODUCTION_MCP="1"),
                   lambda s: s["volumes"][1].update(source="/fixture/data/backups"),
                   lambda s: s["volumes"][0].update(bind={"create_host_path": True})]
        for change in changes:
            value = model()
            change(value["services"]["arrpilot"])
            with self.assertRaises(ValueError):
                review.validate(value, RUNTIME, "base")

    def test_refuses_secret_aliases_published_proxy_and_wrong_maintenance_data(self):
        value = with_secrets(model())
        value["secrets"]["encryption_key"]["file"] = "/fixture/data/private"
        with self.assertRaises(ValueError):
            review.validate(value, RUNTIME, "secrets")
        value = with_traefik(model())
        value["services"]["arrpilot"]["ports"] = model()["services"]["arrpilot"]["ports"]
        with self.assertRaises(ValueError):
            review.validate(value, RUNTIME, "traefik")
        value = with_private_arr(model())
        value["networks"]["arr_private"]["name"] = value["networks"]["proxy"]["name"]
        with self.assertRaises(ValueError):
            review.validate(value, RUNTIME, "traefik-arr")
        value = with_maintenance(model())
        value["services"]["first-run"]["volumes"][0]["source"] = "/wrong/data"
        with self.assertRaises(ValueError):
            review.validate(value, RUNTIME, "maintenance", initializer=INIT)

    def test_maintenance_initial_preferences_must_match_runtime_and_are_the_only_env(self):
        for update in ({"TZ": "UTC"}, {"ARRPILOT_DEFAULT_LANGUAGE": "en"}, {"UNEXPECTED": "value"}):
            value = with_maintenance(model())
            value["services"]["first-run"]["environment"].update(update)
            with self.assertRaises(ValueError):
                review.validate(value, RUNTIME, "maintenance", initializer=INIT)
        value = with_maintenance(model())
        for name in ("arrpilot", "first-run"):
            value["services"][name]["environment"].update(ARRPILOT_DEFAULT_LANGUAGE="en", TZ="UTC")
        self.assertFalse(review.validate(value, RUNTIME, "maintenance", initializer=INIT)["releaseReady"])


class Archive(unittest.TestCase):
    def test_exact_committed_input_and_no_local_data(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            def git(*args):
                return subprocess.check_output(["git", "-C", work, *args], stderr=subprocess.DEVNULL, timeout=5).decode().strip()
            git("init", "-q")
            for path in builder.FILES:
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((ROOT / path).read_bytes())
            git("add", ".")
            git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "commit", "-qm", "fixture")
            rev = git("rev-parse", "HEAD")
            (root / ".env").write_text("unrelated-secret")
            (root / "docker-compose.yml").write_text("working-tree replacement")
            payload = builder.build(rev, RUNTIME, INIT, root=root)
            self.assertEqual(payload, builder.build(rev, RUNTIME, INIT, root=root))
            with ZipFile(io.BytesIO(payload)) as archive:
                self.assertEqual(set(archive.namelist()), {*builder.FILES, "REVISION", "SHA256SUMS"})
                self.assertNotIn(b"working-tree replacement", archive.read("docker-compose.yml"))
                self.assertIn(f"ARRPILOT_IMAGE={RUNTIME}".encode(), archive.read(".env.example"))
                self.assertIn(f"ARRPILOT_INIT_IMAGE={INIT}".encode(), archive.read(".env.example"))
                self.assertNotIn(b"unrelated-secret", payload)
                for line in archive.read("SHA256SUMS").decode().splitlines():
                    digest, path = line.split("  ", 1)
                    self.assertEqual(hashlib.sha256(archive.read(path)).hexdigest(), digest)
            with self.assertRaises(ValueError):
                builder.build(rev, RUNTIME + ":latest", INIT, root=root)

    def test_workflow_bundles_only_the_verified_exact_receipt(self):
        workflow = (ROOT / ".github/workflows/candidate.yml").read_text().split("\n  deployment-config:\n", 1)[1]
        self.assertIn("needs: [verify, publish, verified]", workflow)
        self.assertIn("isolated-candidate-verified-${{ needs.verified.outputs.verification_attempt }}", workflow)
        script = textwrap.dedent(workflow.split("        run: |\n", 1)[1].split("\n      - uses:", 1)[0])
        with tempfile.TemporaryDirectory() as work:
            root = Path(work) / "repo"
            root.mkdir()
            output = Path(work) / "deployment-config"
            output.mkdir()
            def git(*args):
                return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.DEVNULL, timeout=5).decode().strip()
            git("init", "-q")
            for path in (*builder.FILES, "docker/production/build-deployment-kit.py"):
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((ROOT / path).read_bytes())
            git("add", ".")
            git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "commit", "-qm", "fixture")
            revision = git("rev-parse", "HEAD")
            env = {**os.environ, "RUNNER_TEMP": work, "REVISION": revision, "GITHUB_RUN_ID": "42",
                   "RUNTIME_DIGEST": RUNTIME.split("@", 1)[1], "INIT_DIGEST": INIT.split("@", 1)[1]}
            note = {"schema": 1, "revision": revision, "runId": "42", "runtimeDigest": env["RUNTIME_DIGEST"],
                    "initializerDigest": env["INIT_DIGEST"], "status": "isolated-candidate-verified", "releaseReady": False,
                    "verified": {"anonymousPull": True, "attestations": True, "isolatedCompose": True,
                                 "productionReady": False, "publicIngress": False, "userLogin": False,
                                 "nativePlatforms": ["linux/amd64", "linux/arm64"]}}
            receipt = output / "candidate-verified.json"
            for mismatch in ({"revision": "b" * 40}, {"runId": "43"}, {"releaseReady": True}, {"runtimeDigest": env["INIT_DIGEST"]}):
                receipt.write_text(json.dumps({**note, **mismatch}))
                failed = subprocess.run(["bash", "-c", script], cwd=root, env=env, capture_output=True, timeout=10)
                self.assertNotEqual(failed.returncode, 0)
                self.assertFalse((output / "arrpilot-deployment.zip").exists())
            receipt.write_text(json.dumps(note))
            accepted = subprocess.run(["bash", "-c", script], cwd=root, env=env, capture_output=True, timeout=10)
            self.assertEqual(accepted.returncode, 0, accepted.stderr)
            self.assertTrue((output / "arrpilot-deployment.zip").is_file())
            self.assertTrue((output / "SHA256SUMS").is_file())

    def test_historical_rehearsal_never_packages_new_root(self):
        # The parent is the last tracked tree with the isolated root files.
        previous = subprocess.check_output(["git", "-C", str(ROOT), "rev-parse", "HEAD"], text=True).strip()
        original = legacy.build(previous, from_git=True)
        with ZipFile(io.BytesIO(original)) as archive:
            self.assertTrue(archive.read("docker-compose.yml").startswith(b"# Installation rehearsal only."))
            self.assertTrue(archive.read(".env.example").startswith(b"# Isolated test installation."))
        current = legacy.build("a" * 40)
        with ZipFile(io.BytesIO(current)) as archive:
            self.assertEqual(archive.read("docker-compose.yml"), (ROOT / "docker/installation-rehearsal.compose.yml").read_bytes())


if __name__ == "__main__":
    unittest.main()
