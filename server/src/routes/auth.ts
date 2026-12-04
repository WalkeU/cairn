import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { authConfig } from "../auth/config";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "../auth/cookies";
import {
  PASSWORD_MAX,
  burnPasswordCheck,
  hashPassword,
  needsRehash,
  passwordProblem,
  safeEqual,
  verifyPassword,
} from "../auth/crypto";
import { identify, rejectCrossSite, requireSession } from "../auth/middleware";
import { Lockout, WindowLimiter } from "../auth/rateLimit";
import { sessionsRepo, tokensRepo, usersRepo, type ApiTokenRow, type SessionRow, type User } from "../auth/repo";
import { createApiToken, createSession, destroySessionToken } from "../auth/service";
import { consumeSetupCode, currentSetupCode, normalizeCode } from "../auth/setup";

export const authRouter = Router();

// Exported so the tests can reset them between cases.
export const limiters = {
  loginIp: new WindowLimiter(20, 15 * 60_000),
  setupIp: new WindowLimiter(10, 15 * 60_000),
  passwordIp: new WindowLimiter(10, 15 * 60_000),
  account: new Lockout(),
};
setInterval(() => {
  limiters.loginIp.sweep();
  limiters.setupIp.sweep();
  limiters.passwordIp.sweep();
  limiters.account.sweep();
}, 10 * 60_000).unref();

const username = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[\p{L}\p{N}._@-]+$/u, "username_chars");
const password = z.string().min(1).max(PASSWORD_MAX);

const setupSchema = z.object({ setup_code: z.string().min(1).max(64), username, password });
const loginSchema = z.object({ username: z.string().trim().min(1).max(40), password });
const passwordSchema = z.object({ current_password: password, new_password: password });
const tokenSchema = z.object({
  name: z.string().trim().min(1).max(40),
  expires_in_days: z.number().int().min(1).max(3650).nullable().optional(),
});

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
const publicUser = (u: User) => ({ id: u.id, username: u.username });
const publicSession = (s: SessionRow, currentId: number | null) => ({
  id: s.id,
  created_at: iso(s.created_at),
  last_seen_at: iso(s.last_seen_at),
  expires_at: iso(s.expires_at),
  user_agent: s.user_agent,
  ip: s.ip,
  current: s.id === currentId,
});
const publicToken = (t: ApiTokenRow) => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  created_at: iso(t.created_at),
  last_used_at: iso(t.last_used_at),
  expires_at: iso(t.expires_at),
});

function tooMany(res: Response, retryAfterSec: number) {
  res.set("Retry-After", String(retryAfterSec)).status(429).json({ error: "too_many_attempts", retry_after: retryAfterSec });
}

function startSession(req: Request, res: Response, user: User) {
  // Rotation: whatever session this browser had before is dropped, a fresh token is issued.
  const old = readSessionCookie(req);
  if (old) destroySessionToken(old);
  const { token, session } = createSession(user.id, {
    userAgent: (req.get("user-agent") || "").slice(0, 300) || null,
    ip: req.ip ?? null,
  });
  setSessionCookie(req, res, token, authConfig.sessionMaxAgeMs);
  return { user: publicUser(user), csrf_token: session.csrf_token };
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown> | unknown) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res)).catch(next);

function disabled(res: Response) {
  res.status(404).json({ error: "auth_disabled" });
}

authRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
authRouter.use(rejectCrossSite);

authRouter.get("/state", (req, res) => {
  if (!authConfig.enabled) {
    return res.json({ auth_enabled: false, setup_required: false, user: null, csrf_token: null });
  }
  const setupRequired = usersRepo.count() === 0;
  const auth = req.headers.authorization ? null : identify(req);
  if (!auth && readSessionCookie(req)) clearSessionCookie(req, res);
  res.json({
    auth_enabled: true,
    setup_required: setupRequired,
    user: auth?.kind === "session" ? publicUser(auth.user) : null,
    csrf_token: auth?.kind === "session" ? auth.session.csrf_token : null,
  });
});

