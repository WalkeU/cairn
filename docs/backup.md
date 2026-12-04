# Backup and restore

All of Cairn's data is in one SQLite database, `cairn.db`, in the data directory (`/app/data` in Docker, `data/` at the repo root from source). Back up that file and you have everything: projects, tickets, the activity log, settings, users and API tokens (hashed).

The database runs in WAL mode, so recent changes may still sit in `cairn.db-wal` next to it. **Do not copy `cairn.db` alone while Cairn is running.** Use one of the two safe methods below.

The examples assume you run them from the folder with `docker-compose.yml` and that the volume is called `cairn_data` (check with `docker volume ls`).

## Method 1: online backup (no downtime)

SQLite's backup API makes a consistent copy while the app keeps running.

**Docker.** The image has no `sqlite3` binary, but it has Node and `better-sqlite3`, which expose the same backup API:

```bash
docker compose exec -u node -w /app/server cairn node -e \
  "require('better-sqlite3')('/app/data/cairn.db').backup('/app/data/backup.db').then(() => console.log('ok'))"
docker compose cp cairn:/app/data/backup.db ./cairn-$(date +%F).db
docker compose exec -u node cairn rm /app/data/backup.db
```

**From source**, with the `sqlite3` command line tool:

```bash
sqlite3 data/cairn.db ".backup 'cairn-backup.db'"
```

The result is a single, self-contained database file.

## Method 2: stop and copy

Stopping the container closes the database cleanly and folds the WAL back into `cairn.db`. Then copy the whole data directory:

```bash
docker compose stop
docker compose cp cairn:/app/data ./cairn-data-$(date +%F)
docker compose start
```

`docker compose cp` works on a stopped container. Alternatively, archive the volume with a throwaway container:

```bash
docker compose stop
docker run --rm -v cairn_data:/data -v "$PWD":/backup alpine tar czf /backup/cairn-data.tgz -C /data .
docker compose start
```

From source: stop the server, then copy `data/`.

## Automating it

Run Method 1 from cron (or a systemd timer) and keep a few days of copies off the machine. A copy that only lives on the same disk is not a backup.

## Restore

1. Stop Cairn.
2. Put the backup in place as `cairn.db` and remove any old `cairn.db-wal` and `cairn.db-shm` files. They belong to the old database and must not be mixed with the restored one.
3. Start Cairn.

**Docker**, restoring `./cairn-backup.db` into the volume:

```bash
docker compose stop
docker run --rm -v cairn_data:/data -v "$PWD":/backup alpine \
  sh -c "rm -f /data/cairn.db-wal /data/cairn.db-shm && cp /backup/cairn-backup.db /data/cairn.db"
docker compose start
```

File ownership does not matter here: on startup the container makes sure `/app/data` belongs to the `node` user it runs as.

**From source:**

```bash
# with the server stopped
rm -f data/cairn.db-wal data/cairn.db-shm
cp cairn-backup.db data/cairn.db
```

Users, passwords and API tokens come back with the database, so your agents' tokens keep working. Sessions do too, unless they expired in the meantime.

## Upgrade checklist

Migrations run automatically when Cairn starts, and they change the database in place. There is no automatic downgrade, so a backup is your way back.

1. **Back up** (Method 1 or 2 above).
2. **Read the changelog** for anything noted as breaking.
3. **Pull and rebuild:**

   ```bash
   git pull
   docker compose up -d --build
   ```

4. **Check it started:** `docker compose ps` should report `healthy`, and `curl http://127.0.0.1:3000/healthz` shows the new version.
5. **If something is wrong:** check out the previous version (`git checkout <tag>`), rebuild, and restore the backup you made in step 1.
