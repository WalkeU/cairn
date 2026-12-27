# Configuration

Cairn is configured with environment variables. With Docker Compose, put them in a `.env` file next to `docker-compose.yml` (start from `.env.example`). Compose reads it for the port mapping and also passes it into the container.

```bash
cp .env.example .env
# edit .env, then apply it:
docker compose up -d
```

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Port the app listens on. With Compose, this is the **host** port; inside the container the app always listens on 3000. |
| `HOST` | `0.0.0.0` | Address the app listens on. Use `127.0.0.1` when running from source to keep it local. Do not set it with Docker: the container must listen on `0.0.0.0`. |
| `DATA_DIR` | `data/` at the repo root, `/app/data` in Docker | Directory for the SQLite database `cairn.db` (WAL mode, so `cairn.db-wal` and `cairn.db-shm` live next to it). |
| `CAIRN_AUTH` | `on` | `on` or `off`. With `off` there is no login and no token check. Only for localhost or a network you fully trust. |
| `COOKIE_SECURE` | `auto` | `auto`, `true` or `false`. `auto` marks the session cookie `Secure` (with the `__Host-` prefix) when the request arrived over HTTPS, directly or through a trusted reverse proxy. |
| `SESSION_MAX_AGE_DAYS` | `30` | Absolute lifetime of a browser session, counted from login. |
| `SESSION_IDLE_DAYS` | `7` | A session unused for this long expires early. |
| `CAIRN_SETUP_CODE` | (random) | Optional fixed first-run setup code. Without it, a random code is printed to the log on every start until the first user exists. |

Compose only:

| Variable | Default | Description |
|---|---|---|
| `BIND` | `127.0.0.1` | Host address the port is published on. `127.0.0.1` means only this machine. Use a LAN or VPN address (or `0.0.0.0` for all interfaces) to reach it from other devices. |
| `PORT` | `3000` | Host port (see above). |

Changes take effect after a restart (`docker compose up -d` recreates the container when `.env` changes).

## Data directory

Everything Cairn knows lives in one SQLite database, `cairn.db`, in `DATA_DIR`: projects, tickets, the activity log, settings, users, sessions (hashed) and API tokens (hashed). There are no uploads or other files.

- **Docker:** the named volume mounted at `/app/data` (usually `cairn_data`). It survives `docker compose down` and rebuilds. `docker compose down -v` deletes it.
- **From source:** `data/` at the repo root, unless you set `DATA_DIR`.

See [Backup and restore](backup.md) for how to copy it safely.

## Ports and network exposure

With Compose, the published port is `${BIND}:${PORT}` on the host, mapped to 3000 in the container. Some common setups:

| Goal | `.env` |
|---|---|
| Only this machine (default) | `BIND=127.0.0.1` |
| Behind a reverse proxy or `tailscale serve` on the same host | `BIND=127.0.0.1` |
| Directly from your LAN | `BIND=0.0.0.0` (or the host's LAN IP) |
| Only from your VPN | `BIND=` the host's VPN IP |
| A different host port | `PORT=8080` |

Read [Where to run it](installation.md#where-to-run-it) before exposing Cairn beyond your own machine.

## Settings in the UI

Some options are not environment variables but live in the database and are changed in **Settings**:

- **General:** UI language (English or Hungarian; stored per browser, auto-detected on first visit), and the hour reminders and deadlines speak up from (default 08:00). Days are counted in the time zone of the first browser that opened Cairn; you can change it there.
- **Board:** how many days Done tickets stay on the board before they move to the Archive tab (default 30), board column width, and whether tags are enabled (off by default).
- **API tokens**, **Devices** (signed-in browser sessions) and **Password** when auth is on.
