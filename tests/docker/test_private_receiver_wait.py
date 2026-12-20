import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path


WAIT = Path(__file__).with_name("wait-private-receiver.sh").resolve()
SOCKET = "unix:///private/receiver.sock"
EXPECTED = "/private/receiver/data"
PRODUCER = "/private/producer/data"


class PrivateReceiverWait(unittest.TestCase):
    def run_wait(self, responses, expected=EXPECTED, producer=PRODUCER):
        with tempfile.TemporaryDirectory() as work:
            directory = Path(work)
            state = directory / "calls"
            stub = directory / "docker"
            stub.write_text("""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
assert sys.argv[1:] == ["--host", os.environ["TEST_SOCKET"], "info", "--format", "{{.DockerRootDir}}"]
state = Path(os.environ["TEST_CALLS"])
n = int(state.read_text()) if state.exists() else 0
state.write_text(str(n + 1))
reply = json.loads(os.environ["TEST_REPLIES"])[n]
if reply is None:
    sys.exit(1)
print(reply)
""")
            stub.chmod(0o700)
            result = subprocess.run(
                ["bash", "-ec", 'source "$1"; wait_for_private_receiver "$2" "$3" "$4" "$5" 0',
                 "fixture", str(WAIT), SOCKET, expected, producer, str(len(responses))],
                env={**os.environ, "PATH": f"{directory}:{os.environ['PATH']}",
                     "TEST_SOCKET": SOCKET, "TEST_REPLIES": json.dumps(responses),
                     "TEST_CALLS": str(state)},
                capture_output=True, timeout=10,
            )
            return result, int(state.read_text()) if state.exists() else 0

    def test_waits_for_exact_nonempty_receiver_root(self):
        result, calls = self.run_wait([None, "", EXPECTED])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(calls, 3)

    def test_wrong_nonempty_root_refuses_without_retry(self):
        for other in (PRODUCER, "/other/data"):
            result, calls = self.run_wait([other, EXPECTED])
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b"unexpected data root", result.stderr)
            self.assertNotIn(other.encode(), result.stderr)
            self.assertEqual(calls, 1)

    def test_empty_and_unreachable_replies_exhaust_the_bound(self):
        result, calls = self.run_wait(["", None, ""])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"within 3 attempts", result.stderr)
        self.assertEqual(calls, 3)

    def test_shared_root_is_refused_before_any_docker_call(self):
        result, calls = self.run_wait([PRODUCER], expected=PRODUCER)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(calls, 0)


if __name__ == "__main__":
    unittest.main()
