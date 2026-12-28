"""Two disposable, GET-only Arr sources for Docker CI."""
import contextlib
import errno
import hmac
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import signal
import socket
import sqlite3
import ssl
import subprocess
import sys
import threading
import time
import tempfile

from native_movie_stream import count_movie_stream

ADDRESS = "192.168.249.17"
KINDS = {
    "sonarr": ("Sonarr", "4.0.20.3014", "series", 31),
    "radarr": ("Radarr", "7.0.3.10918", "movie", 42),
}


def bind_fixture_listener(factory, address, handler):
    # The private runtime uses port 0 on 127.0.0.1. Linux can select the
    # same ephemeral port as a fixture bound to a different local address.
    # Keep the fixture ports outside that range so the socket assertion can
    # still reject every extra listener on any runtime port.
    low, high = map(int, Path("/proc/sys/net/ipv4/ip_local_port_range").read_text().split())
    if not 1024 <= low <= high <= 65535:
        raise ValueError("Invalid fixture ephemeral port range.")
    for port in range(20000, 20128):
        if low <= port <= high:
            continue
        try:
            return factory((address, port), handler)
        except OSError as exc:
            if exc.errno != errno.EADDRINUSE:
                raise
    raise OSError("No private fixture listener port is available.")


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


def require_isolated():
    devices = [line.split(":")[0].strip()
               for line in Path("/proc/net/dev").read_text().splitlines()[2:]]
    routes = Path("/proc/net/route").read_text().splitlines()[1:]
    if os.getuid() == 0 or devices != ["lo"] or any(
        line.split()[1] == "00000000" for line in routes
    ):
        raise ValueError("Pinned Arr requires an unprivileged loopback-only process.")


class NativeSource:
    """One exact binary and a fresh disposable catalogue, never a user URL."""

    def __init__(self, kind, binary, key, data, profile="smoke"):
        require_isolated()
        self.process = None
        self.key = key
        self.kind = kind
        self.binary = str(binary.resolve(strict=True))
        self.data = data
        self.lock = threading.Lock()
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            self.port = listener.getsockname()[1]
        (data / "config.xml").write_text(f"""<Config>
        <BindAddress>127.0.0.1</BindAddress><Port>{self.port}</Port>
        <UrlBase>/compat</UrlBase><EnableSsl>False</EnableSsl>
        <LaunchBrowser>False</LaunchBrowser><AnalyticsEnabled>False</AnalyticsEnabled>
        <AuthenticationMethod>Forms</AuthenticationMethod>
        <AuthenticationRequired>Enabled</AuthenticationRequired><ApiKey>{key}</ApiKey>
        </Config>""")
        self.start()
        self.stop()
        try:
            subprocess.run(
                ["node", str(Path(__file__).with_name("seed-pinned-docker-arr.mjs")),
                 kind, str(data), profile],
                check=True, timeout=30 if profile == 'v1-load' else 10,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            self.start()
        except BaseException:
            self.stop()
            raise

    def bounded_response(self, path, *, timeout=2, diagnostics=None):
        connection = HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        try:
            connection.request("GET", "/compat" + path,
                               headers={"X-Api-Key": self.key, "Accept": "application/json"})
            with connection.getresponse() as response:
                if diagnostics is not None:
                    # Only fixed outcome codes. No URL, headers, body or key.
                    diagnostics["status"] = response.status
                    diagnostics["json"] = response.headers.get_content_type() == "application/json"
                if response.status != 200 or response.headers.get_content_type() != "application/json":
                    return "unavailable", None
                payload = response.read(1024 * 1024 + 1)
                if len(payload) > 1024 * 1024:
                    return "over-byte-limit", None
                return "observed", payload
        finally:
            connection.close()

    def count_load_movies(self):
        if self.kind != "radarr":
            raise ValueError("Film load stream requires a Radarr fixture.")
        require_isolated()
        deadline = time.monotonic() + 40
        connection = HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            connection.request("GET", "/compat/api/v3/movie", headers={
                "X-Api-Key": self.key, "Accept": "application/json",
            })
            with connection.getresponse() as response:
                if response.status != 200 or response.headers.get_content_type() != "application/json":
                    raise ValueError("Native film stream did not return JSON.")
                return count_movie_stream(response.read1, deadline=deadline)
        finally:
            connection.close()

    def request(self, path):
        return self.bounded_response(path)[1]

    def start(self):
        self.process = subprocess.Popen(
            [self.binary, "-nobrowser", "-data=" + str(self.data)],
            cwd=self.data, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env={"HOME": str(self.data), "TMPDIR": str(self.data),
                 "PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"},
        )
        try:
            deadline = time.monotonic() + 30
            while self.process.poll() is None and time.monotonic() < deadline:
                try:
                    status = self.request("/api/v3/system/status")
                except (OSError, HTTPException):
                    status = None
                if status is not None:
                    metadata = json.loads(status)
                    name, version, *_ = KINDS[self.kind]
                    if metadata.get("appName") != name or metadata.get("version") != version:
                        raise ValueError("Unexpected pinned Arr application or version.")
                    return
                time.sleep(0.2)
            raise ValueError("Pinned Arr did not become ready.")
        except BaseException:
            self.stop()
            raise

    def stop(self):
        with self.lock:
            if self.process is None or self.process.poll() is not None:
                return
            self.process.terminate()
            try:
                result = self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
                raise
            if result not in (0, -signal.SIGTERM):
                raise ValueError("Unexpected shutdown of a pinned Arr fixture.")

    def finish(self):
        self.stop()
        database = self.data / (self.kind + ".db")
        with contextlib.closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as db:
            if any(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] != 0
                   for table in ("DownloadClients", "History")):
                raise ValueError("Unexpected transfer state in the isolated Arr fixture.")


