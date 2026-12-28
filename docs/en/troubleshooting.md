# Troubleshooting

| Symptom                              | Verify                                                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Setup listener not reachable         | Open the printed local origin and keep the interactive command running. Do not publish its port.                                   |
| Process healthy, readiness not ready | Consult the local doctor and startup dependencies. Process liveness is not a database or source check.                             |
| Source refuses access                | Compare the exact draft URL, approved IP, key fingerprint, TLS chain and current grant. Do not disable TLS.                        |
| Empty library or history             | Check source, filter, observation time, page completeness. Empty is not unavailable; partial is not complete.                      |
| Ambiguous command or transfer        | Read the registered receipt and native evidence; do not retry an uncertain write. A disappearing queue item does not prove import. |
| OAuth revoked or unknown             | Reauthorize the specific client/source only if appropriate. Never broaden the scopes automatically.                                |
| Backup/restore failure               | Check archive integrity, compatibility and key availability without overwriting existing state.                                    |

Use the [local Docker troubleshooting recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/local-docker.md) and [security policy](https://github.com/valcriss/ArrPilot/blob/main/SECURITY.md). When reporting a problem, include exact candidate revision and platform, sanitized error, tool name and reproducible steps. Never include API keys, URLs that identify a private host, OAuth tokens, native file paths or account information.