authRouter.post(
  "/setup",
  wrap(async (req, res) => {
    if (!authConfig.enabled) return disabled(res);
    if (usersRepo.count() > 0) return res.status(409).json({ error: "already_set_up" });
    const lim = limiters.setupIp.hit(req.ip || "?");
    if (!lim.ok) return tooMany(res, lim.retryAfterSec);
    const body = setupSchema.parse(req.body);
    if (!safeEqual(normalizeCode(body.setup_code), normalizeCode(currentSetupCode()))) {
      return res.status(403).json({ error: "invalid_setup_code" });
    }
    const problem = passwordProblem(body.password, body.username);
    if (problem) return res.status(400).json({ error: problem });
    const hash = await hashPassword(body.password);
    // Re-check inside a transaction: two racing setup calls must not create two owners.
    const user = db.transaction(() => (usersRepo.count() > 0 ? null : usersRepo.create(body.username, hash)))();
    if (!user) return res.status(409).json({ error: "already_set_up" });
    consumeSetupCode();
    res.status(201).json(startSession(req, res, user));
  })
);

authRouter.post(
  "/login",
  wrap(async (req, res) => {
    if (!authConfig.enabled) return disabled(res);
    const lim = limiters.loginIp.hit(req.ip || "?");
    if (!lim.ok) return tooMany(res, lim.retryAfterSec);
    const body = loginSchema.parse(req.body);
    const key = body.username.toLowerCase();
    const locked = limiters.account.retryAfterSec(key);
    if (locked) return tooMany(res, locked);

    const user = usersRepo.findByUsername(body.username);
    let ok = false;
    if (user) ok = await verifyPassword(body.password, user.password_hash);
    else await burnPasswordCheck(body.password);
    if (!user || !ok) {
      limiters.account.fail(key);
      return res.status(401).json({ error: "invalid_credentials" });
    }
    limiters.account.success(key);
    if (needsRehash(user.password_hash)) usersRepo.rehash(user.id, await hashPassword(body.password));
    res.json(startSession(req, res, user));
  })
);

authRouter.post("/logout", (req, res) => {
  const token = readSessionCookie(req);
  if (token) destroySessionToken(token);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// ---- Account management: logged-in browser session only ----

authRouter.get("/sessions", requireSession, (req, res) => {
  const a = req.identity as Extract<typeof req.identity, { kind: "session" }>;
  res.json({ sessions: sessionsRepo.list(a.user.id).map((s) => publicSession(s, a.session.id)) });
});

authRouter.delete("/sessions/:id", requireSession, (req, res) => {
  const a = req.identity as Extract<typeof req.identity, { kind: "session" }>;
  const id = Number(req.params.id);
  if (!sessionsRepo.remove(id, a.user.id)) return res.status(404).json({ error: "not_found" });
  if (id === a.session.id) clearSessionCookie(req, res);
  res.json({ ok: true, current: id === a.session.id });
});

authRouter.post("/sessions/revoke-others", requireSession, (req, res) => {
  const a = req.identity as Extract<typeof req.identity, { kind: "session" }>;
  res.json({ ok: true, revoked: sessionsRepo.removeOthers(a.user.id, a.session.id) });
});

authRouter.post(
  "/password",
  requireSession,
  wrap(async (req, res) => {
    const a = req.identity as Extract<typeof req.identity, { kind: "session" }>;
    const lim = limiters.passwordIp.hit(req.ip || "?");
    if (!lim.ok) return tooMany(res, lim.retryAfterSec);
    const body = passwordSchema.parse(req.body);
    if (!(await verifyPassword(body.current_password, a.user.password_hash))) {
      return res.status(401).json({ error: "invalid_current_password" });
    }
    const problem = passwordProblem(body.new_password, a.user.username);
    if (problem) return res.status(400).json({ error: problem });
    usersRepo.setPassword(a.user.id, await hashPassword(body.new_password));
    // Every other device is logged out; this one stays.
    const revoked = sessionsRepo.removeOthers(a.user.id, a.session.id);
    res.json({ ok: true, revoked });
  })
);

authRouter.get("/tokens", requireSession, (req, res) => {
  res.json({ tokens: tokensRepo.list(req.identity!.user!.id).map(publicToken) });
});

authRouter.post("/tokens", requireSession, (req, res) => {
  const body = tokenSchema.parse(req.body);
  const { raw, row } = createApiToken(req.identity!.user!.id, body.name, body.expires_in_days ?? null);
  res.status(201).json({ token: raw, api_token: publicToken(row) });
});

authRouter.delete("/tokens/:id", requireSession, (req, res) => {
  if (!tokensRepo.remove(Number(req.params.id), req.identity!.user!.id)) {
    return res.status(404).json({ error: "not_found" });
  }
  res.json({ ok: true });
});

authRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof z.ZodError) {
    return res.status(400).json({ error: "invalid_input", message: err.issues[0]?.message, details: err.flatten() });
  }
  next(err);
});
