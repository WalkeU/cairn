#!/bin/sh
# Runs as root only long enough to make sure the data directory belongs to the
# unprivileged "node" user (older images ran as root, so an existing volume may
# be root-owned), then drops privileges for the app itself.
set -e
DATA_DIR="${DATA_DIR:-/app/data}"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  if [ "$(stat -c %U "$DATA_DIR")" != "node" ] || [ -n "$(find "$DATA_DIR" ! -user node | head -n 1)" ]; then
    chown -R node:node "$DATA_DIR"
  fi
  exec su-exec node "$@"
fi
exec "$@"
