import path from "node:path";
import express from "express";
import helmet from "helmet";
import "./db";
import { apiRouter } from "./routes/api";
import { authRouter } from "./routes/auth";
import { requireAuth, requireToken } from "./auth/middleware";
import { handleMcp } from "./mcp";
import { APP_NAME, APP_VERSION } from "./version";

/** Builds the Express app without listening, so the tests can run it on a random port. */
export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  // Only trust X-Forwarded-* from a local reverse proxy (Caddy, tailscale serve, docker bridge).
  app.set("trust proxy", "loopback, linklocal, uniquelocal");

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
          // Cairn runs on plain HTTP inside a tailnet; upgrading would load assets over https and break the UI.
          // Behind an HTTPS proxy the proxy can add it.
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  app.use(express.json({ limit: "2mb" }));
  // Malformed JSON bodies: answer in JSON, not with Express's HTML error page.
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError) return res.status(400).json({ error: "invalid_json" });
    next(err);
  });

  // Public health check (same format in all apps): only name and version, nothing else.
  // Registered before auth and the SPA fallback; /api/health is the old alias.
  const health = (_req: express.Request, res: express.Response) => {
    res.set("Cache-Control", "no-store").json({ ok: true, name: APP_NAME, version: APP_VERSION });
  };
  app.get("/healthz", health);
  app.get("/api/health", health);
  app.use("/api/auth", authRouter);
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use("/api", requireAuth, apiRouter);

  app.post("/mcp", requireToken, (req, res) => void handleMcp(req, res));
  app.all("/mcp", (_req, res) => {
    res.status(405).set("Allow", "POST").json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed (stateless MCP: POST only)" },
      id: null,
    });
  });

  const clientDist = path.join(__dirname, "..", "..", "client-dist");
  app.use(express.static(clientDist));
  app.get(/^(?!\/api|\/mcp|\/healthz).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, "index.html"));
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("Unexpected error:", err);
    if (!res.headersSent) res.status(500).json({ error: "internal_error" });
  });

  return app;
}
