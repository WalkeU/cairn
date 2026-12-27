import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const dataDir = process.env.DATA_DIR || path.join(__dirname, "..", "..", "data");

try {
  fs.mkdirSync(dataDir, { recursive: true });
  const probeFile = path.join(dataDir, ".write-test");
  fs.writeFileSync(probeFile, "ok");
  fs.unlinkSync(probeFile);
} catch (err) {
  console.error("=".repeat(60));
  console.error(` Cannot write to the data directory: ${dataDir}`);
  console.error(` Reason: ${(err as NodeJS.ErrnoException).code} - ${(err as Error).message}`);
  console.error("=".repeat(60));
  throw err;
}

export const db = new Database(path.join(dataDir, "cairn.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Captured before the schema below creates it: a brand-new database starts on the current priority scale.
const freshDb = !db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tickets'`).get();

db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    repo_path TEXT,
    color TEXT NOT NULL DEFAULT '#3a8a74',
    -- "Hol tartok" (handoff): the where-I-left-off note, overwritten at the end of a session.
    handoff TEXT,
    handoff_updated_at TEXT,
    handoff_author TEXT,
    -- Per-project ticket counter. Never decremented, so numbers are never reused.
    next_number INTEGER NOT NULL DEFAULT 1,
    archived INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'todo',
    priority INTEGER NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 4),
    type TEXT NOT NULL DEFAULT 'feature',
    parent_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT,
    done_at TEXT,
    UNIQUE (project_id, number)
  );

  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ticket_tags (
    ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (ticket_id, tag_id)
  );

  -- Activity log: everything that happened, per project and optionally per ticket.
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    body TEXT,
    author TEXT NOT NULL DEFAULT 'ui',
    meta TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_tickets_project ON tickets(project_id);
  CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
  CREATE INDEX IF NOT EXISTS idx_activity_project ON activity(project_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_activity_ticket ON activity(ticket_id, created_at);

  -- Auth (optional, CAIRN_AUTH). Timestamps are epoch ms. Tokens are stored only as SHA-256 hashes.
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    password_changed_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    user_agent TEXT,
    ip TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS api_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    expires_at INTEGER
  );
