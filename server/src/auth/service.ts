import { authConfig } from "./config";
import { randomToken, sha256 } from "./crypto";
import { sessionsRepo, tokensRepo, usersRepo, type ApiTokenRow, type SessionRow, type User } from "./repo";

const TOUCH_EVERY_MS = 5 * 60 * 1000;
const TOKEN_TOUCH_EVERY_MS = 60 * 1000;
export const API_TOKEN_PREFIX = "cairn_";

export interface ClientMeta {
  userAgent: string | null;
  ip: string | null;
}

/** New opaque session token. Only its hash is stored; the raw value lives in the cookie. */
export function createSession(userId: number, meta: ClientMeta): { token: string; session: SessionRow } {
  const token = randomToken(32);
  const now = Date.now();
  const session = sessionsRepo.insert({
    token_hash: sha256(token),
    user_id: userId,
    csrf_token: randomToken(24),
    created_at: now,
    last_seen_at: now,
    expires_at: now + authConfig.sessionMaxAgeMs,
    user_agent: meta.userAgent,
    ip: meta.ip,
  });
  return { token, session };
}

export function resolveSession(token: string, ip: string | null): { session: SessionRow; user: User } | null {
  const session = sessionsRepo.findByHash(sha256(token));
  if (!session) return null;
  const now = Date.now();
  if (session.expires_at <= now || now - session.last_seen_at > authConfig.sessionIdleMs) {
    sessionsRepo.removeByHash(session.token_hash);
    return null;
  }
  const user = usersRepo.findById(session.user_id);
  if (!user) return null;
  // Sliding idle window, written at most every few minutes to keep reads cheap.
  if (now - session.last_seen_at > TOUCH_EVERY_MS) {
    sessionsRepo.touch(session.id, now, ip);
    session.last_seen_at = now;
  }
  return { session, user };
}

export function destroySessionToken(token: string) {
  sessionsRepo.removeByHash(sha256(token));
}

export function createApiToken(userId: number, name: string, expiresInDays: number | null) {
  const raw = API_TOKEN_PREFIX + randomToken(32);
  const now = Date.now();
  const row = tokensRepo.insert({
    user_id: userId,
    name,
    token_hash: sha256(raw),
    prefix: raw.slice(0, API_TOKEN_PREFIX.length + 6),
    created_at: now,
    expires_at: expiresInDays ? now + expiresInDays * 24 * 60 * 60 * 1000 : null,
  });
  return { raw, row };
}

export function resolveApiToken(raw: string): { token: ApiTokenRow; user: User } | null {
  if (!raw.startsWith(API_TOKEN_PREFIX) || raw.length > 200) return null;
  const token = tokensRepo.findByHash(sha256(raw));
  if (!token) return null;
  const now = Date.now();
  if (token.expires_at !== null && token.expires_at <= now) return null;
  const user = usersRepo.findById(token.user_id);
  if (!user) return null;
  if (!token.last_used_at || now - token.last_used_at > TOKEN_TOUCH_EVERY_MS) {
    tokensRepo.touch(token.id, now);
    token.last_used_at = now;
  }
  return { token, user };
}

export function purgeExpiredSessions(): number {
  return sessionsRepo.purge(Date.now(), authConfig.sessionIdleMs);
}
