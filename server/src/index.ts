import { createApp } from "./app";
import { authConfig } from "./auth/config";
import { purgeExpiredSessions } from "./auth/service";
import { announceSetup } from "./auth/setup";
import { db } from "./db";
import { APP_VERSION } from "./version";

const PORT = Number(process.env.PORT) || 3000;
// Inside Docker the app must listen on all interfaces; outside, HOST=127.0.0.1 keeps it local.
const HOST = process.env.HOST || "0.0.0.0";

const server = createApp().listen(PORT, HOST, () => {
  console.log(`Cairn ${APP_VERSION} listening on ${HOST}:${PORT} (UI: /, API: /api, MCP: /mcp, health: /healthz)`);
  if (authConfig.enabled) {
    console.log("Auth: on (session cookie for the UI, API tokens for MCP).");
    announceSetup();
  } else {
    console.warn("Auth: OFF (CAIRN_AUTH=off). Only run it on localhost or a private network!");
  }
});

if (authConfig.enabled) {
  purgeExpiredSessions();
  setInterval(purgeExpiredSessions, 60 * 60_000).unref();
}

// Graceful shutdown: `docker stop` sends SIGTERM. Stop accepting connections,
// let in-flight requests finish, then close SQLite so the WAL is checkpointed.
let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down...`);
  const force = setTimeout(() => {
    console.error("Shutdown timed out, exiting.");
    process.exit(1);
  }, 10_000);
  force.unref();
  server.close(() => {
    try {
      db.close();
    } catch {
      /* already closed */
    }
    process.exit(0);
  });
  server.closeIdleConnections?.();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
