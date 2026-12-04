import { db } from "../db";

// Timestamps in the auth tables are epoch milliseconds (cheap comparisons for expiry).

export interface User {
  id: number;
  username: string;
  password_hash: string;
  created_at: number;
  password_changed_at: number;
}

export interface SessionRow {
  id: number;
  token_hash: string;
  user_id: number;
  csrf_token: string;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  user_agent: string | null;
  ip: string | null;
}

export interface ApiTokenRow {
  id: number;
  user_id: number;
  name: string;
  token_hash: string;
  prefix: string;
  created_at: number;
  last_used_at: number | null;
  expires_at: number | null;
}

const q = {
  userCount: db.prepare("SELECT COUNT(*) AS n FROM users"),
  userById: db.prepare("SELECT * FROM users WHERE id = ?"),
  userByName: db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE"),
  userList: db.prepare("SELECT * FROM users ORDER BY id"),
  userInsert: db.prepare(
    "INSERT INTO users (username, password_hash, created_at, password_changed_at) VALUES (?, ?, ?, ?) RETURNING *"
  ),
  userSetPassword: db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?"),
  userRehash: db.prepare("UPDATE users SET password_hash = ? WHERE id = ?"),

  sessionInsert: db.prepare(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, last_seen_at, expires_at, user_agent, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
  ),
  sessionByHash: db.prepare("SELECT * FROM sessions WHERE token_hash = ?"),
  sessionTouch: db.prepare("UPDATE sessions SET last_seen_at = ?, ip = ? WHERE id = ?"),
  sessionDelete: db.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?"),
  sessionDeleteByHash: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
  sessionDeleteOthers: db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?"),
  sessionDeleteAll: db.prepare("DELETE FROM sessions WHERE user_id = ?"),
  sessionList: db.prepare("SELECT * FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC"),
  sessionPurge: db.prepare("DELETE FROM sessions WHERE expires_at <= ? OR last_seen_at <= ?"),

  tokenInsert: db.prepare(
    `INSERT INTO api_tokens (user_id, name, token_hash, prefix, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING *`
  ),
  tokenByHash: db.prepare("SELECT * FROM api_tokens WHERE token_hash = ?"),
  tokenTouch: db.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?"),
  tokenDelete: db.prepare("DELETE FROM api_tokens WHERE id = ? AND user_id = ?"),
  tokenList: db.prepare("SELECT * FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC"),
};

export const usersRepo = {
  count: () => (q.userCount.get() as { n: number }).n,
  findById: (id: number) => q.userById.get(id) as User | undefined,
  findByUsername: (username: string) => q.userByName.get(username.trim()) as User | undefined,
  list: () => q.userList.all() as User[],
  create(username: string, passwordHash: string): User {
    const now = Date.now();
    return q.userInsert.get(username.trim(), passwordHash, now, now) as User;
  },
  setPassword(id: number, passwordHash: string) {
    q.userSetPassword.run(passwordHash, Date.now(), id);
  },
  /** Parameter upgrade on login; not a password change, sessions stay. */
  rehash(id: number, passwordHash: string) {
    q.userRehash.run(passwordHash, id);
  },
};

export const sessionsRepo = {
  insert(s: Omit<SessionRow, "id">): SessionRow {
    return q.sessionInsert.get(
      s.token_hash, s.user_id, s.csrf_token, s.created_at, s.last_seen_at, s.expires_at, s.user_agent, s.ip
    ) as SessionRow;
  },
  findByHash: (hash: string) => q.sessionByHash.get(hash) as SessionRow | undefined,
  touch: (id: number, now: number, ip: string | null) => q.sessionTouch.run(now, ip, id),
  remove: (id: number, userId: number) => q.sessionDelete.run(id, userId).changes > 0,
  removeByHash: (hash: string) => q.sessionDeleteByHash.run(hash),
  removeOthers: (userId: number, keepId: number) => q.sessionDeleteOthers.run(userId, keepId).changes,
  removeAll: (userId: number) => q.sessionDeleteAll.run(userId).changes,
  list: (userId: number) => q.sessionList.all(userId) as SessionRow[],
  purge: (now: number, idleMs: number) => q.sessionPurge.run(now, now - idleMs).changes,
};

export const tokensRepo = {
  insert(t: Omit<ApiTokenRow, "id" | "last_used_at">): ApiTokenRow {
    return q.tokenInsert.get(t.user_id, t.name, t.token_hash, t.prefix, t.created_at, t.expires_at) as ApiTokenRow;
  },
  findByHash: (hash: string) => q.tokenByHash.get(hash) as ApiTokenRow | undefined,
  touch: (id: number, now: number) => q.tokenTouch.run(now, id),
  remove: (id: number, userId: number) => q.tokenDelete.run(id, userId).changes > 0,
  list: (userId: number) => q.tokenList.all(userId) as ApiTokenRow[],
};
