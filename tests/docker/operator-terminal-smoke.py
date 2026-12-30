"""Exercise the actual operator command through a private disposable PTY.

No terminal transcript, proof, password, setup URI or code is written to CI
logs. The same driver can test a compiled CLI locally without a Docker daemon.
"""
import base64
import errno
import fcntl
import hmac
import json
import os
from pathlib import Path
import pty
import re
import secrets
import select
import signal
import struct
import subprocess
import sys
import termios
import time


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def session(cmd, prompts=(), result=0, success=None, reject=()):
    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.execvp(cmd[0], cmd)
        finally:
            os._exit(127)

    capture = bytearray()
    last = 0
    deadline = time.monotonic() + 40
    waited = False
    try:
        # Docker's attached console asks for dimensions even though the
        # test runner itself has no controlling terminal.
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 120, 0, 0))
        while True:
            remaining = deadline - time.monotonic()
            require(remaining > 0, "Operator fixture timed out")
            ready, _, _ = select.select([fd], [], [], remaining)
            if not ready:
                continue
            try:
                chunk = os.read(fd, 4096)
            except OSError as exc:
                if exc.errno != errno.EIO:  # Linux PTY hangup.
                    raise
                chunk = b""
            if not chunk:
                break
            capture.extend(chunk)
            require(len(capture) <= 8192, "Unexpected operator transcript size")
            if last < len(prompts):
                label, answer = prompts[last]
                if capture.endswith(label):
                    os.write(fd, answer(capture) if callable(answer) else answer)
                    last += 1
        while True:
            finished, status = os.waitpid(pid, os.WNOHANG)
            if finished:
                break
            require(time.monotonic() < deadline, "Operator did not exit after closing the terminal")
            time.sleep(0.05)
        waited = True
        action = cmd[-3] if cmd[-2:-1] == ["--key"] else cmd[-1]
        status = os.waitstatus_to_exitcode(status)
        require(status == result, f"Unexpected {action} exit: {status}, expected {result}")
        require(last == len(prompts), "Expected hidden prompts were not reached")
        require(success is None or success in capture, "Expected operator result missing")
        require(not any(item in capture for item in reject), "Hidden fixture input was echoed")
        return capture
    finally:
        os.close(fd)
        if not waited:
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            os.waitpid(pid, 0)


def authenticator_seed(capture):
    m = re.search(rb"otpauth://totp/[^\r\n]+\?secret=([A-Z2-7]{32})&", capture)
    require(m is not None, "Expected exactly one private setup URI")
    require(capture.count(b"otpauth://") == 1, "Duplicate setup URI")
    return base64.b32decode(m.group(1))


def authenticator_code(seed):
    # Avoid a step rollover between generating and confirming the code.
    now = time.time()
    if now % 30 > 28:
        time.sleep(30 - now % 30 + 0.1)
    step = int(time.time()) // 30
    digest = hmac.digest(seed, step.to_bytes(8, "big"), "sha1")
    offset = digest[-1] & 15
    value = int.from_bytes(digest[offset : offset + 4], "big") & 0x7FFFFFFF
    return f"{value % 1000000:06d}\n".encode()


def exercise(operator, enrollment, inspect=None, record=None, packaged=False, key_path=None):
    token_step, admin_step, factor_step = (
        ("token", "admin", "totp") if packaged
        else ("bootstrap-token", "bootstrap-terminal", "totp-terminal")
    )
    token_capture = session(operator + [token_step])
    token = re.search(rb"(?:^|\r?\n)([A-Za-z0-9_-]{43})\r?\n", token_capture)
    require(token is not None, "Expected private first-run proof")
    token = token.group(1)
    password = secrets.token_urlsafe(24).encode()
    email = b"terminal-first-admin@example.invalid"
    never_echo = (token, password, email)
    bootstrap = operator + [admin_step]
    factor = enrollment + [factor_step] + (["--key", key_path] if packaged else [])
    identity = (b"Administrator email (hidden): ", email + b"\n")

    session(bootstrap, [(b"First-run token: ", b"\x03")], result=1, reject=never_echo)
    password_prompt = "New administrator password (12–128 characters): ".encode()
    session(
        bootstrap,
        [(b"First-run token: ", token + b"\n"), identity, (password_prompt, b"too-short\n")],
        result=1,
        success="Password must contain 12–128 supported characters".encode(),
        reject=never_echo + (b"too-short",),
    )
    session(
        bootstrap,
        [
            (b"First-run token: ", token + b"\n"),
            identity,
            (password_prompt, password + b"\n"),
            (b"Repeat the password: ", password + b"\n"),
        ],
        success=b"First administrator created",
        reject=never_echo,
    )
    session(bootstrap, result=1, reject=never_echo)
    session(operator + [token_step], result=1, reject=never_echo)

    emitted = []
    def answer(capture):
        if inspect:
            inspect()
        value = authenticator_code(authenticator_seed(capture))
        emitted.append(value.strip())
        return value

    credentials = [identity, (b"Current administrator password: ", password + b"\n")]
    session(
        factor,
        [identity, (b"Current administrator password: ", b"\x03")],
        result=1,
        reject=never_echo + (b"otpauth://",),
    )
    response = session(
        factor,
        credentials + [(b"Authenticator code: ", answer)],
        success=b"Two-factor authentication confirmed.",
        reject=never_echo,
    )
    # The code can coincidentally occur in an encoded seed or email/URI,
    # so test echo after its prompt, not in preceding fixture material.
    after_prompt = response.split(b"Authenticator code: ", 1)[1]
    require(emitted and emitted[0] not in after_prompt, "Authenticator code was echoed")
    session(
        factor,
        credentials,
        result=1,
        reject=never_echo + (b"otpauth://",),
    )
    first_seed = authenticator_seed(response)
    rotation_step = "rotate-totp" if packaged else "totp-rotate-terminal"
    rotation = enrollment + [rotation_step] + (["--key", key_path] if packaged else [])
    confirmation = (b"Type ROTATE to continue: ", b"ROTATE\n")
    session(
        rotation, credentials + [(b"Type ROTATE to continue: ", b"NO\n")],
        result=1, reject=never_echo + (b"otpauth://",),
    )
    session(
        rotation, credentials + [confirmation, (b"New authenticator code: ", b"\x03")],
        result=1, reject=never_echo,
    )
    rotated = session(
        rotation, credentials + [confirmation, (b"New authenticator code: ", answer)],
        success=b"New authenticator confirmed.", reject=never_echo,
    )
    rotated_seed = authenticator_seed(rotated)
    require(rotated_seed != first_seed, "Replacement authenticator did not change")
    after_prompt = rotated.split(b"New authenticator code: ", 1)[1]
    require(emitted[-1] not in after_prompt, "Replacement code was echoed")
    if record:
        record(password, rotated_seed)


