"""Feed only disposable fixture data into the shipped hidden-input workflow."""
import errno
import json
import os
from pathlib import Path
import pty
import select
import signal
import sys
import time


def verify(launcher, fixture, expected, output):
    sources = json.loads(fixture.read_text(encoding="utf-8"))
    intended = json.loads(expected.read_text(encoding="utf-8"))
    rows = intended["sources"]
    if len(rows) != 2 or set(sources) != {"sonarr", "radarr"}:
        raise ValueError("unexpected fixture")
    by_url = {row["baseUrl"]: row for row in sources.values()}
    steps = []
    secrets = []
    for row in rows:
        source = by_url[row["baseUrl"]]
        if row["address"] != source["address"]:
            raise ValueError("unexpected pin")
        secret = source["apiKey"]
        secrets.append(secret.encode("ascii"))
        steps.extend([
            ("Identifiant exact du brouillon : ", row["draftId"]),
            ("URL HTTPS exacte du brouillon : ", row["baseUrl"]),
            ("IP privée vérifiée indépendamment : ", row["address"]),
            ("Confirmer cette source et cette adresse (OUI) : ", "OUI"),
            ("Clé API exacte (saisie masquée) : ", secret),
        ])
    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.execv(sys.executable, [
                sys.executable, str(launcher), "prepare-approvals",
                "--count", "2", "--output", str(output),
            ])
        finally:
            os._exit(127)
    reaped = False
    try:
        deadline = time.monotonic() + 15
        transcript = b""
        offset = 0
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not select.select([fd], [], [], remaining)[0]:
                raise TimeoutError("fixture prompt timed out")
            try:
                chunk = os.read(fd, 4096)
            except OSError as err:
                if err.errno != errno.EIO:
                    raise
                break
            if not chunk:
                break
            transcript += chunk
            if len(transcript) > 16000:
                raise ValueError("oversized fixture transcript")
            if steps:
                marker, answer = steps[0]
                marker = marker.encode("utf-8")
                found = transcript.find(marker, offset)
                if found != -1:
                    offset = found + len(marker)
                    os.write(fd, (answer + "\n").encode("ascii"))
                    steps.pop(0)
        _, code = os.waitpid(pid, 0)
        reaped = True
        if steps or os.waitstatus_to_exitcode(code) != 0:
            raise ValueError("preparer did not complete")
        data = output.read_bytes()
        if any(secret in transcript or secret in data for secret in secrets):
            raise ValueError("fixture key was echoed or stored")
        if json.loads(data) != intended or output.stat().st_mode & 0o777 != 0o600:
            raise ValueError("different approval file or unsafe mode")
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
        verify(*(Path(value) for value in sys.argv[1:]))
    except (OSError, ValueError, KeyError, TypeError):
        sys.exit("Packaged private approval fixture failed.")
