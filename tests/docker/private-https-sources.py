"""Two disposable, GET-only Arr responses for native Docker CI."""
import contextlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import signal
import ssl
import subprocess
import sys
import threading

ADDRESS = "192.168.249.17"
KINDS = {
    "sonarr": ("Sonarr", "4.0.20.3014", "series", 31),
    "radarr": ("Radarr", "7.0.3.10918", "movie", 42),
}


def certificates(folder, identity):
    folder.mkdir(mode=0o700)
    def openssl(*args):
        subprocess.run(["openssl", *args], cwd=folder, check=True, timeout=10,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    openssl("req", "-new", "-x509", "-nodes", "-newkey", "ec",
            "-pkeyopt", "ec_paramgen_curve:prime256v1", "-days", "1",
            "-subj", "/CN=" + identity + " CA", "-keyout", "ca.key", "-out", "ca.pem",
            "-addext", "basicConstraints=critical,CA:TRUE",
            "-addext", "keyUsage=critical,keyCertSign,cRLSign")
    openssl("req", "-new", "-nodes", "-newkey", "ec",
            "-pkeyopt", "ec_paramgen_curve:prime256v1", "-subj", "/CN=" + identity,
            "-keyout", "server.key", "-out", "server.csr")
    (folder / "extensions").write_text(
        "subjectAltName=DNS:" + identity + "\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n"
    )
    openssl("x509", "-req", "-days", "1", "-in", "server.csr", "-CA", "ca.pem",
            "-CAkey", "ca.key", "-CAcreateserial", "-extfile", "extensions", "-out", "server.pem")
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(folder / "server.pem", folder / "server.key")
    return tls, (folder / "ca.pem").read_bytes()


def launch(root, kind, address):
    name, version, endpoint, identifier = KINDS[kind]
    identity = kind + "-docker.fixture.invalid"
    tls, ca = certificates(root / kind, identity)
    key = secrets.token_urlsafe(24)
    calls = root / (kind + "-calls")
    calls.touch(mode=0o600, exist_ok=False)
    payloads = {
        "/api/v3/system/status": {"appName": name, "version": version},
        "/api/v3/" + endpoint: [{
            "id": identifier + index, "title": f"{name} Docker fixture {index + 1}",
            "year": 0 if index == 20 else 2026,
            "monitored": False, **({"hasFile": True} if kind == "radarr" else {}),
        } for index in range(21)],
    }

    class Source(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            if self.path not in payloads or not hmac.compare_digest(
                self.headers.get("X-Api-Key", "").encode(), key.encode()
            ):
                self.send_error(403)
                return
            with calls.open("a", encoding="ascii") as output:
                output.write(self.path + "\n")
            if (root / (kind + "-offline")).exists():
                self.send_error(503)
                return
            content = json.dumps(payloads[self.path]).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

    class LocalSource(ThreadingHTTPServer):
        def verify_request(self, _request, client):
            return client[0] == address

        def get_request(self):
            sock, peer = super().get_request()
            sock.settimeout(3)
            try:
                # Reject non-local peers before accepting the TLS handshake.
                if peer[0] != address:
                    raise OSError("Non-local test client")
                return tls.wrap_socket(sock, server_side=True), peer
            except OSError:
                sock.close()
                raise

    server = LocalSource((address, 0), Source)
    started = threading.Thread(target=server.serve_forever, daemon=True)
    started.start()
    return server, ca, {"baseUrl": f"https://{identity}:{server.server_port}/",
                        "address": address, "apiKey": key}


def main():
    directory = Path(sys.argv[1])
    address = "127.0.0.1" if sys.argv[2:] == ["--fixture-self-test"] else ADDRESS
    if sys.argv[2:] not in ([], ["--fixture-self-test"]):
        raise SystemExit(2)
    os.umask(0o077)
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    with contextlib.ExitStack() as stack:
        sources, cas = {}, []
        for kind in KINDS:
            server, ca, sources[kind] = launch(directory, kind, address)
            stack.callback(server.server_close)
            stack.callback(server.shutdown)
            cas.append(ca)
        ca_file = directory / "trusted.pem"
        ca_file.write_bytes(b"".join(cas))
        ca_file.chmod(0o644)  # Public fixture certificates, not private keys.
        pending = directory / "manifest.tmp"
        pending.write_text(json.dumps(sources), encoding="utf-8")
        pending.rename(directory / "manifest.json")
        stop.wait()


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError):
        print("Private HTTPS test sources could not start.", file=sys.stderr)
        sys.exit(1)
