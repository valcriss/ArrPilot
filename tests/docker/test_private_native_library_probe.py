import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

MODULE = Path(__file__).with_name("private-https-sources.py")
SPEC = importlib.util.spec_from_file_location("native_library_probe", MODULE)
PROBE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PROBE)


class PrivateNativeLibraryProbe(unittest.TestCase):
    def probe(self, movie_state, bad_episode=False, stream_rows=10_000):
        calls = []
        closed = []

        class FakeSource:
            def __init__(self, kind, _binary, _key, _folder, profile):
                self.kind = kind
                if profile != "v1-load":
                    raise AssertionError("Wrong profile")

            def finish(self):
                closed.append(self.kind)

            def count_load_movies(self):
                if self.kind != "radarr":
                    raise AssertionError("Wrong source")
                return {"rows": stream_rows, "bytes": 1_234_567, "maxRowBytes": 123}

            def bounded_response(self, path, *, timeout):
                calls.append((self.kind, path, timeout))
                if self.kind == "radarr":
                    return movie_state, None if movie_state != "observed" else b"[{}," + b"{}," * 9998 + b"{}]"
                if path == "/api/v3/series":
                    return "observed", json.dumps([{"id": i} for i in range(100, 0, -1)]).encode()
                series_id = int(path.split("=")[-1]) + int(bad_episode)
                return "observed", json.dumps([{"seriesId": series_id}] * 500).encode()

        with patch.object(PROBE, "require_isolated") as guard, patch.object(
            PROBE, "NativeSource", FakeSource
        ):
            try:
                result = PROBE.probe_native_library(Path("/synthetic"))
            finally:
                guard.assert_called_once_with()
                self.assertEqual(closed, ["radarr", "sonarr"])
        return result, calls

    def test_samples_three_series_and_never_uses_an_unbounded_film_body(self):
        for state in ("over-byte-limit", "observed"):
            result, calls = self.probe(state)
            self.assertEqual(result["filmSourceRead"], state)
            self.assertEqual(result["episodesSeeded"], 50_000)
            self.assertEqual(result["filmsSeeded"], 10_000)
            self.assertEqual([x["rows"] for x in result["episodeSamples"]], [500] * 3)
            self.assertEqual(("filmResponseBytes" in result), state == "observed")
            self.assertEqual(calls, [
                ("sonarr", "/api/v3/series", 15),
                ("sonarr", "/api/v3/episode?seriesId=1", 15),
                ("sonarr", "/api/v3/episode?seriesId=51", 15),
                ("sonarr", "/api/v3/episode?seriesId=100", 15),
                ("radarr", "/api/v3/movie", 15),
            ])
            self.assertEqual(("filmStream" in result), state == "over-byte-limit")
            self.assertNotIn("seriesId", json.dumps(result))

    def test_missing_film_response_or_foreign_episode_is_not_load_evidence(self):
        with self.assertRaises(ValueError):
            self.probe("unavailable")
        with self.assertRaises(ValueError):
            self.probe("over-byte-limit", bad_episode=True)

        with self.assertRaises(ValueError):
            self.probe("over-byte-limit", stream_rows=9_999)
