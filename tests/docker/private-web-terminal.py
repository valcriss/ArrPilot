"""CI-only operator terminal: emit just the validated private origin."""
import errno
import fcntl
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time

ANSI = re.compile(rb"\x1b\[[0-?]*[ -/]*[@-~]")
ORIGIN = re.compile(rb"http://127\.0\.0\.1:([1-9][0-9]{0,4})")
KNOWN_FAILURES = {
    b"requires an interactive terminal": "operator terminal was rejected",
    b"Unable to run the private preview": "private preview initialization was refused",
    b"Stop the regular server": "SQLite volume was not available",
}


def run(command, mcp=False):
    if not command:
        raise RuntimeError("no operator command")
    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.environ["COMPOSE_ANSI"] = "never"
            os.environ["COMPOSE_PROGRESS"] = "plain"
            os.execvp(command[0], command)
        finally:
            os._exit(127)

    ready = False
    reaped = False
    failure = None
    pending = b""
    endpoints = {}
    deadline = time.monotonic() + 30
    try:
        # Docker Compose must see a real, sized terminal throughout the session.
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 120, 0, 0))
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RuntimeError(failure or (
                    "operator did not stop in time" if ready else "operator did not print a private loopback origin"
                ))
            if not select.select([fd], [], [], remaining)[0]:
                continue
            try:
                chunk = os.read(fd, 4096)
            except OSError as exc:
                if exc.errno != errno.EIO:
                    raise
                break
            if not chunk:
                break
            # Bound and redact the transcript. No general output is forwarded.
            lines = (pending + chunk).replace(b"\r", b"\n").split(b"\n")
            pending = lines.pop()[-4096:]
            for line in lines:
                plain = ANSI.sub(b"", line).strip()
                if not ready:
                    for marker, reason in KNOWN_FAILURES.items():
                        if marker in plain:
                            failure = reason
                    if mcp:
                        for label, pattern in (
                            ("web", rb"http://localhost:([1-9][0-9]{0,4})"),
                            ("oauth", rb"OAuth issuer: http://127[.]0[.]0[.]1:([1-9][0-9]{0,4})"),
                            ("mcp", rb"Read-only MCP: http://127[.]0[.]0[.]1:([1-9][0-9]{0,4})/mcp"),
                        ):
                            match = re.fullmatch(pattern, plain)
                            if match and int(match[1]) <= 65535:
                                endpoints[label] = plain.split(b" ")[-1].decode("ascii")
                        if len(endpoints) == 3:
                            if len({item.rsplit(":", 1)[1].split("/")[0] for item in endpoints.values()}) != 3:
                                raise RuntimeError("operator endpoints reused a port")
                            print(" ".join(endpoints[key] for key in ("web", "oauth", "mcp")), flush=True)
                            ready = True
                            deadline = time.monotonic() + 150
                    else:
                        match = ORIGIN.fullmatch(plain)
                        if match and int(match[1]) <= 65535:
                            print(plain.decode("ascii"), flush=True)
                            ready = True
                            deadline = time.monotonic() + 120
        # The PTY may go away just before the process exits.
        while True:
            finished, status = os.waitpid(pid, os.WNOHANG)
            if finished:
                reaped = True
                break
            if time.monotonic() >= deadline:
                raise RuntimeError("operator terminal closed but the process did not stop")
            time.sleep(.025)
        if not ready:
            raise RuntimeError(failure or "operator stopped before printing a private loopback origin")
        if os.waitstatus_to_exitcode(status) != 0:
            raise RuntimeError("operator stopped with an error")
    finally:
        os.close(fd)
        if not reaped:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            os.waitpid(pid, 0)


if __name__ == "__main__":
    try:
        mcp = sys.argv[1:2] == ["--mcp"]
        run(sys.argv[2:] if mcp else sys.argv[1:], mcp)
    except RuntimeError as err:
        print("Private Web smoke: " + str(err) + ".", file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError):
        print("Private Web smoke: the operator terminal could not be checked.", file=sys.stderr)
        sys.exit(1)
