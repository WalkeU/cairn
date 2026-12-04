// Workflow columns (v0.3): migration from the old statuses, legacy aliases,
// release_tickets and settings. Runs on a throwaway DB that starts in the
// pre-v0.3 shape. Run: npm test

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-workflow-"));
process.env.DATA_DIR = dataDir;

// Seed an old database before the app's db module opens it.
{
  const require = createRequire(__filename);
  const Database = require("better-sqlite3");
  const old = new Database(path.join(dataDir, "cairn.db"));
  old.exec(`
    CREATE TABLE projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT,
      repo_path TEXT, color TEXT NOT NULL DEFAULT '#3a8a74', handoff TEXT, handoff_updated_at TEXT, handoff_author TEXT,
      next_number INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      number INTEGER NOT NULL, title TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'backlog',
      priority INTEGER NOT NULL DEFAULT 2, type TEXT NOT NULL DEFAULT 'feature', parent_id INTEGER,
      position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')), started_at TEXT, done_at TEXT, UNIQUE (project_id, number));
    CREATE TABLE activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, ticket_id INTEGER, kind TEXT NOT NULL,
      body TEXT, author TEXT NOT NULL DEFAULT 'ui', meta TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO projects (key, name, next_number) VALUES ('OLD', 'Old', 6);
    INSERT INTO tickets (project_id, number, title, status, position) VALUES
      (1, 1, 'backlog one', 'backlog', 0),
      (1, 2, 'next one', 'next', 0),
      (1, 3, 'working one', 'in_progress', 0),
      (1, 4, 'review one', 'review', 0),
      (1, 5, 'next two', 'next', 1);
    INSERT INTO activity (project_id, ticket_id, kind, body, meta) VALUES
      (1, 3, 'status', 'Következő → Folyamatban', '{"from":"next","to":"in_progress"}');
  `);
  old.close();
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { db } = require("../src/db") as typeof import("../src/db");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { service } = require("../src/service") as typeof import("../src/service");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { settingsRepo } = require("../src/repositories/settings") as typeof import("../src/repositories/settings");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { statusSchema, updateSettingsSchema } = require("../src/validation") as typeof import("../src/validation");

const status = (n: number) =>
  (db.prepare("SELECT status FROM tickets WHERE number = ?").get(n) as { status: string }).status;

describe("migration to workflow columns", () => {
  it("maps the old statuses", () => {
    assert.equal(status(1), "backlog");
    assert.equal(status(2), "todo");
    assert.equal(status(3), "working");
    assert.equal(status(4), "test");
  });

  it("keeps the order of former next tickets in Todo", () => {
    const order = (
      db.prepare("SELECT number FROM tickets WHERE status = 'todo' ORDER BY position").all() as { number: number }[]
    ).map((r) => r.number);
    assert.deepEqual(order, [2, 5]);
  });

  it("shifts priorities to the 1-4 scale (table without the old CHECK)", () => {
    const rows = db.prepare("SELECT DISTINCT priority FROM tickets").all() as { priority: number }[];
    assert.deepEqual(rows, [{ priority: 3 }]);
  });

  it("rewrites status log meta", () => {
    const meta = (db.prepare("SELECT meta FROM activity WHERE kind = 'status'").get() as { meta: string }).meta;
    assert.deepEqual(JSON.parse(meta), { from: "todo", to: "working" });
  });
});

describe("legacy status names", () => {
  it("are accepted and mapped", () => {
    assert.equal(statusSchema.parse("in_progress"), "working");
    assert.equal(statusSchema.parse("next"), "todo");
    assert.equal(statusSchema.parse("backlog"), "backlog");
    assert.equal(statusSchema.parse("review"), "test");
    assert.equal(statusSchema.parse("ready"), "ready");
    assert.throws(() => statusSchema.parse("toString"));
  });
});

describe("release flow", () => {
  it("new tickets default to todo", () => {
    const t = service.createTicket({ project: "OLD", title: "fresh" }, "test");
    assert.equal(t.status, "todo");
  });

  it("release_tickets moves every ready ticket to done and logs the version", () => {
    service.updateTicket("OLD-3", { status: "ready" }, "test");
    service.updateTicket("OLD-4", { status: "ready" }, "test");
    const done = service.releaseTickets("OLD", "v9.9.9", "test");
    assert.deepEqual(done.map((t) => t.key).sort(), ["OLD-0003", "OLD-0004"]);
    assert.equal(status(3), "done");
    assert.ok(done.every((t) => t.done_at));
    const notes = db
      .prepare("SELECT COUNT(*) AS n FROM activity WHERE body = 'Released: v9.9.9'")
      .get() as { n: number };
    assert.equal(notes.n, 2);
    assert.equal(service.releaseTickets("OLD", "v9.9.10", "test").length, 0);
  });

  it("project status groups the new columns", () => {
    service.updateTicket("OLD-1", { status: "ready" }, "test");
    const s = service.projectStatus("OLD");
    assert.deepEqual(s.ready.map((t) => t.key), ["OLD-0001"]);
    assert.equal(s.todo_count, 3);
    assert.equal(s.backlog_count, 0);
    assert.equal(s.recently_done.length, 2);
  });
});

describe("tags setting", () => {
  it("is off by default and then ignores tags", () => {
    assert.equal(settingsRepo.get().tags_enabled, false);
    const t = service.createTicket({ project: "OLD", title: "no tags", tags: ["x"] }, "test");
    assert.equal(t.tags.length, 0);
  });

  it("applies tags once switched on", () => {
    settingsRepo.update({ tags_enabled: true });
    const t = service.createTicket({ project: "OLD", title: "with tags", tags: ["x"] }, "test");
    assert.deepEqual(t.tags.map((g) => g.name), ["x"]);
    settingsRepo.update({ tags_enabled: false });
    assert.equal(settingsRepo.get().tags_enabled, false);
  });
});

describe("settings", () => {
  it("defaults to 30 days and persists updates", () => {
    assert.equal(settingsRepo.get().done_archive_days, 30);
    assert.equal(settingsRepo.update({ done_archive_days: 7 }).done_archive_days, 7);
    assert.equal(settingsRepo.get().done_archive_days, 7);
  });
});

describe("board_columns setting", () => {
  it("defaults to auto", () => {
    assert.equal(settingsRepo.get().board_columns, "auto");
  });

  it("stores fit, auto and 2-6", () => {
    for (const v of ["fit", "auto", 2, 3, 4, 5, 6] as const) {
      assert.equal(settingsRepo.update({ board_columns: v }).board_columns, v);
      assert.equal(settingsRepo.get().board_columns, v);
    }
    settingsRepo.update({ board_columns: "auto" });
  });

  it("rejects invalid values", () => {
    for (const v of [1, 7, 3.5, "3", "wide", null, true]) {
      assert.equal(updateSettingsSchema.safeParse({ board_columns: v }).success, false, `accepted ${String(v)}`);
    }
    assert.equal(updateSettingsSchema.safeParse({ board_columns: 4 }).success, true);
  });

  it("falls back to the default on a corrupt stored value", () => {
    db.prepare("UPDATE settings SET value = 'bogus' WHERE key = 'board_columns'").run();
    assert.equal(settingsRepo.get().board_columns, "auto");
  });
});
