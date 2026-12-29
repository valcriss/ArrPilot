import copy
import importlib.util
import json
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("review-production-compose.py")
SPEC = importlib.util.spec_from_file_location("review_production_compose", SCRIPT)
COMPOSE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(COMPOSE)
DIGEST = "sha256:" + "1" * 64
PROJECT = PurePosixPath("/fixture")


def fixture(root=PROJECT):
    return {
        "name": "arrpilot",
        "services": {"arrpilot": {
            "image": "ghcr.io/valcriss/arrpilot@" + DIGEST,
            "user": "10001:10001", "init": True, "read_only": True, "cap_drop": ["ALL"],
            "security_opt": ["no-new-privileges:true"],
            "ports": [{"host_ip": "127.0.0.1", "target": 8080, "published": "8080", "protocol": "tcp"}],
            "volumes": [
                {"type": "bind", "source": str(root / name), "target": "/app/" + name,
                 "bind": {"create_host_path": False}} for name in ("data", "backups")
            ],
            "secrets": [{"source": name} for name in ("encryption_key", "session_secret")],
            "environment": {
                "NODE_ENV": "production",
                "ARRPILOT_PUBLIC_URL": "https://arrpilot.example.invalid",
                "ARRPILOT_TRUST_PROXY": "192.0.2.10/32",
                "ARRPILOT_BIND_ADDRESS": "0.0.0.0",
                "ARRPILOT_PORT": "8080", "ARRPILOT_DATA_PATH": "/app/data",
                "ARRPILOT_BACKUP_PATH": "/app/backups",
                "ARRPILOT_ENCRYPTION_KEY_FILE": "/run/secrets/encryption_key",
                "ARRPILOT_SESSION_SECRET_FILE": "/run/secrets/session_secret",
            },
            "networks": {"default": None},
        }},
        "networks": {"default": {"name": "arrpilot_default"}},
        "secrets": {name: {"file": str(root / "secrets" / name)}
                    for name in ("encryption_key", "session_secret")},
    }


class ProductionComposeReviewTests(unittest.TestCase):
    def test_synthetic_candidate_shape_never_attests_readiness(self):
        result = COMPOSE.review(fixture(), DIGEST, PROJECT)
        self.assertEqual(result["status"], "shape-checked")
        self.assertEqual(result["readiness"], "not-assessed")
        self.assertFalse(result["releaseReady"])

    def test_refuses_production_hazards_without_printing_values(self):
        for field, value, check in (
            ("image", "ghcr.io/valcriss/arrpilot:latest", "exactImage"),
            ("ports", [{"target": 8080, "published": "8080"}], "loopback"),
            ("network_mode", "host", "knownShape"), ("privileged", True, "knownShape"),
            ("user", "0:0", "sandbox"), ("build", ".", "knownShape"),
            ("command", ["unexpected"], "knownShape"), ("entrypoint", [], "knownShape"),
            ("volumes", [{"source": "/var/run/docker.sock"}], "persistence"),
        ):
            with self.subTest(field=field):
                config = fixture()
                config["services"]["arrpilot"][field] = value
                result = COMPOSE.review(config, DIGEST, PROJECT)
                self.assertFalse(result["checks"][check])
                self.assertEqual(result["status"], "needs-review")
                self.assertNotIn("/var/run/docker.sock", json.dumps(result))

    def test_accepts_only_inert_compose_normalization(self):
        config = fixture()
        service = config["services"]["arrpilot"]
        service.update(command=None, entrypoint=None)
        config["networks"]["default"]["ipam"] = {}
        for attached in service["secrets"]:
            name = attached["source"]
            attached["target"] = "/run/secrets/" + name
            config["secrets"][name]["name"] = "arrpilot_" + name
        self.assertEqual(COMPOSE.review(config, DIGEST, PROJECT)["status"], "shape-checked")
        config["networks"]["default"]["ipam"] = {"config": [{"subnet": "192.0.2.0/24"}]}
        self.assertFalse(COMPOSE.review(config, DIGEST, PROJECT)["checks"]["knownShape"])
        service["secrets"][0]["target"] = "/run/secrets/unexpected"
        self.assertFalse(COMPOSE.review(config, DIGEST, PROJECT)["checks"]["keyFilesDeclared"])

    def test_proxy_and_origin_settings_are_declarations_not_probes(self):
        for key, value in (("ARRPILOT_PUBLIC_URL", "http://arrpilot.example.invalid"),
                           ("ARRPILOT_PUBLIC_URL", "https://[::ffff:127.0.0.1]"),
                           ("ARRPILOT_TRUST_PROXY", "true"),
                           ("ARRPILOT_TRUST_PROXY", "0.0.0.0/0")):
            with self.subTest(key=key, value=value):
                config = fixture()
                config["services"]["arrpilot"]["environment"][key] = value
                result = COMPOSE.review(config, DIGEST, PROJECT)
                self.assertFalse(result["checks"]["httpsAndProxyDeclared"])

    def test_shape_review_agrees_with_strict_runtime_preparation_for_proxy_and_dns(self):
        for origin in ("https://arrpilot.example.invalid/", "https://ARRPILOT.example.invalid",
                       "https://arrpilot.example.invalid.", "https://arrpilot.example.invalid:443",
                       "https://arrpilot.example.invalid:0", "https://arrpilot.example.invalid:65536",
                       "https://192.0.2.1", "https://-bad.example.invalid", "https://arrpilot"):
            with self.subTest(origin=origin):
                self.assertFalse(COMPOSE.https_origin(origin))
        self.assertTrue(COMPOSE.https_origin("https://arrpilot.example.invalid:8443"))
        for proxy in ("192.0.2.1/24", "192.0.2.1,192.0.2.1/32", "192.0.2.1,::ffff:c000:201",
                      "192.0.2.0/024", "::ffff:c000:201/128", "0.0.0.0/1,128.0.0.0/1", "192.0.2.1, "):
            with self.subTest(proxy=proxy):
                self.assertFalse(COMPOSE.explicit_proxy(proxy))
        self.assertTrue(COMPOSE.explicit_proxy("192.0.2.1, 2001:db8:1::/64"))
        self.assertTrue(COMPOSE.explicit_proxy("::ffff:c000:201"))

    def test_cli_uses_only_declared_paths_and_rejects_plaintext_secret(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "rendered.json"
            good = fixture(path.parent)
            path.write_text(json.dumps(good), encoding="utf-8")
            cmd = [sys.executable, SCRIPT, path, DIGEST]
            result = subprocess.run(cmd, capture_output=True, check=True)
            self.assertNotIn(root.encode(), result.stdout)
            self.assertEqual(result.stderr, b"")
            bad = copy.deepcopy(good)
            bad["services"]["arrpilot"]["environment"]["ARRPILOT_ENCRYPTION_KEY"] = "do-not-print"
            path.write_text(json.dumps(bad), encoding="utf-8")
            result = subprocess.run(cmd, capture_output=True)
            self.assertEqual(result.returncode, 3)
            self.assertNotIn(b"do-not-print", result.stdout + result.stderr)
