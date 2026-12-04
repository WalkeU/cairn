# Authentication and security

Cairn has built-in authentication that is on by default. It uses no third-party auth packages: everything is built on `node:crypto` and SQLite, and the code lives in `server/src/auth/`.

There are two kinds of credentials:

- **Browser sessions** for the web UI.
- **API tokens** for MCP clients and scripts.

All users share the same board. There are no roles or per-user permissions: every user sees and edits everything.

## First-run setup

When no user exists yet, Cairn prints a one-time setup code to its log on startup:

```bash
docker compose logs cairn
```

```
==============================================================
 Cairn first run: there is no user yet.
 Open the web UI and enter this setup code: ABCD-EFGH-JKLM-NPQR
 (The code changes on every restart and stops working once used.)
==============================================================
```

Open the UI, enter the code (case and dashes do not matter) and create the first account:

- **Username:** 2-40 characters: letters, digits, `.`, `_`, `@` and `-`.
- **Password:** 12-256 characters, not the same as the username.

The code proves you have access to the server's log, so nobody else on the network can claim the instance first. To use a fixed code instead (for automated deployments), set `CAIRN_SETUP_CODE`. Remove it once the account exists.

## Browser sessions

- After login, the browser gets an opaque random token in a cookie. The database stores only its SHA-256 hash.
- The cookie is `HttpOnly` and `SameSite=Lax`. Over HTTPS it is also `Secure` and uses the `__Host-` prefix (`__Host-cairn_session`); over plain HTTP it is `cairn_session`. This depends on `COOKIE_SECURE` (`auto` by default, see [Configuration](configuration.md)).
- A session lasts at most 30 days from login and expires after 7 days without use (`SESSION_MAX_AGE_DAYS`, `SESSION_IDLE_DAYS`). Expired sessions are purged hourly.
- Logging in always issues a new token (session rotation). Logging out deletes the session on the server too.
- **Settings > Devices** lists your signed-in browsers. You can sign out any one of them or all others.
- Changing your password (**Settings > Password**) signs out every other device.

Plain HTTP works for local testing: on `http://localhost` the cookie is sent without `Secure`.

## CSRF protection

- Every state-changing request made with a session cookie must carry the per-session CSRF token in the `X-CSRF-Token` header (synchronizer token pattern). The UI does this for you; `GET /api/auth/state` returns the token.
- Writes that the browser marks as cross-site (`Sec-Fetch-Site: cross-site`) are rejected.
- Requests with a Bearer token carry no ambient credentials and need no CSRF token.

## Passwords

- Hashed with scrypt (N=2^15, r=8, p=1, 32-byte key, a random 16-byte salt per password). The parameters are stored with the hash, so they can be raised later; old hashes are upgraded on the next login.
- A login for a username that does not exist takes as long as a real check, so usernames cannot be probed by timing.

## Rate limits and lockout

| What | Limit |
|---|---|
| Login attempts per IP | 20 per 15 minutes |
| Setup attempts per IP | 10 per 15 minutes |
| Password changes per IP | 10 per 15 minutes |
| Failed logins per account | After 5 failures, each further failure locks the account for 30 s, then 60 s, 120 s and so on, up to 15 minutes |

Blocked requests get a `429` response (`{"error":"too_many_attempts"}`) with a `Retry-After` header. The limiters are kept in memory: they reset when the server restarts, which is fine for a single process. Behind a reverse proxy, make sure it forwards the client IP (`X-Forwarded-For`); see [Installation](installation.md#https-with-a-reverse-proxy).

## API tokens

- Format: `cairn_...`, sent as `Authorization: Bearer cairn_...`.
- Created in **Settings > API tokens** with a name and an optional expiry (1-3650 days). The full token is shown only once; the database stores only its hash and a short prefix so you can recognize it in the list.
- Each token can be revoked on its own. The list shows when each was last used.
- **Scope:** a token can use the REST API (`/api/*`) and the MCP endpoint (`/mcp`). It cannot manage the account: changing the password, listing or revoking sessions, and creating or revoking tokens all need a logged-in browser session. A leaked token therefore cannot mint new tokens or lock you out.
- `/mcp` accepts only tokens, never a browser cookie.

Give every agent and machine its own token. The token name becomes the author in the activity log.

## Other hardening

- Security headers via `helmet`, including a strict Content Security Policy and `frame-ancestors 'none'`.
- `X-Forwarded-*` headers are trusted only from loopback, link-local and private addresses.
- `GET /healthz` is public but reveals only the app name and version.

## Admin CLI

For when you are locked out, or want to manage users without the UI. It works directly on the database.

| Command | What it does |
|---|---|
| `users` | List users with their session counts. |
| `create-user <name>` | Create another user. |
| `reset-password <name>` | Set a new password and sign out all of the user's sessions. |
| `logout-all <name>` | Sign out all of the user's sessions. |

`create-user` and `reset-password` read the new password from stdin when it is piped. Otherwise they generate a strong password and print it once.

**Docker:**

```bash
docker compose exec -u node cairn node server/dist/cli.js users
docker compose exec -u node cairn node server/dist/cli.js reset-password alice
echo "a new long passphrase" | docker compose exec -T -u node cairn node server/dist/cli.js reset-password alice
```

`-u node` runs the command as the same user as the app, so any file SQLite creates keeps the right owner.

**From source:**

```bash
cd server
npm run build
node dist/cli.js users
node dist/cli.js reset-password alice
```

## Running without auth

`CAIRN_AUTH=off` switches the whole layer off: no login, no tokens, no CSRF checks. Anyone who can reach the port can read and change everything, and MCP clients connect without a token. The account endpoints under `/api/auth` answer `404 auth_disabled`.

Use it only on localhost or a network you fully trust. Turning auth back on (`CAIRN_AUTH=on` and a restart) restores everything; existing users and tokens are kept.

## Reporting a vulnerability

See [SECURITY.md](../SECURITY.md).
