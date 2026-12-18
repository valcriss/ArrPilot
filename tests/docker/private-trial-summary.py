"""Render only public evidence labels for the successful native CI rehearsal."""

import argparse
import re


def render(revision, platform):
    if not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("Invalid checked-out revision")
    if platform not in ("linux/amd64", "linux/arm64"):
        raise ValueError("Unsupported native trial platform")
    return f"""### First private ArrPilot trial · `{platform}`

Tested revision: `{revision}`. Sonarr and Radarr used fictional data.

| Tested on this runner | Result |
| --- | --- |
| Checked the matching ZIP and images, then imported on an empty engine | Passed |
| Set up the first administrator and signed in with two factors | Passed |
| Checked the two reviewed approvals without contacting either source | Passed |
| Read both native catalogues in the Web UI; Radarr still responded after Sonarr stopped | Passed |
| Used the bundled local MCP client with separate consent for each source | Passed |
| Stopped the trial without leftover test containers or volumes | Passed |

Not tested by this job: Docker Desktop, Claude or ChatGPT, personal instances,
adding media, downloading or importing files, or production distribution.
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("revision")
    parser.add_argument("platform")
    args = parser.parse_args()
    try:
        summary = render(args.revision, args.platform)
    except ValueError as exc:
        parser.error(str(exc))
    print(summary, end="")


if __name__ == "__main__":
    main()
