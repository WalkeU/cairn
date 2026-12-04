# Installation

Cairn runs as a single container: one Node.js process serves the web UI, the REST API (`/api`) and the MCP endpoint (`/mcp`), and stores everything in one SQLite file.

## Requirements

- **Docker** with the Compose plugin (recommended), or
- **Node.js 22** to run from source.

Cairn is light. A small VM, a Raspberry Pi class device or your laptop is plenty.

## Docker Compose (recommended)

There is no prebuilt image. You build it from a clone:

```bash
git clone https://github.com/WalkeU/cairn.git
cd cairn
cp .env.example .env      # optional: only if you want to change the defaults
docker compose up -d --build
```

On the first start there is no user yet, so Cairn prints a one-time setup code to the log:

```bash
docker compose logs cairn
```

Open <http://localhost:3000>, enter the code, then choose a username and a password (at least 12 characters). The code changes on every restart and stops working once used. See [Authentication](auth.md#first-run-setup) for details.

What the container does:

- It starts as root only to make sure `/app/data` belongs to the unprivileged `node` user, then drops privileges and runs as `node`.
- Data lives in the named volume `data`, mounted at `/app/data`. Compose prefixes it with the project name, so if you cloned into a folder called `cairn`, the volume is `cairn_data` (`docker volume ls` shows it).
- A `HEALTHCHECK` calls `GET /healthz`, so `docker compose ps` shows whether the app is healthy.
- On `docker compose stop` (SIGTERM) Cairn stops accepting connections, lets running requests finish and closes the database cleanly.

### Address and port

By default the port is published on `127.0.0.1:3000`, so only the host itself can reach it. Change it in `.env`:

```bash
BIND=0.0.0.0   # every interface of the host (LAN). Or a single IP, such as a VPN address.
PORT=8080      # host port
```

Inside the container the app always listens on port 3000; `PORT` in `.env` only sets the host port. See [Configuration](configuration.md).

## Upgrading

```bash
cd cairn
git pull
docker compose up -d --build
```

Database migrations run automatically on startup. Back up the database first, so you can roll back: see the [upgrade checklist](backup.md#upgrade-checklist).

## Running from source

You need Node.js 22. Build the client and the server, then start the server:

```bash
git clone https://github.com/WalkeU/cairn.git
cd cairn
(cd client && npm ci && npm run build)    # writes the UI to ../client-dist
(cd server && npm ci && npm run build)
cd server
HOST=127.0.0.1 PORT=3000 npm start
```

- Without `DATA_DIR`, the database goes to `data/` at the repo root.
- Set `HOST=127.0.0.1` to keep it local. The default `0.0.0.0` listens on every interface.
- On the first start, the setup code is printed to the terminal.

To keep it running, use your service manager of choice (systemd, launchd, pm2). For development with hot reload, see [Development](development.md).

## Where to run it

Cairn holds your work notes and gives agents write access to them. Keep it private:

- **Recommended:** localhost, your home or office LAN, or a VPN such as a Tailscale tailnet or WireGuard.
- **Public internet:** possible, but only behind HTTPS with auth on, and at your own risk. Cairn has been built and tested for private networks. Use a strong password and give each agent its own token, so you can revoke it.

Never run with `CAIRN_AUTH=off` on anything but localhost or a network you fully trust.

## HTTPS with a reverse proxy

Cairn itself speaks plain HTTP. For HTTPS, put a reverse proxy in front of it. Cairn trusts `X-Forwarded-*` headers only from loopback, link-local and private addresses (a proxy on the same host, on the Docker bridge or in your LAN), so it can tell when a request arrived over HTTPS. With the default `COOKIE_SECURE=auto`, the session cookie then becomes `Secure` with the `__Host-` prefix.

Keep `BIND=127.0.0.1` when the proxy runs on the same host, so the plain HTTP port is not reachable from outside.

### Caddy

Caddy gets certificates automatically and sets the forwarded headers for you:

```caddy
cairn.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

### nginx

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name cairn.example.com;

    ssl_certificate     /etc/ssl/certs/cairn.example.com.pem;
    ssl_certificate_key /etc/ssl/private/cairn.example.com.key;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # MCP responses can be streamed: do not buffer them.
        proxy_buffering off;
    }
}
```

### Tailscale serve

If the host is on your tailnet, Tailscale can serve Cairn over HTTPS with a valid certificate, reachable only from your tailnet:

```bash
tailscale serve --bg 3000
```

Cairn is then available at `https://<machine-name>.<tailnet-name>.ts.net`. Keep `BIND=127.0.0.1`, since `tailscale serve` connects to it locally.

After switching to HTTPS, update the MCP URL in your agents' configuration (see [MCP and agents](mcp.md)).
