import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sys
from time import monotonic
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "mcp_check", ROOT / "docker/private-read-kit/arrpilot-mcp-check.py")
CLIENT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CLIENT)


class PrivateMcpCheck(unittest.TestCase):
    def test_hidden_source_summary_requires_exact_mask_and_cannot_print_rows(self):
        args = ["arrpilot-mcp-check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp",
                "--source", "arr-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"]
        masked = {"isError": True, "content": [{"type": "text", "text": "Source not visible."}]}
        visible = {"structuredContent": {"state": "observed", "page": 1, "nextPage": None,
                   "rows": [{"title": "never-share", "year": 2024, "monitored": True, "files": "unknown"}]}}
        receipt = {"schemaVersion": 1, "mode": "hidden-source-check", "state": "not-visible"}
        for label, reply, flags, expected in (
            ("exact", masked, ["--check-hidden-source"], receipt),
            ("legacy", masked, [], None),
            ("unexpected text", {"isError": True, "content": [{"type": "text", "text": "never-share"}]},
             ["--check-hidden-source"], None),
            ("wrong boolean", dict(masked, isError=1), ["--check-hidden-source"], None),
            ("unexpected payload", dict(masked, structuredContent={"title": "never-share"}),
             ["--check-hidden-source"], None),
            ("wrong response id", {"jsonrpc": "2.0", "id": 3, "result": masked},
             ["--check-hidden-source"], None),
            ("unavailable", {"structuredContent": {"state": "unavailable"}},
             ["--check-hidden-source"], None),
            ("unexpectedly visible", visible, ["--check-hidden-source"], None),
            ("transport failure", OSError("never-share"), ["--check-hidden-source"], None),
            ("incompatible options", masked, ["--check-hidden-source", "--summary"], None),
        ):
            with self.subTest(label=label), contextlib.redirect_stdout(io.StringIO()) as out, \
                    contextlib.redirect_stderr(io.StringIO()) as err:
                response = reply if isinstance(reply, OSError) else (
                    "application/json", json.dumps(reply if "jsonrpc" in reply else {
                        "jsonrpc": "2.0", "id": 2, "result": reply,
                    }).encode())
                with patch.object(sys, "argv", args + flags), \
                        patch.object(CLIENT, "authorize", return_value=("private", "private")) as auth, \
                        patch.object(CLIENT, "exchange", return_value="never-share"), \
                        patch.object(CLIENT, "initialize"), patch.object(CLIENT, "post", side_effect=[response]):
                    self.assertEqual(CLIENT.main(), 2)
                    if label == "incompatible options":
                        auth.assert_not_called()
                self.assertEqual(json.loads(out.getvalue()) if out.getvalue() else None, expected)
                self.assertNotIn("never-share", out.getvalue() + err.getvalue())

    def test_mixed_catalogue_summary_preserves_empty_and_unavailable_without_titles(self):
        sonarr = "arr-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        radarr = "arr-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
        args = ["arrpilot-mcp-check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp", "--mixed-catalogue",
                "--sonarr-source", sonarr, "--radarr-source", radarr,
                "--films-page", "2", "--title", "never-share", "--summary"]
        series = {"state": "observed", "kind": "sonarr", "page": 1, "nextPage": None,
                  "totalMatches": 1, "fileCounts": {"reported": 0, "none": 0, "unknown": 1},
                  "rows": [{"title": "never-share", "year": 2024, "monitored": True, "files": "unknown"}]}
        reply = {"state": "partial", "series": series, "films": {"state": "unavailable"}}
        with patch.object(sys, "argv", args), contextlib.redirect_stdout(io.StringIO()) as out, \
                patch.object(CLIENT, "authorize", return_value=("private", "private")), \
                patch.object(CLIENT, "exchange", return_value="token"), patch.object(CLIENT, "initialize"), \
                patch.object(CLIENT, "rpc", return_value={"structuredContent": reply}) as rpc:
            self.assertEqual(CLIENT.main(), 0)
        self.assertEqual(rpc.call_args.args[3], {"name": "read_local_arr_mixed_catalogue",
                         "arguments": {"sonarrSource": sonarr, "radarrSource": radarr,
                                       "seriesPage": 1, "filmsPage": 2, "title": "never-share"}})
        self.assertNotIn("never-share", out.getvalue())
        self.assertNotIn("rows", json.loads(out.getvalue())["series"])
        self.assertEqual(json.loads(out.getvalue())["films"], {"state": "unavailable"})
        for flags in (["--series-page", "0"], ["--period", "today"], ["--check-hidden-source"], ["--release-dates"]):
            with patch.object(sys, "argv", args + flags), contextlib.redirect_stderr(io.StringIO()), \
                    patch.object(CLIENT, "authorize") as authorize:
                self.assertEqual(CLIENT.main(), 2)
                authorize.assert_not_called()

    def test_mixed_catalogue_refuses_inconsistent_state_or_fields(self):
        unavailable = {"state": "unavailable"}
        for reply in (
                {"state": "observed", "series": unavailable, "films": unavailable},
                {"state": "unavailable", "series": dict(unavailable, url="private"), "films": unavailable},
                {"state": "partial", "series": {"state": "observed", "kind": "radarr", "page": 1,
                 "totalMatches": 0, "nextPage": None, "rows": [], "fileCounts": {}}, "films": unavailable}):
            with patch.object(CLIENT, "initialize"), \
                    patch.object(CLIENT, "rpc", return_value={"structuredContent": reply}), \
                    self.assertRaises(CLIENT.Refused):
                CLIENT.read_mixed_catalogue(48902, "token", "sonarr", "radarr", 1, 1, summary=True)

    def test_work_catalogue_summary_drops_copies_and_identifiers(self):
        first = "arr-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        second = "arr-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
        args = ["arrpilot-mcp-check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp", "--work-catalogue",
                "--first-source", first, "--second-source", second, "--summary"]
        copy = {"sourceSlot": 1, "title": "never-share", "year": 2024,
                "monitored": True, "files": "reported"}
        work = {"kind": "radarr", "identity": {"service": "tmdb", "id": 321}, "copies": [copy]}
        expected = {"state": "partial", "sources": ["observed", "unavailable"],
                    "page": 1, "nextPage": None, "totalGroups": 1, "totalCopies": 1}
        reply = dict(expected, rows=[work])
        with patch.object(sys, "argv", args), contextlib.redirect_stdout(io.StringIO()) as out, \
                patch.object(CLIENT, "authorize", return_value=("private", "private")), \
                patch.object(CLIENT, "exchange", return_value="token"), patch.object(CLIENT, "initialize"), \
                patch.object(CLIENT, "rpc", return_value={"structuredContent": reply}) as rpc:
            self.assertEqual(CLIENT.main(), 0)
        self.assertEqual(json.loads(out.getvalue()), expected)
        self.assertEqual(rpc.call_args.args[3], {"name": "read_local_arr_work_catalogue",
                         "arguments": {"firstSource": first, "secondSource": second, "page": 1}})
        for flags in (["--first-source", second], ["--page", "53"], ["--release-dates"], ["--series-page", "2"]):
            with patch.object(sys, "argv", args + flags), contextlib.redirect_stderr(io.StringIO()), \
                    patch.object(CLIENT, "authorize") as authorize:
                self.assertEqual(CLIENT.main(), 2)
                authorize.assert_not_called()
        for malformed in (dict(reply, state="observed"), dict(reply, extra="never-share"),
                          dict(reply, totalCopies=2),
                          dict(reply, rows=[dict(work, copies=[dict(copy, sourceSlot=2)])])):
            with patch.object(CLIENT, "initialize"), \
                    patch.object(CLIENT, "rpc", return_value={"structuredContent": malformed}), \
                    self.assertRaises(CLIENT.Refused):
                CLIENT.read_work_catalogue(48902, "token", first, second, 1, summary=True)

    def test_work_source_limits_do_not_include_other_failure_details(self):
        reply = {"state": "partial", "sources": ["observed", "unavailable"],
                 "page": 1, "nextPage": None, "totalGroups": 0, "totalCopies": 0,
                 "rows": []}
        def read(result, requested=True):
            with patch.object(CLIENT, "initialize"), patch.object(
                    CLIENT, "rpc", return_value={"structuredContent": result}) as rpc:
                value = CLIENT.read_work_catalogue(
                    48902, "token", "first", "second", 1, summary=True,
                    filters={"includeSourceLimits": True} if requested else None)
                self.assertEqual(rpc.call_args.args[3]["arguments"].get("includeSourceLimits"),
                                 True if requested else None)
                return value
        for limits in ([None, "catalogue-too-large"], [None, None]):
            self.assertEqual(read(dict(reply, sourceLimits=limits))["sourceLimits"], limits)
        for malformed in (reply, dict(reply, sourceLimits=[]),
                          dict(reply, sourceLimits=["catalogue-too-large", None]),
                          dict(reply, sourceLimits=[None, "private failure detail"])):
            with self.assertRaises(CLIENT.Refused):
                read(malformed)
        with self.assertRaises(CLIENT.Refused):
            read(dict(reply, sourceLimits=[None, None]), False)

    def test_work_counts_are_opt_in_and_partial_not_unavailable(self):
        counts = {"fileReported": 0, "allMatchingCopiesReportNoFile": 0,
                  "insufficientEvidence": 0}
        for state, sources in (("partial", ["observed", "unavailable"]),
                               ("observed", ["observed", "observed"]),
                               ("unavailable", ["unavailable", "unavailable"])):
            reply = {"state": state, "sources": sources, "page": 1, "nextPage": None,
                     "totalGroups": 0, "totalCopies": 0, "rows": []}
            valid = reply if state == "unavailable" else dict(reply, workCounts=counts)
            def read(response, requested=True):
                with patch.object(CLIENT, "initialize"), patch.object(
                        CLIENT, "rpc", return_value={"structuredContent": response}) as rpc:
                    result = CLIENT.read_work_catalogue(
                        48902, "token", "first", "second", 1, summary=True,
                        filters={"includeWorkCounts": True} if requested else None)
                    self.assertEqual(rpc.call_args.args[3]["arguments"].get("includeWorkCounts"),
                                     True if requested else None)
                    return result

            summary = read(valid)
            self.assertNotIn("rows", summary)
            self.assertEqual(summary.get("workCounts"), valid.get("workCounts"))
            invalid = (dict(reply, workCounts=counts),) if state == "unavailable" else (
                reply, dict(reply, workCounts=dict(counts, fileReported=True)),
                dict(reply, workCounts=dict(counts, fileReported=1)))
            for malformed in invalid:
                with self.assertRaises(CLIENT.Refused):
                    read(malformed)
            with self.assertRaises(CLIENT.Refused):
                read(dict(reply, workCounts=counts), False)

    def test_work_catalogue_resolution_requires_opt_in_and_matching_copy(self):
        first = "arr-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        second = "arr-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
        args = ["arrpilot-mcp-check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp", "--work-catalogue",
                "--first-source", first, "--second-source", second, "--include-resolution", "--resolution", "2160"]
        copy = {"sourceSlot": 1, "title": "Synthetic", "year": 2024,
                "monitored": True, "files": "reported", "reportedResolution": 2160}
        work = {"kind": "radarr", "identity": None, "copies": [copy]}
        reply = {"state": "partial", "sources": ["observed", "unavailable"],
                 "page": 1, "nextPage": None, "totalGroups": 1, "totalCopies": 1, "rows": [work]}
        with patch.object(sys, "argv", args), contextlib.redirect_stdout(io.StringIO()) as out, \
                patch.object(CLIENT, "authorize", return_value=("private", "private")), \
                patch.object(CLIENT, "exchange", return_value="token"), patch.object(CLIENT, "initialize"), \
                patch.object(CLIENT, "rpc", return_value={"structuredContent": reply}) as rpc:
            self.assertEqual(CLIENT.main(), 0)
        self.assertEqual(json.loads(out.getvalue()), reply)
        self.assertIs(rpc.call_args.args[3]["arguments"]["includeResolution"], True)
        self.assertEqual(rpc.call_args.args[3]["arguments"]["resolution"], 2160)
        with patch.object(sys, "argv", args + ["--summary"]), contextlib.redirect_stderr(io.StringIO()), \
                patch.object(CLIENT, "authorize") as authorize:
            self.assertEqual(CLIENT.main(), 2)
            authorize.assert_not_called()
        with patch.object(CLIENT, "initialize"), \
                patch.object(CLIENT, "rpc", return_value={"structuredContent": reply}), \
                self.assertRaises(CLIENT.Refused):
            CLIENT.read_work_catalogue(48902, "token", first, second, 1,
                                       filters={"resolution": "unknown"}, include_resolution=True)
        for row, option in (
            (work, False),
            (dict(work, kind="sonarr"), True),
            (dict(work, copies=[dict(copy, files="none")]), True),
            (dict(work, copies=[dict(copy, reportedResolution=777)]), True),
            (dict(work, copies=[{k: v for k, v in copy.items() if k != "reportedResolution"}]), True),
        ):
            with patch.object(CLIENT, "initialize"), \
                    patch.object(CLIENT, "rpc", return_value={"structuredContent": dict(reply, rows=[row])}), \
                    self.assertRaises(CLIENT.Refused):
                CLIENT.read_work_catalogue(48902, "token", first, second, 1, include_resolution=option)

    def test_compare_files_preserves_declared_sizes_and_dates_only_for_observed_slots(self):
        first = "arr-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        second = "arr-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
        args = ["arrpilot-mcp-check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp", "--work-catalogue",
                "--first-source", first, "--second-source", second, "--compare-files"]
        instant = "2026-12-20T09:45:00.001Z"
        copy = {"sourceSlot": 1, "title": "Synthetic", "year": 2024, "monitored": True,
                "files": "reported", "reportedResolution": 2160, "reportedFileBytes": 5368709120}
        work = {"kind": "radarr", "identity": None, "copies": [copy]}
        reply = {"state": "partial", "sources": ["observed", "unavailable"], "observedAt": [instant, None],
                 "page": 1, "nextPage": None, "totalGroups": 1, "totalCopies": 1, "rows": [work]}
        with patch.object(sys, "argv", args), contextlib.redirect_stdout(io.StringIO()) as out, \
                patch.object(CLIENT, "authorize", return_value=("private", "private")), \
                patch.object(CLIENT, "exchange", return_value="token"), patch.object(CLIENT, "initialize"), \
                patch.object(CLIENT, "rpc", return_value={"structuredContent": reply}) as rpc:
            self.assertEqual(CLIENT.main(), 0)
        self.assertEqual(json.loads(out.getvalue()), reply)
        self.assertEqual(rpc.call_args.args[3]["arguments"], {
            "firstSource": first, "secondSource": second, "page": 1,
            "includeResolution": True, "includeFileSize": True, "includeObservedAt": True,
        })
        for malformed in (
            dict(reply, observedAt=[instant, instant]),
            dict(reply, observedAt=["2026-02-31T12:00:00.000Z", None]),
            dict(reply, observedAt=[None, None]),
            dict(reply, totalBytes=5368709120),
            dict(reply, rows=[dict(work, copies=[dict(copy, reportedFileBytes=2**53)])]),
        ):
            with patch.object(CLIENT, "initialize"), \
                    patch.object(CLIENT, "rpc", return_value={"structuredContent": malformed}), \
                    self.assertRaises(CLIENT.Refused):
                CLIENT.read_work_catalogue(48902, "token", first, second, 1, compare_files=True)
        with patch.object(sys, "argv", args + ["--summary"]), contextlib.redirect_stderr(io.StringIO()), \
                patch.object(CLIENT, "authorize") as authorize:
            self.assertEqual(CLIENT.main(), 2)
            authorize.assert_not_called()

    def test_work_copy_filter_checks_slots_without_disclosing_selected_works(self):
        first = "arr-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        second = "arr-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
        base = ["arrpilot-mcp-check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp"]
        args = base + ["--work-catalogue", "--first-source", first, "--second-source", second,
                       "--copies", "multiple-sources", "--summary"]
        copy = {"sourceSlot": 1, "title": "Synthetic", "year": 2024,
                "monitored": True, "files": "reported"}
        work = {"kind": "radarr", "identity": {"service": "tmdb", "id": 321},
                "copies": [copy, dict(copy, sourceSlot=2)]}
        meta = {"state": "observed", "sources": ["observed", "observed"],
                "page": 1, "nextPage": None, "totalGroups": 1, "totalCopies": 2}
        reply = dict(meta, rows=[work])
        with patch.object(sys, "argv", args), contextlib.redirect_stdout(io.StringIO()) as out, \
                patch.object(CLIENT, "authorize", return_value=("private", "private")), \
                patch.object(CLIENT, "exchange", return_value="token"), patch.object(CLIENT, "initialize"), \
                patch.object(CLIENT, "rpc", return_value={"structuredContent": reply}) as rpc:
            self.assertEqual(CLIENT.main(), 0)
        self.assertEqual(json.loads(out.getvalue()), meta)
        self.assertEqual(rpc.call_args.args[3]["arguments"]["copies"], "multiple-sources")
        with patch.object(sys, "argv", base + ["--source", first, "--copies", "multiple"]), \
                contextlib.redirect_stderr(io.StringIO()), patch.object(CLIENT, "authorize") as authorize:
            self.assertEqual(CLIENT.main(), 2)
            authorize.assert_not_called()
        for malformed in (
            dict(reply, rows=[dict(work, copies=[copy, dict(copy, title="Another")])]),
            dict(reply, state="partial", sources=["observed", "unavailable"]),
            dict(reply, rows=[], totalGroups=1, totalCopies=1, page=2),
        ):
            with patch.object(CLIENT, "initialize"), \
                    patch.object(CLIENT, "rpc", return_value={"structuredContent": malformed}), \
                    self.assertRaises(CLIENT.Refused):
                CLIENT.read_work_catalogue(48902, "token", first, second, malformed["page"],
                                           filters={"copies": "multiple-sources"}, summary=True)
        for state, sources in (("partial", ["observed", "unavailable"]),
                               ("observed", ["observed", "observed"])):
            empty = dict(meta, state=state, sources=sources, totalGroups=0, totalCopies=0)
            with patch.object(CLIENT, "initialize"), \
                    patch.object(CLIENT, "rpc", return_value={"structuredContent": dict(empty, rows=[])}):
                self.assertEqual(CLIENT.read_work_catalogue(
                    48902, "token", first, second, 1, filters={"copies": "multiple-sources"},
                    summary=True), empty)

    def test_only_exact_loopback_endpoint_is_accepted(self):
        for endpoint in ("http://localhost:48900/mcp", "http://127.0.0.1:48900/mcp?x=1",
                         "http://other@127.0.0.1:48900/mcp", "http://127.0.0.1:65536/mcp",
                         "http://[::1]:48900/mcp"):
            with self.subTest(endpoint=endpoint), self.assertRaises(CLIENT.Refused):
                CLIENT.loopback_port(endpoint, "/mcp")
        self.assertEqual(CLIENT.loopback_port("http://127.0.0.1:48900/mcp", "/mcp"), 48900)

    def test_oauth_callback_rejects_wrong_host_state_path_and_issuer(self):
        from types import SimpleNamespace
        from http.client import parse_headers
        handler = object.__new__(CLIENT.BrowserReturn)
        handler.server = SimpleNamespace(
            deadline=monotonic() + 10, server_port=48900, state="fixed-state",
            issuer="http://127.0.0.1:48901", code=None, denied=False)
        handler.reply = lambda status, message: status

        def send(path, host="127.0.0.1:48900"):
            handler.path = path
            handler.headers = parse_headers(io.BytesIO(f"Host: {host}\r\n\r\n".encode()))
            return handler.do_GET()

        endpoints = [
            ("/wrong?state=fixed-state&code=a", "127.0.0.1:48900"),
            ("/client-callback?state=fixed-state&code=a", "localhost:48900"),
            ("/client-callback?state=wrong&code=a", "127.0.0.1:48900"),
            ("/client-callback?state=fixed-state&code=a&code=b", "127.0.0.1:48900"),
            ("/client-callback?state=fixed-state&code=a&iss=http://127.0.0.1:48910",
             "127.0.0.1:48900"),
        ]
        for path, host in endpoints:
            self.assertEqual(send(path, host), 400)
            self.assertIsNone(handler.server.code)
        self.assertEqual(send("/client-callback?state=fixed-state&code=good-code"), 200)
        self.assertEqual(handler.server.code, "good-code")
        handler.server.code = None
        self.assertEqual(send("/client-callback?state=fixed-state&error=access_denied"), 200)
        self.assertTrue(handler.server.denied)
        self.assertIsNone(handler.server.code)

    def test_mcp_reads_one_page_and_discards_extra_fields(self):
        fake = [
            ("application/json", b'{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25"}}'),
            ("application/json", b""),
            ("text/event-stream", b'event: message\r\ndata: {"jsonrpc":"2.0","id":2,"result":'
             b'{"structuredContent":{"state":"observed","page":1,"nextPage":2,'
             b'"rows":[{"title":"Test","year":2024,"monitored":true,"files":"unknown",'
             b'"extra":"internal"}]}}}\r\n\r\n'),
        ]
        with patch.object(CLIENT, "post", side_effect=fake) as post:
            self.assertEqual(CLIENT.read_page(48900, "token", "draft", 1), {
                "page": 1, "nextPage": 2, "rows": [
                    {"title": "Test", "year": 2024, "monitored": True, "files": "unknown"}],
            })
            sent = [json.loads(c.args[2]) for c in post.call_args_list]
            self.assertEqual([x["method"] for x in sent],
                             ["initialize", "notifications/initialized", "tools/call"])
            self.assertEqual(sent[-1]["params"], {
                "name": "read_local_arr_catalogue_page",
                "arguments": {"source": "draft", "page": 1}})
            self.assertEqual([c.kwargs["expected"] for c in post.call_args_list], [200, 202, 200])

    def test_refused_source_does_not_display_server_error(self):
        with patch.object(CLIENT, "post", return_value=("application/json",
                b'{"jsonrpc":"2.0","id":2,"result":{"isError":true,"content":[{"text":"private"}]}}')):
            with self.assertRaisesRegex(CLIENT.Refused, "catalogue n.est pas accessible"):
                CLIENT.rpc(48900, "token", "tools/call", {}, message_id=2)


    def test_agenda_dates_are_exact_and_bounded(self):
        self.assertEqual(CLIENT.agenda_window("2026-12-15", "2027-01-14"),
                         {"from": "2026-12-15", "to": "2027-01-14"})
        for start, end in [(None, "2024-01-02"), ("2024-1-01", "2024-01-02"),
                           ("2025-02-29", "2025-03-01"), ("2024-01-01", "2024-02-01"),
                           ("2024-01-02", "2024-01-01")]:
            with self.subTest(start=start, end=end), self.assertRaises(CLIENT.Refused):
                CLIENT.agenda_window(start, end)

    def test_agenda_utc_shortcuts_have_inclusive_bounds_across_year_and_leap_day(self):
        day = CLIENT.date(2026, 12, 31)
        expected = {
            "today": ("2026-12-31", "2026-12-31"),
            "tomorrow": ("2027-01-01", "2027-01-01"),
            "next-7-days": ("2026-12-31", "2027-01-06"),
            "next-31-days": ("2026-12-31", "2027-01-30"),
        }
        for period, (first, last) in expected.items():
            with self.subTest(period=period):
                self.assertEqual(CLIENT.requested_agenda_window(None, None, period, today=day),
                                 {"from": first, "to": last})
        self.assertEqual(CLIENT.requested_agenda_window(None, None, "tomorrow",
                         today=CLIENT.date(2028, 2, 28))["to"], "2028-02-29")
        for first, last in (("2026-12-31", "2027-01-01"), ("2026-12-31", None),
                            (None, "2027-01-01")):
            with self.assertRaises(CLIENT.Refused):
                CLIENT.requested_agenda_window(first, last, "today", today=day)

    def test_agenda_command_does_not_authorize_invalid_arguments(self):
        base = ["check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp"]
        source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1"
        for options in (["--source", source, "--from", "2024-01-02"],
                        ["--agenda", "--sonarr-source", source, "--radarr-source", source],
                        ["--agenda", "--sonarr-source", source,
                         "--radarr-source", source[:-1] + "2", "--from", "bad"]):
            with (self.subTest(options=options), patch.object(CLIENT.sys, "argv", base + options),
                  patch.object(CLIENT, "authorize") as authorize, patch("sys.stderr", new=io.StringIO())):
                self.assertEqual(CLIENT.main(), 2)
                authorize.assert_not_called()

    def test_agenda_reports_partial_without_exposing_other_metadata(self):
        movie = {"kind": "movie-release", "title": "Film fictif", "year": 2024,
                 "day": "2024-01-02", "releaseKind": "theatricalOn",
                 "monitored": True, "hasFile": False}
        page = {"state": "partial", "sources": {"sonarr": "unavailable", "radarr": "observed"},
                "page": 1, "nextPage": None, "totalMatches": 1,
                "rows": [dict(movie, path="/internal", airDateUtc="private")],
                "token": "private"}
        window = {"from": "2024-01-02", "to": "2024-01-09"}
        with patch.object(CLIENT, "rpc", side_effect=[
                {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": page}]) as rpc:
            answer = CLIENT.read_agenda(48901, "token", "sonarr", "radarr", window, 1)
        self.assertEqual(answer, {key: value for key, value in dict(page, rows=[movie]).items()
                                  if key != "token"})
        self.assertEqual(rpc.call_args.args[3], {
            "name": "read_local_arr_agenda",
            "arguments": {"sonarrSource": "sonarr", "radarrSource": "radarr",
                          "window": window, "page": 1}})

    def test_agenda_file_filter_validates_selected_evidence(self):
        window = {"from": "2024-01-02", "to": "2024-01-09"}
        episode = {"kind": "episode", "seriesTitle": "Fictif", "episodeTitle": None,
                   "seasonNumber": 1, "episodeNumber": 2, "day": "2024-01-02",
                   "airDateUtc": "2024-01-02T20:00:00.000Z", "monitored": True, "hasFile": None}
        page = {"state": "partial", "sources": {"sonarr": "observed", "radarr": "unavailable"},
                "page": 1, "nextPage": None, "totalMatches": 1, "rows": [episode]}
        def read(state):
            with patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": page}]) as rpc:
                value = CLIENT.read_agenda(48901, "token", "sonarr", "radarr", window, 1, state)
                self.assertEqual(rpc.call_args.args[3]["arguments"]["fileState"], state)
                return value
        self.assertEqual(read("unknown")["rows"], [episode])
        for state in ("reported", "none"):
            with self.assertRaises(CLIENT.Refused):
                read(state)

    def test_agenda_event_kind_does_not_change_partial_status(self):
        window = {"from": "2024-01-02", "to": "2024-01-09"}
        film = {"kind": "movie-release", "title": "Fictif", "year": 2024,
                "day": "2024-01-02", "monitored": True, "hasFile": False,
                "releaseKind": "digitalOn"}
        result = {"state": "partial", "sources": {"sonarr": "unavailable", "radarr": "observed"},
                  "page": 1, "nextPage": None, "totalMatches": 1, "rows": [film]}
        for kind in ("episode", "movie-release", "theatricalOn", "digitalOn", "physicalOn"):
            with self.subTest(kind=kind), patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": result}]) as rpc:
                if kind in ("movie-release", "digitalOn"):
                    reading = CLIENT.read_agenda(48901, "token", "sonarr", "radarr", window, 1, None, kind)
                    self.assertEqual(reading["state"], "partial")
                    self.assertEqual(reading["rows"], [film])
                else:
                    with self.assertRaises(CLIENT.Refused):
                        CLIENT.read_agenda(48901, "token", "sonarr", "radarr", window, 1, None, kind)
                self.assertEqual(rpc.call_args.args[3]["arguments"]["eventKind"], kind)

    def test_agenda_keeps_unavailable_and_empty_distinct_and_rejects_bad_rows(self):
        window = {"from": "2024-01-02", "to": "2024-01-09"}
        empty = {"state": "observed", "sources": {"sonarr": "observed", "radarr": "observed"},
                 "page": 1, "nextPage": None, "totalMatches": 0, "rows": []}
        offline = dict(empty, state="unavailable",
                       sources={"sonarr": "unavailable", "radarr": "unavailable"})
        episode = {"kind": "episode", "seriesTitle": "Série fictive", "episodeTitle": None,
                   "seasonNumber": 1, "episodeNumber": 2, "day": "2024-01-02",
                   "airDateUtc": "2024-01-02T20:00:00.000Z", "monitored": True, "hasFile": None}
        legitimate = dict(empty, rows=[episode], totalMatches=1)

        def read(page):
            with patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": page}]):
                return CLIENT.read_agenda(48901, "token", "sonarr", "radarr", window, 1)

        for result in (empty, offline, legitimate):
            self.assertEqual(read(result), result)
        for malformed in (dict(offline, rows=[episode], totalMatches=1),
                          dict(empty, nextPage=True), dict(empty, page=True),
                          dict(legitimate, rows=[dict(episode, airDateUtc="2024-01-09T20:00:00Z")]),
                          dict(legitimate, rows=[dict(episode, day="2024-01-01")]),
                          dict(legitimate, rows=[dict(episode, monitored=1)]),
                          dict(legitimate, state="partial",
                               sources={"sonarr": "unavailable", "radarr": "observed"})):
            with self.subTest(malformed=malformed), self.assertRaises(CLIENT.Refused):
                read(malformed)


    def test_catalogue_facets_validate_rows_and_return_a_redacted_total(self):
        facets = {"year": 2025, "monitoring": "unmonitored", "fileState": "unknown"}
        row = {"title": "Never echo", "year": 2025, "monitored": False, "files": "unknown"}
        page = {"state": "observed", "kind": "sonarr", "page": 1, "nextPage": None,
                "totalMatches": 1, "rows": [row]}
        def read(result):
            with patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": result}]) as rpc:
                value = CLIENT.read_page(48900, "token", "draft", 1, expected_kind="sonarr",
                                         filters=facets)
                self.assertEqual(rpc.call_args.args[3]["arguments"],
                                 dict(facets, page=1, source="draft"))
                return value
        summary = CLIENT.review_summary(read(page), False, "sonarr")
        self.assertEqual(summary["totalMatches"], 1)
        self.assertNotIn("rows", summary)
        self.assertNotIn("year", summary)
        self.assertEqual(read(dict(page, totalMatches=0, rows=[]))["totalMatches"], 0)
        for bad in (dict(page, totalMatches=2), dict(page, page=True),
                    dict(page, rows=[dict(row, year=2024)]),
                    dict(page, rows=[dict(row, files="none")]),
                    dict(page, rows=[dict(row, monitored=True)])):
            with self.subTest(bad=bad), self.assertRaises(CLIENT.Refused):
                read(bad)


    def test_catalogue_file_counts_cover_other_pages_and_reject_bad_totals(self):
        row = {"title": "Never echo", "year": 2026, "monitored": True, "files": "reported"}
        page = {"state": "observed", "kind": "sonarr", "page": 2, "nextPage": None,
                "totalMatches": 21, "rows": [row],
                "fileCounts": {"reported": 1, "none": 5, "unknown": 15}}
        def read(result):
            with patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": result}]) as rpc:
                report = CLIENT.review_summary(
                    CLIENT.read_page(48900, "token", "draft", 2, file_counts=True), False)
                self.assertEqual(rpc.call_args.args[3]["arguments"],
                                 {"source": "draft", "page": 2, "includeFileCounts": True})
                return report

        self.assertEqual(read(page), {"mode": "catalogue", "state": "observed",
                                      "page": 2, "rowCount": 1, "hasNextPage": False,
                                      "totalMatches": 21, "fileCounts": page["fileCounts"]})
        for bad in (None, {"reported": 0, "none": 6, "unknown": 15},
                    {"reported": False, "none": 6, "unknown": 15},
                    {"reported": 1, "none": 5, "unknown": 14},
                    {**page["fileCounts"], "title": "Never echo"}):
            with self.subTest(bad=bad), self.assertRaises(CLIENT.Refused):
                read(dict(page, fileCounts=bad))

    def test_extended_radarr_quality_pagination_and_redaction(self):
        row = {"title": "Never echo", "year": 2026, "monitored": True, "files": "reported",
               "reportedResolution": 2160, "path": "/private"}
        page = {"state": "observed", "kind": "radarr", "page": 500, "nextPage": None,
                "totalMatches": 10000, "rows": [row] * 20}
        def read(result, resolution=2160):
            with patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": result}]) as rpc:
                value = CLIENT.read_page(48900, "token", "draft", 500, expected_kind="radarr",
                                         filters={"resolution": resolution}, extended_radarr=True)
                self.assertEqual(rpc.call_args.args[3]["arguments"],
                                 {"source": "draft", "page": 500, "extendedRadarr": True,
                                  "resolution": resolution})
                return value
        value = read(page)
        self.assertEqual(value["rows"][0], {k: v for k, v in row.items() if k != "path"})
        summary = CLIENT.review_summary(value, False, "radarr")
        self.assertEqual(summary["totalMatches"], 10000)
        self.assertNotIn("rows", summary)
        self.assertNotIn("resolution", summary)
        unknown = {k: v for k, v in row.items() if k != "reportedResolution"}
        self.assertNotIn("reportedResolution", read(dict(page, rows=[unknown] * 20),
                                                    resolution="unknown")["rows"][0])
        for bad in (dict(page, kind="sonarr"), dict(page, totalMatches=10001),
                    dict(page, rows=[dict(row, reportedResolution=True)] * 20),
                    dict(page, rows=[dict(row, reportedResolution=1080)] * 20),
                    dict(page, rows=[dict(row, files="none")] * 20),
                    dict(page, rows=[unknown] * 20)):
            with self.subTest(bad=bad), self.assertRaises(CLIENT.Refused):
                read(bad)
        with self.assertRaises(CLIENT.Refused):
            read(page, resolution="unknown")

    def test_extended_radarr_cli_requires_single_movie_source(self):
        source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1"
        base = ["check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp"]
        options = ["--source", source, "--extended-radarr", "--page", "500",
                   "--resolution", "2160", "--summary"]
        result = {"totalMatches": 10000, "rows": [{}] * 20, "page": 500, "nextPage": None}
        with (patch.object(CLIENT.sys, "argv", base + options),
              patch.object(CLIENT, "authorize", return_value=("private code", "local redirect")),
              patch.object(CLIENT, "exchange", return_value="private token"),
              patch.object(CLIENT, "read_page", return_value=result) as read,
              patch("sys.stdout", new=io.StringIO()) as output):
            self.assertEqual(CLIENT.main(), 0)
            self.assertEqual(read.call_args.args[2:], (source, 500, None, "radarr", False,
                             None, {"resolution": 2160}, False, True, False))
            self.assertEqual(json.loads(output.getvalue())["sourceKind"], "radarr")
        for options in (["--source", source, "--resolution", "2160"],
                        ["--source", source, "--extended-radarr", "--page", "501"],
                        ["--source", source, "--extended-radarr", "--expect-kind", "sonarr"],
                        ["--source", source, "--extended-radarr", "--episodes-tvdb", "1"]):
            with (self.subTest(options=options), patch.object(CLIENT.sys, "argv", base + options),
                  patch.object(CLIENT, "authorize") as authorize, patch("sys.stderr", new=io.StringIO())):
                self.assertNotEqual(CLIENT.main(), 0)
                authorize.assert_not_called()

    def test_radarr_release_window_validates_dates_and_type(self):
        window = CLIENT.movie_release_window("2025-03-01", "2025-03-01", "digital")
        self.assertEqual(window, {"from": "2025-03-01", "to": "2025-03-01", "kind": "digitalOn"})
        row = {"title": "Film", "year": 2025, "monitored": True, "files": "none",
               "releaseDates": {"digitalOn": "2025-03-01"}, "path": "/private"}
        page = {"state": "observed", "kind": "radarr", "page": 1, "nextPage": None,
                "totalMatches": 1, "rows": [row],
                "releaseCoverage": {"considered": 4, "outside": 1, "missing": 2}}
        def read(result):
            with patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": result}]) as rpc:
                answer = CLIENT.read_page(48900, "token", "draft", 1, "tmdb:401", "radarr", True, window)
                self.assertEqual(rpc.call_args.args[3]["arguments"]["releaseWindow"], window)
                self.assertTrue(rpc.call_args.args[3]["arguments"]["includeReleaseCoverage"])
                return answer

        self.assertEqual(read(page)["rows"], [{key: value for key, value in row.items() if key != "path"}])
        self.assertEqual(CLIENT.review_summary(read(page), False)["releaseCoverage"],
                         {"considered": 4, "outside": 1, "missing": 2})
        for bad in (dict(page, kind="sonarr"),
                    dict(page, releaseCoverage={"considered": 3, "outside": 1, "missing": 2}),
                    dict(page, releaseCoverage={"considered": 4, "outside": True, "missing": 2}),
                    dict(page, releaseCoverage={"considered": 4, "outside": 1, "missing": 2, "path": "/private"}),
                    dict(page, rows=[dict(row, releaseDates={"digitalOn": "2025-02-28"})]),
                    dict(page, rows=[dict(row, releaseDates={"physicalOn": "2025-03-01"})])):
            with self.subTest(bad=bad), self.assertRaises(CLIENT.Refused):
                read(bad)
        for start, end in (("2024-01-01", "2025-01-01"), ("2025-03-02", "2025-03-01"),
                           ("2025-03-01", None)):
            with self.assertRaises(CLIENT.Refused):
                CLIENT.movie_release_window(start, end, None)

    def test_episode_read_is_bound_to_exact_sonarr_identity(self):
        ref = "eps_" + "a" * 43
        selection = {"state": "observed", "kind": "sonarr", "page": 1,
                     "nextPage": None, "totalMatches": 1, "rows": [{"episodeRef": ref}]}
        result = {"state": "observed", "page": 1, "season": 0, "totalMatches": 1, "nextPage": None,
                  "rows": [{"seasonNumber": 0, "episodeNumber": 1, "title": "Bonus",
                            "hasFile": None, "monitored": False, "path": "/private"}]}
        with patch.object(CLIENT, "rpc", side_effect=[
                {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": selection},
                {"structuredContent": result}]) as rpc:
            answer = CLIENT.read_episodes(48900, "token", "draft", 401, 0, 1)
        self.assertEqual(rpc.call_args_list[-2].args[3], {
            "name": CLIENT.TOOL, "arguments": {
                "source": "draft", "title": "tvdb:401", "page": 1, "includeEpisodeRefs": True,
            }})
        self.assertEqual(rpc.call_args.args[3]["arguments"], {
            "source": "draft", "episodeRef": ref, "page": 1, "season": 0,
        })
        self.assertNotIn("private", json.dumps(answer))
        self.assertNotIn(ref, json.dumps(answer))
        for bad in (dict(selection, kind="radarr"), dict(selection, totalMatches=2),
                    dict(selection, rows=[{"episodeRef": "invalid"}])):
            with patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": bad}]) as rpc:
                with self.assertRaises(CLIENT.Refused):
                    CLIENT.read_episodes(48900, "token", "draft", 401, 0, 1)
                self.assertEqual(rpc.call_count, 3)

    def test_season_status_is_not_derived_from_current_page(self):
        specials = {"seasonNumber": 0, "total": 1, "reported": 0, "noFileAired": 0,
                    "noFileFuture": 0, "noFileDateUnknown": 0, "unknown": 1}
        season = {"seasonNumber": 1, "total": 26, "reported": 20, "noFileAired": 3,
                  "noFileFuture": 1, "noFileDateUnknown": 1, "unknown": 1}
        result = {"seasons": [0, 1], "seasonCoverage": [specials, dict(season, path="/private")],
                  "page": 2, "rows": [], "totalMatches": 26}
        self.assertEqual(CLIENT.validated_season_status(result, 1), [season])
        self.assertEqual(CLIENT.validated_season_status(
            dict(result, totalMatches=3), 1, missing_aired=True), [season])
        with self.assertRaises(CLIENT.Refused):
            CLIENT.validated_season_status(result, 1, missing_aired=True)
        self.assertEqual(CLIENT.validated_season_status(dict(result, totalMatches=0), 2), [])
        self.assertEqual(CLIENT.validated_season_status(dict(result, totalMatches=27), None),
                         [specials, season])
        for bad in (dict(result, totalMatches=25), dict(result, seasons=[1, 0]),
                    dict(result, seasonCoverage=[specials, dict(season, reported=True)]),
                    dict(result, seasonCoverage=[specials, dict(season, seasonNumber=0)])):
            with self.subTest(bad=bad), self.assertRaises(CLIENT.Refused):
                CLIENT.validated_season_status(bad, 1)

    def test_empty_catalogue_still_verifies_expected_source_kind(self):
        for kind, expected, accepted in (
            ("radarr", "radarr", True),
            ("sonarr", "radarr", False),
            (None, "sonarr", False),
        ):
            with self.subTest(kind=kind, expected=expected), patch.object(CLIENT, "rpc", side_effect=[
                    {"protocolVersion": CLIENT.VERSION}, None, {"structuredContent": {
                        "state": "observed", "kind": kind, "page": 1, "rows": [], "nextPage": None,
                    }}]):
                if accepted:
                    page = CLIENT.read_page(48900, "token", "draft", 1, expected_kind=expected)
                    self.assertEqual(page["rows"], [])
                else:
                    with self.assertRaisesRegex(CLIENT.Refused, "Type de source inattendu"):
                        CLIENT.read_page(48900, "token", "draft", 1, expected_kind=expected)

    def test_summary_cli_reports_only_validated_counts_and_statuses(self):
        base = ["check", "--issuer", "http://127.0.0.1:48901",
                "--resource", "http://127.0.0.1:48902/mcp", "--summary"]
        source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1"
        for options, result, want in (
            (["--source", source, "--title", "private query", "--expect-kind", "radarr"],
             {"page": 1, "nextPage": None, "rows": []},
             {"mode": "catalogue", "state": "observed", "page": 1,
              "rowCount": 0, "hasNextPage": False, "sourceKind": "radarr"}),
            (["--agenda", "--sonarr-source", source, "--radarr-source", source[:-1] + "2",
              "--from", "2024-01-02", "--to", "2024-01-09"],
             {"state": "partial", "page": 1, "nextPage": 2,
              "sources": {"sonarr": "observed", "radarr": "unavailable"},
              "rows": [{"seriesTitle": "private name", "airDateUtc": "private date"}]},
             {"mode": "agenda", "state": "partial", "page": 1, "rowCount": 1,
              "hasNextPage": True, "sources": {"sonarr": "observed", "radarr": "unavailable"}}),
        ):
            with (self.subTest(options=options), patch.object(CLIENT.sys, "argv", base + options),
                  patch.object(CLIENT, "authorize", return_value=("private code", "local redirect")),
                  patch.object(CLIENT, "exchange", return_value="private token"),
                  patch.object(CLIENT, "read_page", return_value=result),
                  patch.object(CLIENT, "read_agenda", return_value=result),
                  patch("sys.stdout", new=io.StringIO()) as output):
                self.assertEqual(CLIENT.main(), 0)
                self.assertEqual(json.loads(output.getvalue()), want)


if __name__ == "__main__":
    unittest.main()
