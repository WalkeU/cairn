// Priority scale 1-4 (P1 most urgent): the one-time shift of an old 0-3 database,
// fresh databases, and the legacy 0 accepted from the API. Run: npm test

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const require = createRequire(__filename);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-priority-"));
process.env.DATA_DIR = dataDir;
process.env.CAIRN_AUTH = "off";

// Seed a database in the old shape (CHECK 0-3, default 2) before the app's db module opens it.
{
  const Database = require("better-sqlite3");
  const old = new Database(path.join(dataDir, "cairn.db"));
  old.exec(`
    CREATE TABLE projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT,
      repo_path TEXT, color TEXT NOT NULL DEFAULT '#3a8a74', handoff TEXT, handoff_updated_at TEXT, handoff_author TEXT,
      next_number INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      remotes TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      number INTEGER NOT NULL, title TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'todo',
      priority INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 0 AND 3),
      type TEXT NOT NULL DEFAULT 'feature', parent_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
      position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')), started_at TEXT, done_at TEXT, UNIQUE (project_id, number));
    CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, color TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE ticket_tags (
      ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY (ticket_id, tag_id));
    CREATE TABLE activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE, kind TEXT NOT NULL, body TEXT,
      author TEXT NOT NULL DEFAULT 'ui', meta TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX idx_tickets_project ON tickets(project_id);
    CREATE INDEX idx_tickets_status ON tickets(status);
    INSERT INTO projects (key, name, next_number) VALUES ('OLD', 'Old', 7);
    INSERT INTO tickets (project_id, number, title, priority, parent_id) VALUES
      (1, 1, 'p0', 0, NULL), (1, 2, 'p1', 1, 1), (1, 3, 'p2', 2, NULL), (1, 4, 'p3', 3, NULL),
      (1, 5, 'default', 2, NULL), (1, 6, 'deleted', 2, NULL);
    DELETE FROM tickets WHERE number = 6;
    INSERT INTO tags (name, color) VALUES ('auth', '#ff0000');
    INSERT INTO ticket_tags (ticket_id, tag_id) VALUES (1, 1);
    INSERT INTO activity (project_id, ticket_id, kind, body) VALUES (1, 1, 'created', 'p0');
  `);
  old.close();
}

type DbModule = typeof import("../src/db");
const dbPath = require.resolve("../src/db");
// eslint-disable-next-line @typescript-eslint/no-require-imports
let { db } = require("../src/db") as DbModule;

const prios = () =>
  (db.prepare("SELECT number, priority FROM tickets ORDER BY number").all() as { number: number; priority: number }[]).map(
    (r) => [r.number, r.priority]
  );

describe("migration to priorities 1-4", () => {
  it("shifts every ticket by one", () => {
    assert.deepEqual(prios(), [
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 3],
    ]);
    const marker = db.prepare("SELECT value FROM settings WHERE key = 'priority_scale'").get() as { value: string };
    assert.equal(marker.value, "1-4");
  });

  it("rebuilds the CHECK, the default and the indexes, keeping links", () => {
    const sql = (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'tickets'").get() as { sql: string }).sql;
    assert.match(sql, /DEFAULT 3 CHECK \(priority BETWEEN 1 AND 4\)/);
    const idx = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tickets' AND sql IS NOT NULL").all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    assert.deepEqual(idx.sort(), ["idx_tickets_project", "idx_tickets_status"]);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM ticket_tags").get() as { n: number }).n, 1);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM activity").get() as { n: number }).n, 1);
    assert.equal((db.prepare("SELECT parent_id FROM tickets WHERE number = 2").get() as { parent_id: number }).parent_id, 1);
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    assert.throws(() => db.prepare("UPDATE tickets SET priority = 0 WHERE number = 1").run());
    // The id of the deleted ticket is not handed out again.
    const r = db.prepare("INSERT INTO tickets (project_id, number, title) VALUES (1, 99, 'raw')").run();
    assert.equal(r.lastInsertRowid, 7);
    assert.equal((db.prepare("SELECT priority FROM tickets WHERE number = 99").get() as { priority: number }).priority, 3);
    db.prepare("DELETE FROM tickets WHERE number = 99").run();
  });

  it("does not shift again on the next start", () => {
    db.close();
    delete require.cache[dbPath];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ({ db } = require("../src/db") as DbModule);
    assert.deepEqual(prios(), [
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 3],
    ]);
  });
});

describe("priority validation", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { prioritySchema } = require("../src/validation") as typeof import("../src/validation");

  it("accepts 1-4, maps the old 0 to 1, rejects the rest", () => {
    assert.equal(prioritySchema.parse(0), 1);
    for (const p of [1, 2, 3, 4]) assert.equal(prioritySchema.parse(p), p);
    for (const p of [-1, 5, 1.5, "2"]) assert.throws(() => prioritySchema.parse(p));
  });
});

describe("REST API", () => {
  let server: Server;
  let base = "";
  const post = (url: string, body: unknown) =>
    fetch(base + url, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify(body),
    });

  before(async () => {
    const { createApp } = await import("../src/app");
    server = createApp().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => server.close());

  it("defaults new tickets to P3 and stores 0 as 1", async () => {
    const def = await post("/api/tickets", { project: "OLD", title: "fresh" });
    assert.equal(def.status, 201);
    assert.equal((await def.json()).ticket.priority, 3);
    const legacy = await post("/api/tickets", { project: "OLD", title: "legacy", priority: 0 });
    assert.equal((await legacy.json()).ticket.priority, 1);
    const bad = await post("/api/tickets", { project: "OLD", title: "bad", priority: 5 });
    assert.equal(bad.status, 400);
  });
});

describe("fresh database", () => {
  it("starts on the new scale and is marked as migrated", () => {
    const freshDir = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-priority-fresh-"));
    const prev = process.env.DATA_DIR;
    process.env.DATA_DIR = freshDir;
    delete require.cache[dbPath];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fresh = (require("../src/db") as DbModule).db;
    process.env.DATA_DIR = prev;
    const marker = fresh.prepare("SELECT value FROM settings WHERE key = 'priority_scale'").get() as { value: string };
    assert.equal(marker.value, "1-4");
    fresh.prepare("INSERT INTO projects (key, name) VALUES ('NEW', 'New')").run();
    fresh.prepare("INSERT INTO tickets (project_id, number, title) VALUES (1, 1, 'x')").run();
    assert.equal((fresh.prepare("SELECT priority FROM tickets").get() as { priority: number }).priority, 3);
    fresh.close();
  });
});
