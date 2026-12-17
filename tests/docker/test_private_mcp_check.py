import importlib.util
import io
from pathlib import Path
from time import monotonic
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "mcp_check", ROOT / "docker/private-read-kit/arrpilot-mcp-check.py")
CLIENT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CLIENT)


class PrivateMcpCheck(unittest.TestCase):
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
            import json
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


if __name__ == "__main__":
    unittest.main()