def main(args):
    mode, *command = args
    require(command, "Missing operator command")
    if mode == "local":
        exercise(command, command)
    elif mode == "kit-init":
        session(command + ["init"], success=b"initialized")
    elif mode in ("compose", "kit"):
        packaged = mode == "kit"
        name = os.environ.get("ARRPILOT_FIXTURE_OPERATOR_NAME")
        kit = None
        if packaged:
            kit = [sys.executable, os.environ["ARRPILOT_FIXTURE_KIT_LAUNCHER"],
                   "--project", os.environ["ARRPILOT_FIXTURE_KIT_PROJECT"]]
        else:
            require(bool(name), "Missing operator container name")
        helper = os.environ.get("ARRPILOT_FIXTURE_LOGIN_WRITER")
        image_identity = os.environ.get("ARRPILOT_FIXTURE_OPERATOR_IMAGE_ID")
        volume_name = os.environ.get("ARRPILOT_FIXTURE_OPERATOR_VOLUME")
        require(bool(image_identity) == bool(volume_name), "Incomplete fixture identity check")
        base = command + ["--profile", "operator", "run", "--rm", "--no-deps", "--pull", "never"]

        def inspect():
            layout = "{{.HostConfig.LogConfig.Type}}:{{.HostConfig.NetworkMode}}:{{len .HostConfig.PortBindings}}:{{.HostConfig.ReadonlyRootfs}}"
            expected = "none:none:0:true"
            if image_identity:
                layout += ':{{.Image}}:{{range .Mounts}}{{if eq .Destination "/var/lib/arrpilot"}}{{.Type}}:{{.Name}}{{end}}{{end}}'
                expected += f":{image_identity}:volume:{volume_name}"
            container = name
            if packaged:
                visible = subprocess.run(
                    ["docker", "ps", "-q",
                     "--filter", "label=com.docker.compose.project=" + kit[-1],
                     "--filter", "label=com.docker.compose.service=operator"],
                    capture_output=True, timeout=5,
                )
                ids = visible.stdout.splitlines()
                require(visible.returncode == 0 and len(ids) == 1
                        and re.fullmatch(rb"[0-9a-f]{12,64}", ids[0]),
                        "Expected exactly one packaged operator container")
                container = ids[0].decode("ascii")
                layout += ':{{range .Mounts}}{{if eq .Destination "/run/arrpilot-key"}}{{.Type}}:{{.RW}}{{end}}{{end}}'
                expected += ":bind:false"
            result = subprocess.run(
                ["docker", "inspect", "--format", layout, container],
                capture_output=True,
                timeout=5,
            )
            require(
                result.returncode == 0 and result.stdout.strip() == expected.encode(),
                "Operator is not running without a log driver, network, and host ports",
            )

        def record(password, seed):
            # Login tests run only after Compose recreates the normal service.
            # Pass the ephemeral fixture on stdin to a log-free one-off
            # container, not through arguments, environment or a host file.
            script = Path(helper).read_text(encoding="utf-8")
            payload = json.dumps(
                {"password": password.decode("ascii"), "seedHex": seed.hex()}
            ).encode()
            result = subprocess.run(
                base
                + [
                    "-T", "--workdir", "/app/apps/server",
                    "--env", "ARRPILOT_SMOKE_ADMIN_PHASE=record-terminal-fixture",
                    "--entrypoint", "node",
                    "operator", "--input-type=module", "-e", script,
                ],
                input=payload,
                capture_output=True,
                timeout=20,
            )
            require(result.returncode == 0, "Could not prepare private post-recreation fixture")

        if packaged:
            # The packaged syntax puts the step first, then its mount option;
            # keep the command construction in the fixture, not the launcher.
            exercise(
                kit, kit, inspect, record if helper else None,
                packaged=True, key_path=os.environ["ARRPILOT_FIXTURE_KIT_KEY"],
            )
        else:
            exercise(
                base + ["operator"],
                base + ["--name", name, "--env",
                        "ARRPILOT_ENCRYPTION_KEY_FILE=/var/lib/arrpilot/data/.admin-journey/key-fixture",
                        "operator"],
                inspect,
                record if helper else None,
            )
    else:
        raise RuntimeError("Unknown operator test mode")
    if mode != "kit-init":
        print("Private operator bootstrap and two-factor setup passed.")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except RuntimeError as err:
        print(str(err), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("Private operator test could not complete.", file=sys.stderr)
        sys.exit(1)