def launch(stack, root, kind, address, native_root):
    name, version, endpoint, identifier = KINDS[kind]
    identity = kind + "-docker.fixture.invalid"
    tls, ca = certificates(root / kind, identity)
    key = secrets.token_urlsafe(24)
    native = None
    if native_root is not None:
        data = Path(stack.enter_context(tempfile.TemporaryDirectory(
            dir=root, prefix="arrpilot-native-" + kind + "-",
        )))
        native = NativeSource(kind, native_root / name / name / name, key, data)
        stack.callback(native.finish)
    calls = root / (kind + "-calls")
    calls.touch(mode=0o600, exist_ok=False)
    payloads = {
        "/api/v3/system/status": {"appName": name, "version": version},
        "/api/v3/" + endpoint: [{
            "id": identifier + index, "title": f"{name} Docker fixture {index + 1}",
            "year": 0 if index == 20 else 2026,
            "monitored": index == 0,
            **({"hasFile": index == 0} if kind == "radarr" else {}),
            **({"digitalRelease": "2024-01-02T00:00:00Z"}
               if kind == "radarr" and index == 0 else {}),
            **({"statistics": {"episodeFileCount": 1 if index == 0 else 0}}
               if kind == "sonarr" and index in (0, 20) else {}),
        } for index in range(512)],
    }

    if kind == "sonarr":
        series_id = identifier
        if native is not None:
            with contextlib.closing(sqlite3.connect((data / "sonarr.db").as_uri() + "?mode=ro", uri=True)) as db:
                series_id = db.execute(
                    "SELECT Id FROM Series WHERE TvdbId = ?", (2_000_000_001,)
                ).fetchone()[0]
        if not isinstance(series_id, int) or series_id < 1:
            raise ValueError("Invalid fixture series identity.")
        episode_path = "/api/v3/episode?seriesId=" + str(series_id)
        if native is not None:
            # Verify the disposable data itself before handing it to the
            # Web/MCP journeys; never print the raw upstream response.
            probe = native.request(episode_path + "&includeEpisodeFile=true")
            if probe is None:
                raise ValueError("Pinned Sonarr could not return fixture episode-file metadata.")
            rows = json.loads(probe)
            selected = next((row for row in rows if row.get("episodeNumber") == 2), {})
            file = selected.get("episodeFile") or {}
            media = file.get("mediaInfo") or {}
            quality = (file.get("quality") or {}).get("quality") or {}
            # The pinned fixture seeds quality ID 3; Sonarr explicitly reports
            # no custom formats and a zero score. These are known facts, not
            # missing data. Keep the synthetic and native journeys identical.
            if (selected.get("hasFile") is not True or file.get("size") != 345678901
                    or media.get("resolution") != "1920x1080"
                    or quality.get("id") != 3 or file.get("customFormats") != []
                    or type(file.get("customFormatScore")) is not int
                    or file["customFormatScore"] != 0):
                raise ValueError("Pinned Sonarr returned unexpected fixture episode-file metadata.")
        (root / "sonarr-episode-path").write_text(episode_path + "\n", encoding="ascii")
        payloads[episode_path] = [{
            "id": 900, "seriesId": series_id, "seasonNumber": 1,
            "episodeNumber": 1, "title": "La lumière de papier",
            "airDate": "2024-01-02", "airDateUtc": "2024-01-02T20:00:00Z",
            "monitored": True, "hasFile": False,
            "episodeFile": {"path": "/synthetic/untrusted-path"},
        }]

        payloads[episode_path].append({
            "id": 901, "seriesId": series_id, "seasonNumber": 1,
            "episodeNumber": 2, "title": "Le fichier fictif",
            "airDate": "2024-01-09", "airDateUtc": "2024-01-09T20:00:00Z",
            "monitored": True, "hasFile": True, "episodeFileId": 502,
        })
        calendar_path = (
            "/api/v3/calendar?start=2024-01-09T00%3A00%3A00.000Z"
            "&end=2024-01-09T23%3A59%3A59.999Z&includeSeries=true&unmonitored=false"
        )
        if native is not None:
            probe = native.request(calendar_path)
            if probe is None:
                raise ValueError("Pinned Sonarr could not return its fixture calendar.")
            entries = json.loads(probe)
            if (len(entries) != 1 or entries[0].get("seriesId") != series_id
                    or entries[0].get("episodeNumber") != 2
                    or (entries[0].get("series") or {}).get("monitored") is not True):
                raise ValueError("Pinned Sonarr did not match the monitored fixture in the selected UTC day.")
        payloads[calendar_path] = [{
            **payloads[episode_path][1],
            "series": {"id": series_id, "title": "Sonarr Docker fixture 1", "monitored": True},
        }]
        # The mixed agenda requests a different, fixed window in this
        # fixture to include both the Radarr release and the Sonarr episode.
        # Keep the proxy allowlist exact; do not admit arbitrary queries.
        mixed_calendar_path = (
            "/api/v3/calendar?start=2024-01-02T00%3A00%3A00.000Z"
            "&end=2024-01-09T23%3A59%3A59.999Z&includeSeries=true&unmonitored=false"
        )
        if native is not None:
            probe = native.request(mixed_calendar_path)
            if probe is None:
                raise ValueError("Pinned Sonarr could not return the mixed fixture window.")
            entries = json.loads(probe)
            if (len(entries) != 2 or {row.get("episodeNumber") for row in entries} != {1, 2}
                    or any(row.get("seriesId") != series_id or
                           (row.get("series") or {}).get("monitored") is not True
                           for row in entries)):
                raise ValueError("Pinned Sonarr did not match the two monitored mixed-window episodes.")
        payloads[mixed_calendar_path] = [
            {**episode, "series": {"id": series_id, "title": "Sonarr Docker fixture 1", "monitored": True}}
            for episode in payloads[episode_path]
        ]
        payloads[episode_path + "&includeEpisodeFile=true"] = [
            payloads[episode_path][0],
            {**payloads[episode_path][1], "episodeFile": {
                "id": 502, "seriesId": series_id, "size": 345678901,
                "path": "/synthetic/fictional-sonarr-copy.mkv",
                "mediaInfo": {"resolution": "1920x1080"},
                "quality": {"quality": {"id": 3}},
                "customFormats": [], "customFormatScore": 0,
            }},
        ]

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
            unavailable = (root / (kind + "-offline")).exists()
            if native is None:
                content = None if unavailable else json.dumps(payloads[self.path]).encode()
            else:
                if unavailable:
                    native.stop()
                try:
                    content = native.request(self.path)
                except (OSError, HTTPException):
                    content = None
            if content is None:
                self.send_error(503)
                return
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

    server = bind_fixture_listener(LocalSource, address, Source)
    started = threading.Thread(target=server.serve_forever, daemon=True)
    started.start()
    return server, ca, {"baseUrl": f"https://{identity}:{server.server_port}/",
                        "address": address, "apiKey": key}


