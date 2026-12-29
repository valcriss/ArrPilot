"""Disposable native-library rehearsal through the verified ArrPilot reader."""
import contextlib
import hmac
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import threading
import time

SPEC = importlib.util.spec_from_file_location(
    "private_https_sources", Path(__file__).with_name("private-https-sources.py"),
)
FIXTURE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(FIXTURE)


def relay(stack, root, kind, native, paths, counts, web_pause):
    identity = f"{kind}-load.fixture.invalid"
    tls, ca = FIXTURE.certificates(root / kind, identity)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):
            pass

        def empty(self, status):
            self.send_response(status)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            self.close_connection = True
            scoped = ("&seriesIds=" in self.path or "&movieIds=" in self.path
                      or self.path.startswith("/api/v3/series/") or self.path.startswith("/api/v3/movie/"))
            operation = ("queue" if self.path.startswith("/api/v3/queue?") else
                         "history" if self.path.startswith("/api/v3/history?") else "resource")
            if (self.path not in paths
                    or not hmac.compare_digest(
                        self.headers.get("X-Api-Key", "").encode(), native.key.encode())):
                if scoped:
                    print(json.dumps({"fixture": kind, "operation": operation, "state": "relay-refused"}), flush=True)
                self.empty(404)
                return
            counts[self.path] = counts.get(self.path, 0) + 1
            if kind == "radarr" and web_pause.is_file():
                counts["web-radarr-paused"] = counts.get("web-radarr-paused", 0) + 1
                self.empty(503)
                return
            if kind == "sonarr" or self.path != "/api/v3/movie":
                diagnostics = {} if scoped else None
                try:
                    state, payload = native.bounded_response(self.path, timeout=10, diagnostics=diagnostics)
                except (OSError, HTTPException):
                    state, payload = "unavailable", None
                if scoped:
                    # Test-only outcome diagnostics. Never emit native content or identity.
                    observation = {"fixture": kind, "operation": operation, "state": state, **diagnostics}
                    if state == "observed" and operation in ("queue", "history"):
                        try:
                            page = json.loads(payload)
                            if isinstance(page, dict):
                                for name in ("page", "pageSize", "totalRecords"):
                                    if type(page.get(name)) is int:
                                        observation[name] = page[name]
                                if isinstance(page.get("records"), list):
                                    observation["rowCount"] = len(page["records"])
                        except (TypeError, ValueError):
                            observation["shape"] = "invalid"
                    print(json.dumps(observation), flush=True)
                if state != "observed":
                    self.empty(503)
                    return
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.stream_movies()

        def stream_movies(self):
            connection = HTTPConnection("127.0.0.1", native.port, timeout=5)
            started = False
            try:
                connection.request("GET", "/compat/api/v3/movie", headers={
                    "X-Api-Key": native.key, "Accept": "application/json",
                })
                with connection.getresponse() as response:
                    if response.status != 200 or response.headers.get_content_type() != "application/json":
                        self.empty(503)
                        return
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Transfer-Encoding", "chunked")
                    self.end_headers()
                    started = True
                    total = 0
                    deadline = time.monotonic() + 12
                    while chunk := response.read1(64 * 1024):
                        total += len(chunk)
                        if total > 32 * 1024 * 1024 or time.monotonic() > deadline:
                            return
                        self.wfile.write(f"{len(chunk):x}\r\n".encode() + chunk + b"\r\n")
                    if response.length in (None, 0):
                        self.wfile.write(b"0\r\n\r\n")
            except (OSError, HTTPException):
                if not started:
                    self.empty(503)
            finally:
                connection.close()

    class Server(ThreadingHTTPServer):
        def get_request(self):
            raw, peer = super().get_request()
            raw.settimeout(4)
            try:
                if peer[0] != FIXTURE.ADDRESS:
                    raise OSError("Non-local test client")
                return tls.wrap_socket(raw, server_side=True), peer
            except OSError:
                raw.close()
                raise

        def handle_error(self, *_):
            pass

    server = FIXTURE.bind_fixture_listener(Server, FIXTURE.ADDRESS, Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    stack.callback(server.server_close)
    stack.callback(server.shutdown)
    return {
        "kind": FIXTURE.KINDS[kind][0],
        "baseUrl": f"https://{identity}:{server.server_port}/",
        "address": FIXTURE.ADDRESS,
        "key": native.key,
    }, ca.decode("ascii")


@contextlib.contextmanager
def stage(label):
    """Report only the fixture phase, never commands, paths or credentials."""
    try:
        yield
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as error:
        print(f"Native library phase {label}: {type(error).__name__}.", file=sys.stderr)
        raise


def rehearsal(native_root):
    with stage("namespace"):
        FIXTURE.require_isolated()
    with contextlib.ExitStack() as stack:
        root = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="arrpilot-verified-native-")))
        sources, fixtures, authority, counts = {}, [], [], {}
        web_pause = root / "radarr-paused"
        for kind, (name, *_rest) in FIXTURE.KINDS.items():
            # The seeder checks this exact disposable-directory prefix.
            data = Path(stack.enter_context(tempfile.TemporaryDirectory(
                dir=root, prefix="arrpilot-native-" + kind + "-",
            )))
            with stage(kind + "-bootstrap"):
                source = FIXTURE.NativeSource(kind, native_root / name / name / name,
                                              secrets.token_urlsafe(24), data, "v1-load")
            sources[kind] = source
            stack.callback(source.finish)
            if kind == "sonarr":
                path = "/api/v3/series"
                with stage("sonarr-discover-series"):
                    body = source.bounded_response(path, timeout=10)[1]
                    series_rows = json.loads(body)
                    ids = {row["id"] for row in series_rows}
                    evidence_id = next(row["id"] for row in series_rows if row["title"] == "Le Phare en carton")
                    if len(ids) != 100 or any(type(value) is not int or value < 1 for value in ids):
                        raise ValueError("Invalid native series identities")
                paths = {"/api/v3/system/status", path, *(f"/api/v3/episode?seriesId={value}" for value in ids)}
            else:
                paths = {"/api/v3/movie", "/api/v3/system/status"}
                # This database is the disposable fixture, not user media.
                with contextlib.closing(FIXTURE.sqlite3.connect((data / "radarr.db").as_uri() + "?mode=ro", uri=True)) as db:
                    evidence_id = db.execute("SELECT Movies.Id FROM Movies JOIN MovieMetadata ON MovieMetadata.Id = Movies.MovieMetadataId WHERE TmdbId = 2000002002").fetchone()[0]
            if type(evidence_id) is not int or evidence_id < 1:
                raise ValueError("Invalid native media identity")
            # No real indexers may be configured in these disposable databases.
            with contextlib.closing(FIXTURE.sqlite3.connect((data / (kind + ".db")).as_uri() + "?mode=ro", uri=True)) as db:
                if db.execute("SELECT COUNT(*) FROM Indexers").fetchone()[0] != 0:
                    raise ValueError("Native search fixture must not have configured indexers")
                if kind == "sonarr":
                    episode_id, series_id, season, episode = db.execute("SELECT Id, SeriesId, SeasonNumber, EpisodeNumber FROM Episodes WHERE TvdbId = 2000000002").fetchone()
                    if series_id != evidence_id:
                        raise ValueError("Invalid native release target")
                    release_target = {"kind": "episode", "seriesId": series_id, "episodeId": episode_id, "seasonNumber": season, "episodeNumber": episode}
                    release_path = "/api/v3/release?episodeId=" + str(episode_id)
                else:
                    release_target = {"kind": "film", "movieId": evidence_id, "tmdbId": 2000002002}
                    release_path = "/api/v3/release?movieId=" + str(evidence_id)
            paths.add(release_path)
            media_filter = ("seriesIds=" if kind == "sonarr" else "movieIds=") + str(evidence_id)
            media_path = ("/api/v3/series/" if kind == "sonarr" else "/api/v3/movie/") + str(evidence_id)
            history_path = "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" + ("includeSeries=true&includeEpisode=true" if kind == "sonarr" else "includeMovie=true")
            queue_filter = "&status=downloading&protocol=torrent"
            event_filter = "&eventType=" + ("7" if kind == "sonarr" else "9")
            paths.update({media_path, "/api/v3/queue?page=1&pageSize=25&" + media_filter + queue_filter, history_path + "&" + media_filter + event_filter})
            if kind == "radarr":
                paths.update({"/api/v3/queue?page=1&pageSize=25" + queue_filter, history_path + "&eventType=6"})
            paths.add("/api/v3/queue?page=1&pageSize=25")
            paths.add("/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
                      ("includeSeries=true&includeEpisode=true" if kind == "sonarr" else "includeMovie=true"))
            with stage(kind + "-tls-relay"):
                fixture, ca = relay(stack, root, kind, source, paths, counts, web_pause)
            fixture["evidenceId"] = evidence_id
            fixture["releaseTarget"] = release_target
            fixtures.append(fixture)
            authority.append(ca)

        def run(mode):
            script = Path(__file__).with_suffix(".mjs")
            if mode == "web":
                script = script.resolve().parents[2] / "apps/server/test/native-private-web-catalogue.mjs"
            inputs = {"mode": mode, "fixtures": fixtures, "authority": "".join(authority)}
            if mode == "web":
                inputs["radarrPauseFile"] = str(web_pause)
            subprocess.run(
                ["node", str(script)],
                input=json.dumps(inputs),
                text=True, check=True, timeout=115,
            )

        with stage("verified-full"):
            run("full")
        # The authorized SDK downloads/queue resource performs one additional
        # version/status check and one unfiltered first-page read. The two
        # denied reads (before consent and after revocation) must perform none.
        full_status_reads, full_queue_reads = 10, 2
        episode_counts = [value for path, value in counts.items() if path.startswith("/api/v3/episode?")]
        if (episode_counts != [1] * 100 or counts.get("/api/v3/series") != 1
                or counts.get("/api/v3/movie") != 5
                or counts.get("/api/v3/system/status") != full_status_reads
                or counts.get("/api/v3/queue?page=1&pageSize=25") != full_queue_reads
                or sum(v for k,v in counts.items() if k.startswith("/api/v3/history?")) != 3):
            # Report only fixed aggregate counts, never request paths or identities.
            print(json.dumps({"nativeFullCounts": {"episodeRequests": sum(episode_counts),
                            "series": counts.get("/api/v3/series", 0), "movies": counts.get("/api/v3/movie", 0),
                            "status": counts.get("/api/v3/system/status", 0),
                            "queue": counts.get("/api/v3/queue?page=1&pageSize=25", 0),
                            "history": sum(v for k,v in counts.items() if k.startswith("/api/v3/history?"))}}), flush=True)
            raise ValueError("Unexpected verified native request counts")
        web_radarr_reads = web_sonarr_reads = web_radarr_paused = web_queue_reads = web_history_reads = web_release_reads = 0
        if os.environ.get("ARRPILOT_NATIVE_WEB_REHEARSAL") == "1":
            with stage("verified-web"):
                run("web")
            web_radarr_reads, web_sonarr_reads, web_radarr_paused, web_queue_reads, web_history_reads = 5, 1, 2, 5, 4
            web_release_reads = 2
            if web_pause.exists() or counts.get("web-radarr-paused") != web_radarr_paused:
                raise ValueError("Unexpected disposable Radarr outage count")
            if (counts.get("/api/v3/movie") != 5 + web_radarr_reads
                    or counts.get("/api/v3/series") != 1 + web_sonarr_reads
                    or counts.get("/api/v3/system/status") != full_status_reads + web_radarr_reads + web_sonarr_reads + web_radarr_paused + web_queue_reads + web_history_reads + web_release_reads
                    or counts.get("/api/v3/queue?page=1&pageSize=25") != full_queue_reads + web_queue_reads
                    or sum(v for k,v in counts.items() if k.startswith("/api/v3/history?")) != 3 + web_history_reads):
                raise ValueError("Unexpected verified native Web request counts")
        for fixture in fixtures:
            kind = fixture["kind"].lower()
            native_id = fixture["evidenceId"]
            is_radarr = kind == "radarr"
            expected = int(is_radarr) + int(os.environ.get("ARRPILOT_NATIVE_WEB_REHEARSAL") == "1")
            media_path = ("/api/v3/movie/" if is_radarr else "/api/v3/series/") + str(native_id)
            suffix = ("movieIds=" if is_radarr else "seriesIds=") + str(native_id)
            history_path = "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" + ("includeMovie=true" if is_radarr else "includeSeries=true&includeEpisode=true") + "&" + suffix
            release_target = fixture["releaseTarget"]
            release_path = ("/api/v3/release?movieId=" + str(native_id) if is_radarr else "/api/v3/release?episodeId=" + str(release_target["episodeId"]))
            if (counts.get(release_path, 0) != expected
                    or counts.get(media_path, 0) != expected + (expected if is_radarr else 0)
                    or counts.get("/api/v3/queue?page=1&pageSize=25&" + suffix + "&status=downloading&protocol=torrent", 0) != expected
                    or counts.get(history_path + "&eventType=" + ("9" if is_radarr else "7"), 0) != expected):
                raise ValueError("Unexpected scoped native media read count")
        if (counts.get("/api/v3/queue?page=1&pageSize=25&status=downloading&protocol=torrent") != 2
                or counts.get("/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&eventType=6") != 1):
            raise ValueError("Unexpected standalone native filter count")
        with stage("radarr-stop"):
            sources["radarr"].stop()
        with stage("verified-partial"):
            run("radarr-offline")
        if (counts.get("/api/v3/series") != 2 + web_sonarr_reads
                or counts.get("/api/v3/movie") != 6 + web_radarr_reads
                or counts.get("/api/v3/system/status") != full_status_reads + web_radarr_reads + web_sonarr_reads + web_radarr_paused + web_queue_reads + web_history_reads + web_release_reads
                    or counts.get("/api/v3/queue?page=1&pageSize=25") != full_queue_reads + web_queue_reads
                    or sum(v for k,v in counts.items() if k.startswith("/api/v3/history?")) != 3 + web_history_reads):
            raise ValueError("Unexpected partial native request counts")


if __name__ == "__main__":
    os.umask(0o077)
    try:
        with stage("rehearsal"):
            rehearsal(Path(sys.argv[1]).resolve(strict=True))
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
        sys.exit("Verified native-library rehearsal failed.")
