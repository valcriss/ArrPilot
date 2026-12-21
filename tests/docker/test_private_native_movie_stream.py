import io
import json
import unittest

from native_movie_stream import count_movie_stream


class PrivateNativeMovieStream(unittest.TestCase):
    def parse(self, body, chunk=17, **limits):
        buf = io.BytesIO(body)
        return count_movie_stream(lambda n: buf.read(min(n, chunk)), **limits)

    def test_fragmented_utf8_and_string_delimiters(self):
        record = json.dumps({"id": 5, "title": 'é [} " \\', "meta": {"x": [1]}},
                            ensure_ascii=False).encode()
        body = b" [\n" + record + b"]\r\n"
        self.assertEqual(self.parse(body, 1, max_bytes=len(body), max_row_bytes=len(record),
                                    max_rows=1),
                         {"bytes": len(body), "rows": 1, "maxRowBytes": len(record)})

    def test_large_valid_catalogue(self):
        body = json.dumps([{"id": i, "title": "a" * 150} for i in range(1, 10001)]).encode()
        result = self.parse(body, 511)
        self.assertEqual(result["rows"], 10_000)
        self.assertGreater(result["bytes"], 1024 * 1024)
        self.assertLess(result["maxRowBytes"], 200)

    def test_rejects_bad_tail_and_does_not_return_a_partial_tally(self):
        for body in (b'[{"id":1}', b'[{"id":1},]', b'[{"id":1}{}]', b'[{"id":1}] null',
                     b'[{"id":1},{"id":1}]', b'[{"id":true}]', b'[{"id":1,"x":NaN}]',
                     b'[{"id":1,"x":"\xff"}]', b'[{"id":1,"x":[}]', b'[1]', b'{}',
                     b'[{"id":1,"x":' + b'[' * 32 + b'0' + b']' * 32 + b'}]'):
            with self.subTest(body=body), self.assertRaises(ValueError):
                self.parse(body)
        self.assertEqual(self.parse(b"[]")["rows"], 0)

    def test_each_cap_is_enforced(self):
        body = b'[{"id":1},{"id":2}]'
        for limits in ({"max_bytes": len(body) - 1}, {"max_row_bytes": 7}, {"max_rows": 1}):
            with self.subTest(limits=limits), self.assertRaises(ValueError):
                self.parse(body, **limits)
        with self.assertRaises(TimeoutError):
            self.parse(body, deadline=0)
