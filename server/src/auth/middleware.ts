import type { NextFunction, Request, Response } from "express";
import { authConfig } from "./config";
import { readSessionCookie } from "./cookies";
import { safeEqual } from "./crypto";
import type { ApiTokenRow, SessionRow, User } from "./repo";
import { resolveApiToken, resolveSession } from "./service";

export type AuthContext =
  | { kind: "none"; user: null }
  | { kind: "session"; user: User; session: SessionRow }
  | { kind: "token"; user: User; token: ApiTokenRow };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      identity?: AuthContext;
    }
  }
}

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

function bearer(req: Request): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization || "");
  return m ? m[1] : null;
}

/** Who is calling? A Bearer header wins and never falls back to the cookie. */
export function identify(req: Request): AuthContext | null {
  if (!authConfig.enabled) return { kind: "none", user: null };
  const b = bearer(req);
  if (b) {
    const r = resolveApiToken(b);
    return r ? { kind: "token", ...r } : null;
  }
  const c = readSessionCookie(req);
  if (c) {
    const r = resolveSession(c, req.ip ?? null);
    if (r) return { kind: "session", ...r };
  }
  return null;
}

function unauthorized(res: Response) {
  res.status(401).set("WWW-Authenticate", 'Bearer realm="cairn"').json({ error: "not_authenticated" });
}

/** Browsers mark cross-site requests; a state change from another site is never legitimate here. */
export function rejectCrossSite(req: Request, res: Response, next: NextFunction) {
  if (!SAFE.has(req.method) && req.headers["sec-fetch-site"] === "cross-site") {
    return res.status(403).json({ error: "cross_site_blocked" });
  }
  next();
}

/**
 * Session (cookie) or API token. Cookie-authenticated writes additionally need
 * the per-session CSRF token in X-CSRF-Token (synchronizer token pattern).
 * Bearer calls carry no ambient credentials, so they need no CSRF token.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const auth = identify(req);
  if (!auth) return unauthorized(res);
  req.identity = auth;
  if (auth.kind === "session" && !SAFE.has(req.method)) {
    if (req.headers["sec-fetch-site"] === "cross-site") return res.status(403).json({ error: "cross_site_blocked" });
    const header = req.get("x-csrf-token");
    if (!header || !safeEqual(header, auth.session.csrf_token)) {
      return res.status(403).json({ error: "invalid_csrf_token" });
    }
  }
  next();
}

/** Account management (password, sessions, tokens): only from a logged-in browser, never with a token. */
export function requireSession(req: Request, res: Response, next: NextFunction) {
  if (!authConfig.enabled) return res.status(404).json({ error: "auth_disabled" });
  requireAuth(req, res, () => {
    if (req.identity?.kind !== "session") return res.status(403).json({ error: "session_required" });
    next();
  });
}

/** MCP: API token only. A browser cookie must never be enough to drive the tools. */
export function requireToken(req: Request, res: Response, next: NextFunction) {
  const auth = identify(req);
  if (!auth || auth.kind === "session") return unauthorized(res);
  req.identity = auth;
  next();
}
