"""Local, fictional real-proxy envelope qualification; no Docker or public ingress.

Supply trusted local binaries and the reviewed Traefik Compose JSON rendered by
production-package-smoke.sh (or equivalently with the same fictional inputs).
The test uses the real compiled backend transport guard and never contacts Arr.
"""
import argparse
import http.server
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
DOMAIN = "arrpilot.example.com"
ORIGIN = "https://" + DOMAIN


class Backend(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        data = json.dumps({"rawHeaders": [item for pair in self.headers.raw_items() for item in pair],
                           "socket": {"remoteAddress": self.client_address[0]}}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


def admit(payload, guard):
    code = """
      import {readFileSync} from 'node:fs';
      import {pathToFileURL} from 'node:url';
      const {createTrustedProxyTransportPolicy}=await import(pathToFileURL(process.argv[1]));
      const admitted=createTrustedProxyTransportPolicy({origin:process.argv[2],proxyAddresses:['127.0.0.1']});
      process.exitCode=admitted(JSON.parse(readFileSync(0,'utf8'))) ? 0 : 1;
    """
    result = subprocess.run(["node", "--input-type=module", "-e", code, str(guard), ORIGIN], input=payload,
                            capture_output=True, timeout=5)
    if result.returncode not in (0, 1) or result.stderr:
        raise RuntimeError("The compiled transport guard could not be exercised.")
    return result.returncode == 0


def probe(binary, kind, port, labels, guard):
    with tempfile.TemporaryDirectory() as temporary:
        work = Path(temporary)
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            edge = reservation.getsockname()[1]
        cert, key = work / "cert.pem", work / "key.pem"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-subj", "/CN=" + DOMAIN, "-addext", "subjectAltName=DNS:" + DOMAIN,
                        "-keyout", str(key), "-out", str(cert)], capture_output=True, check=True, timeout=15)
        env = {**os.environ, "HOME": temporary, "XDG_CONFIG_HOME": str(work / "config"), "XDG_DATA_HOME": str(work / "data")}
        if kind == "caddy":
            template = (ROOT / "docker/caddy/Caddyfile.example").read_text()
            config = ("{\n    admin off\n    auto_https off\n}\n" + template.replace(
                DOMAIN + " {", f"https://{DOMAIN}:{edge} {{\n    bind 127.0.0.1\n    tls {cert} {key}").replace(
                "127.0.0.1:8080", f"127.0.0.1:{port}"))
            file = work / "Caddyfile"
            file.write_text(config)
            command = [str(binary), "run", "--config", str(file), "--adapter", "caddyfile"]
        elif kind == "nginx":
            template = (ROOT / "docker/nginx/arrpilot.conf.example").read_text()
            template = template.replace("listen 443 ssl;", f"listen 127.0.0.1:{edge} ssl;").replace(
                "/etc/ssl/arrpilot/fullchain.pem", str(cert)).replace("/etc/ssl/arrpilot/privkey.pem", str(key)).replace(
                "127.0.0.1:8080", f"127.0.0.1:{port}")
            paths = "\n".join(f"{kind}_temp_path {work / kind};" for kind in ("client_body", "proxy", "fastcgi", "uwsgi", "scgi"))
            file = work / "nginx.conf"
            file.write_text(f"daemon off;\nmaster_process off;\npid {work / 'nginx.pid'};\nerror_log stderr;\nevents {{}}\nhttp {{\naccess_log off;\n{paths}\n{template}\n}}")
            command = [str(binary), "-p", str(work) + "/", "-c", str(file)]
        else:
            prefix = "traefik.http.middlewares.arrpilot-edge-headers.headers.customrequestheaders."
            headers = {k[len(prefix):]: v for k, v in labels.items() if k.startswith(prefix)}
            if not headers:
                raise ValueError("Missing reviewed Traefik middleware labels.")
            config = {"http": {"routers": {"arrpilot": {"rule": labels["traefik.http.routers.arrpilot.rule"],
                       "entryPoints": ["websecure"], "tls": {}, "service": "arrpilot", "middlewares": ["arrpilot-edge-headers"]}},
                       "middlewares": {"arrpilot-edge-headers": {"headers": {"customRequestHeaders": headers}}},
                       "services": {"arrpilot": {"loadBalancer": {"passHostHeader": True,
                                    "servers": [{"url": f"http://127.0.0.1:{port}"}]}}}},
                      "tls": {"certificates": [{"certFile": str(cert), "keyFile": str(key)}]}}
            file = work / "dynamic.json"
            file.write_text(json.dumps(config))
            command = [str(binary), f"--entryPoints.websecure.address=127.0.0.1:{edge}", f"--providers.file.filename={file}",
                       "--global.checknewversion=false", "--global.sendanonymoususage=false", "--log.level=ERROR"]
        with (work / "private-proxy.log").open("wb") as log:
            process = subprocess.Popen(command, env=env, stdout=log, stderr=log)
            try:
                def request(extra=(), host=DOMAIN):
                    args = ["curl", "-fsS", "--noproxy", "*", "--max-time", "2", "--cacert", str(cert),
                            "--resolve", f"{DOMAIN}:{edge}:127.0.0.1", "-H", f"Host: {host}", f"https://{DOMAIN}:{edge}/"]
                    for header in extra:
                        args += ["-H", header]
                    return subprocess.run(args, capture_output=True, timeout=3)
                for _ in range(25):
                    response = request()
                    if response.returncode == 0 or process.poll() is not None:
                        break
                    time.sleep(.15)
                if response.returncode or not admit(response.stdout, guard):
                    raise RuntimeError(f"{kind} did not admit its ordinary TLS envelope.")
                forged = ("X-Forwarded-For: 198.51.100.55", "X-Forwarded-Proto: http", "X-Forwarded-Host: evil.example.com",
                          "X-Real-IP: 198.51.100.55", "Forwarded: for=198.51.100.55", "Via: evil")
                response = request(forged)
                if response.returncode or not admit(response.stdout, guard):
                    raise RuntimeError(f"{kind} did not overwrite the standard client-supplied forwarding headers.")
                headers = json.loads(response.stdout)["rawHeaders"]
                forwarded_for = [headers[i + 1] for i in range(0, len(headers), 2) if headers[i].lower() == "x-forwarded-for"]
                if forwarded_for != ["127.0.0.1"]:
                    raise RuntimeError(f"{kind} retained a forged client IP.")
                response = request((*forged, "X-Forwarded-Evil: arbitrary"))
                # Any unknown forwarding field must either be stripped by the
                # edge or rejected by the backend guard, never trusted.
                if response.returncode == 0 and admit(response.stdout, guard):
                    headers = json.loads(response.stdout)["rawHeaders"]
                    if any(headers[i].lower() == "x-forwarded-evil" for i in range(0, len(headers), 2)):
                        raise RuntimeError(f"{kind} admitted an unexpected forwarding field.")
                wrong_host = request(host="evil.example.com")
                if wrong_host.returncode == 0 and wrong_host.stdout.strip():
                    # Caddy can return an empty response for a host which matches
                    # no site; it must not have reached our HTTP backend.
                    try:
                        backend_response = json.loads(wrong_host.stdout)
                    except json.JSONDecodeError:
                        backend_response = None
                    if isinstance(backend_response, dict) and "rawHeaders" in backend_response:
                        raise RuntimeError(f"{kind} routed an unrelated hostname.")
                print(f"{kind}: real TLS, ordinary and overwritten spoofed envelopes admitted; unknown metadata and wrong host fail closed.")
            finally:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--caddy", required=True, type=Path)
    parser.add_argument("--traefik", required=True, type=Path)
    parser.add_argument("--nginx", type=Path, help="Optional verified local Nginx executable.")
    parser.add_argument("--compose-json", required=True, type=Path)
    parser.add_argument("--guard", type=Path, default=ROOT / "apps/server/dist/http/web-auth-origin.js")
    args = parser.parse_args()
    model = json.loads(args.compose_json.read_text())
    labels = model["services"]["arrpilot"]["labels"]
    if labels["traefik.http.routers.arrpilot.rule"] != f"Host(`{DOMAIN}`)":
        parser.error("The test accepts only the fictional example hostname.")
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Backend) as backend:
        worker = threading.Thread(target=backend.serve_forever, daemon=True)
        worker.start()
        try:
            probe(args.caddy.resolve(), "caddy", backend.server_port, labels, args.guard.resolve())
            probe(args.traefik.resolve(), "traefik", backend.server_port, labels, args.guard.resolve())
            if args.nginx:
                probe(args.nginx.resolve(), "nginx", backend.server_port, labels, args.guard.resolve())
        finally:
            backend.shutdown()
            worker.join(timeout=5)
    print("Proxy envelope evidence only: no Docker provider, real client/source, public TLS or deployment verified.")


if __name__ == "__main__":
    main()