def probe_native_library(root):
    """Fixed GET-only capability measurement, outside the packaged smoke."""
    require_isolated()
    with contextlib.ExitStack() as stack:
        sources = {}
        for kind, (name, *_rest) in KINDS.items():
            data = Path(stack.enter_context(tempfile.TemporaryDirectory(
                prefix="arrpilot-native-" + kind + "-",
            )))
            source = NativeSource(kind, root / name / name / name,
                                  secrets.token_urlsafe(24), data, "v1-load")
            sources[kind] = source
            stack.callback(source.finish)
        result = {"scenario": "v1-load-native-source", "seriesSeeded": 100,
                  "episodesSeeded": 50_000, "filmsSeeded": 10_000}
        series_state, series_raw = sources["sonarr"].bounded_response(
            "/api/v3/series", timeout=15)
        if series_state != "observed":
            raise ValueError("The bounded series source could not be observed.")
        series = json.loads(series_raw)
        if not isinstance(series, list) or len(series) != 100:
            raise ValueError("Unexpected native series count.")
        ids = sorted(row["id"] for row in series)
        if any(type(value) is not int or value < 1 for value in ids) or len(set(ids)) != 100:
            raise ValueError("Unexpected native series identities.")
        result["seriesBytes"] = len(series_raw)
        sample = []
        sample_ids = {ids[0], ids[len(ids) // 2], ids[-1]}
        episode_reads = episode_rows = episode_bytes = episode_largest = 0
        cutoff = time.monotonic() + 80
        for series_id in ids:
            if time.monotonic() >= cutoff:
                raise TimeoutError("Native episode rehearsal exceeded its deadline.")
            status, body = sources["sonarr"].bounded_response(
                "/api/v3/episode?seriesId=" + str(series_id), timeout=15)
            if status != "observed":
                raise ValueError("A native series could not be observed.")
            episodes = json.loads(body)
            if (not isinstance(episodes, list) or len(episodes) != 500
                    or any(row.get("seriesId") != series_id for row in episodes)):
                raise ValueError("Native episode list differs from the seed.")
            pairs = {(row.get("seasonNumber"), row.get("episodeNumber")) for row in episodes}
            if pairs != {(season, number) for season in range(1, 6)
                         for number in range(1, 101)}:
                raise ValueError("Native episode identities differ from the seed.")
            episode_reads += 1
            episode_rows += len(episodes)
            episode_bytes += len(body)
            episode_largest = max(episode_largest, len(body))
            if series_id in sample_ids:
                sample.append({"rows": len(episodes), "bytes": len(body)})
        if time.monotonic() >= cutoff:
            raise TimeoutError("Native episode rehearsal exceeded its deadline.")
        result["episodeSamples"] = sample
        result["episodeReads"] = {"requests": episode_reads, "rows": episode_rows,
                                  "bytes": episode_bytes, "maxResponseBytes": episode_largest}
        status, films = sources["radarr"].bounded_response("/api/v3/movie", timeout=15)
        if status == "unavailable":
            raise ValueError("The native film source did not return JSON.")
        result["filmSourceRead"] = status
        if status == "observed":
            records = json.loads(films)
            if not isinstance(records, list) or len(records) != 10_000:
                raise ValueError("Unexpected native film count.")
            result["filmResponseBytes"] = len(films)
        elif status == "over-byte-limit":
            metrics = sources["radarr"].count_load_movies()
            if metrics["rows"] != 10_000 or metrics["bytes"] <= 1024 * 1024:
                raise ValueError("Incomplete streamed native film evidence.")
            result["filmStream"] = metrics
        return result


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--probe-native-library":
        os.umask(0o077)
        result = probe_native_library(Path(sys.argv[2]).resolve(strict=True))
        print(json.dumps(result, sort_keys=True))
        return
    directory = Path(sys.argv[1])
    flags = sys.argv[2:]
    address = ADDRESS
    if flags[:1] == ["--fixture-self-test"]:
        address = "127.0.0.1"
        flags = flags[1:]
    native_root = None
    if flags[:1] == ["--pinned-binaries"] and len(flags) == 2:
        native_root = Path(flags[1]).resolve(strict=True)
    elif flags:
        raise SystemExit(2)
    os.umask(0o077)
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    with contextlib.ExitStack() as stack:
        sources, cas = {}, []
        for kind in KINDS:
            server, ca, sources[kind] = launch(stack, directory, kind, address, native_root)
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
    except (OSError, ValueError, sqlite3.Error, subprocess.SubprocessError):
        print("Private HTTPS test sources could not start.", file=sys.stderr)
        sys.exit(1)
