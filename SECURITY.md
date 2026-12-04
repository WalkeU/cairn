# Security policy

## Supported versions

Only the latest release receives security fixes. Please upgrade before reporting, if you can.

## Reporting a vulnerability

Please report vulnerabilities **privately**, not in a public issue:

1. Go to the [Security tab](https://github.com/WalkeU/cairn/security) of the repository.
2. Click **Report a vulnerability** (GitHub's private vulnerability reporting).
3. Describe the issue, how to reproduce it, and the impact you expect.

You will get a reply as soon as possible. Once a fix is released, the advisory is published and you are credited, unless you prefer otherwise.

## Scope

Cairn is designed to run on localhost, a private network or a VPN, with auth on. Reports are most useful when they affect that setup: authentication and session handling, CSRF, API token scope, the MCP endpoint, or data exposure. See [docs/auth.md](docs/auth.md) for the security model.

Running with `CAIRN_AUTH=off` on an untrusted network is unsupported by design and not a vulnerability.