`);

// Migrations: additive, guarded by PRAGMA table_info.
export type ColumnInfo = { name: string; notnull: number };

function columns(table: string): ColumnInfo[] {
  return db.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
}

// v0.2.0: git remotes (JSON array of normalized "host/owner/repo") identify a
// project from any clone, worktree or machine.
if (!columns("projects").some((c) => c.name === "remotes")) {
  db.exec(`ALTER TABLE projects ADD COLUMN remotes TEXT NOT NULL DEFAULT '[]'`);
}

// v0.3.0: workflow columns (backlog tab + todo, working, blocked, test, ready,
// done). Old statuses are mapped once (backlog stays backlog); status log entries keep their text but their meta
// is rewritten so filters on it stay consistent.
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);
{
  const MAP: [string, string][] = [
    ["next", "todo"],
    ["in_progress", "working"],
    ["review", "test"],
  ];
  const legacy = db
    .prepare(`SELECT COUNT(*) AS n FROM tickets WHERE status IN ('next','in_progress','review')`)
    .get() as { n: number };
  if (legacy.n > 0) {
    db.transaction(() => {
      const upd = db.prepare(`UPDATE tickets SET status = ? WHERE status = ?`);
      for (const [from, to] of MAP) upd.run(to, from);
    })();
  }
  const metaUpd = db.prepare(
    `UPDATE activity SET meta = json_set(meta, ?, ?) WHERE kind = 'status' AND json_valid(meta) AND json_extract(meta, ?) = ?`
  );
  db.transaction(() => {
    for (const field of ["$.from", "$.to"]) {
      for (const [from, to] of MAP) metaUpd.run(field, to, field, from);
    }
  })();
}

// Priority scale 0-3 -> 1-4 (P1 is the most urgent, default P3). Every ticket is shifted by +1 exactly
// once, guarded by the settings row priority_scale = '1-4' written in the same transaction. A fresh
// database is created on the new scale and only gets the marker. Tables created with the old
// CHECK (priority BETWEEN 0 AND 3) are rebuilt, since SQLite cannot alter a CHECK constraint; the
// rebuild keeps every column (also ones added by later migrations), the rows, ids and indexes;
// ids are unchanged, so ticket_tags, activity and parent_id references stay valid.
// No activity meta stores priority values, so the log needs no rewrite.
{
  const marker = db.prepare(`SELECT value FROM settings WHERE key = 'priority_scale'`).get() as
    | { value: string }
    | undefined;
  const writeMarker = db.prepare(
    `INSERT INTO settings (key, value) VALUES ('priority_scale', '1-4') ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  if (freshDb) {
    if (!marker) writeMarker.run();
  } else if (marker?.value !== "1-4") {
    const tableSql = (
      db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tickets'`).get() as { sql: string }
    ).sql;
    const oldCheck = /DEFAULT\s+2\s+CHECK\s*\(\s*priority\s+BETWEEN\s+0\s+AND\s+3\s*\)/i;
    const shifted = `MIN(MAX(priority + 1, 1), 4)`;
    if (oldCheck.test(tableSql)) {
      const newSql = tableSql
        .replace(oldCheck, "DEFAULT 3 CHECK (priority BETWEEN 1 AND 4)")
        .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?tickets["`]?/i, "CREATE TABLE tickets_new");
      const cols = columns("tickets").map((c) => c.name);
      const select = cols.map((c) => (c === "priority" ? shifted : `"${c}"`)).join(", ");
      const indexes = (
        db
          .prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tickets' AND sql IS NOT NULL`)
          .all() as { sql: string }[]
      ).map((r) => r.sql);
      // AUTOINCREMENT high-water mark, so ids of deleted tickets are not handed out again.
      const seq =
        (db.prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'tickets'`).get() as { seq: number } | undefined)
          ?.seq ?? 0;
      // foreign_keys can only be switched outside a transaction; with it on, DROP TABLE would cascade
      // into ticket_tags and activity.
      db.pragma("foreign_keys = OFF");
      try {
        db.transaction(() => {
          db.exec(newSql);
          db.exec(`INSERT INTO tickets_new (${cols.map((c) => `"${c}"`).join(", ")}) SELECT ${select} FROM tickets`);
          db.exec(`DROP TABLE tickets`);
          db.exec(`ALTER TABLE tickets_new RENAME TO tickets`);
          for (const sql of indexes) db.exec(sql);
          db.prepare(`DELETE FROM sqlite_sequence WHERE name = 'tickets'`).run();
          db.prepare(
            `INSERT INTO sqlite_sequence (name, seq) VALUES ('tickets', MAX(?, (SELECT IFNULL(MAX(id), 0) FROM tickets)))`
          ).run(seq);
          writeMarker.run();
        })();
      } finally {
        db.pragma("foreign_keys = ON");
      }
    } else {
      db.transaction(() => {
        db.exec(`UPDATE tickets SET priority = ${shifted}`);
        writeMarker.run();
      })();
    }
  }
}

// v0.5: the built-in general project (GENERAL, project "*") for tickets that are
// not about one repo, and old ticket keys of moved tickets. Idempotent: an
// existing GENERAL (or legacy EGYEB) project gets flagged instead of a second one
// being created.
if (!columns("projects").some((c) => c.name === "is_general")) {
  db.exec(`ALTER TABLE projects ADD COLUMN is_general INTEGER NOT NULL DEFAULT 0`);
}
db.exec(`
  CREATE TABLE IF NOT EXISTS ticket_key_aliases (
    old_key TEXT PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_ticket_key_aliases_ticket ON ticket_key_aliases(ticket_id);
`);
export const GENERAL_PROJECT = {
  key: "GENERAL",
  name: "General",
  color: "#71717a",
  description: "Tickets not tied to one project: work across several apps or everything.",
} as const;
/** Keys an existing project may already use for it (EGYEB: installs before the English release). */
const GENERAL_LEGACY_KEYS = ["GENERAL", "EGYEB"];
/** Creates the general project, or flags an existing one by key. A no-op once there is one. */
export const ensureGeneralProject = db.transaction(() => {
  if (db.prepare(`SELECT 1 FROM projects WHERE is_general = 1`).get()) return;
  const existing = GENERAL_LEGACY_KEYS.map(
    (k) => db.prepare(`SELECT id FROM projects WHERE key = ?`).get(k) as { id: number } | undefined
  ).find(Boolean);
  if (existing) {
    db.prepare(`UPDATE projects SET is_general = 1, archived = 0 WHERE id = ?`).run(existing.id);
    return;
  }
  db.prepare(
    `INSERT INTO projects (key, name, description, color, is_general, position)
     VALUES (@key, @name, @description, @color, 1, (SELECT COALESCE(MAX(position), -1) + 1 FROM projects))`
  ).run(GENERAL_PROJECT);
});
ensureGeneralProject();

// Reminders and deadlines (schedule.ts). Days are YYYY-MM-DD. remind_anchor is the day the series was
// set to, which monthly repeats count from; dates_by is who set them last.
{
  const have = new Set(columns("tickets").map((c) => c.name));
  for (const col of [
    "due_on TEXT",
    "due_release INTEGER NOT NULL DEFAULT 0",
    "remind_on TEXT",
    "remind_repeat TEXT",
    "remind_anchor TEXT",
    "snoozed_until TEXT",
    "dates_by TEXT",
  ]) {
    if (!have.has(col.split(" ")[0])) db.exec(`ALTER TABLE tickets ADD COLUMN ${col}`);
  }
}

// Versions of the project note, append-only so no text is ever lost. projects.handoff stays as the
// current text for the lists. The first run imports the note with its earlier versions, whose full
// text the activity log has.
if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'handoff_versions'`).get()) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE handoff_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        body TEXT,
        author TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX idx_handoff_versions_project ON handoff_versions(project_id, id);
      INSERT INTO handoff_versions (project_id, body, author, created_at)
        SELECT project_id, body, author, created_at FROM activity
        WHERE kind = 'handoff' AND body IS NOT NULL ORDER BY created_at, id;
      INSERT INTO handoff_versions (project_id, body, author, created_at)
        SELECT p.id, NULLIF(TRIM(p.handoff), ''), COALESCE(p.handoff_author, 'ui'), COALESCE(p.handoff_updated_at, datetime('now'))
        FROM projects p
        WHERE NULLIF(TRIM(p.handoff), '') IS NOT
          (SELECT TRIM(h.body) FROM handoff_versions h WHERE h.project_id = p.id ORDER BY h.id DESC LIMIT 1);
    `);
  })();
}
