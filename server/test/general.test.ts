// The built-in general project (GENERAL, project "*") and moving tickets between
// projects. Runs on a throwaway DB that already has a legacy EGYEB project from
// before the feature, plus a real server (auth off) for the REST and MCP doors.
// Run: npm test

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-general-"));
process.env.DATA_DIR = dataDir;
process.env.CAIRN_AUTH = "off";

// A legacy EGYEB project (the key older installs used) made by hand before the feature existed (archived, even).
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
    INSERT INTO projects (key, name, archived, position) VALUES ('EGYEB', 'My misc', 1, 0), ('CAIRN', 'Cairn', 0, 1);
  `);
  old.close();
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { db, ensureGeneralProject } = require("../src/db") as typeof import("../src/db");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { service, findTicket } = require("../src/service") as typeof import("../src/service");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { projectsRepo } = require("../src/repositories/projects") as typeof import("../src/repositories/projects");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { activityRepo } = require("../src/repositories/activity") as typeof import("../src/repositories/activity");

const generalCount = () => (db.prepare("SELECT COUNT(*) AS n FROM projects WHERE is_general = 1").get() as { n: number }).n;

let base = "";
let server: Server;

before(async () => {
  const { createApp } = await import("../src/app");
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server?.close();
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* Windows may still hold the WAL file */
  }
});

async function rest(method: string, url: string, body?: unknown) {
  const res = await fetch(base + url, {
    method,
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

async function mcpTool(name: string, args: Record<string, unknown>): Promise<string> {
  const res = await fetch(base + "/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const raw = await res.text();
  const json = raw.trim().startsWith("{") ? JSON.parse(raw) : JSON.parse(raw.split("\n").find((l) => l.startsWith("data:"))!.slice(5));
  return json.result.content[0].text as string;
}

describe("general project migration", () => {
  it("flags an existing EGYEB project instead of creating a second one", () => {
    const g = projectsRepo.general()!;
    assert.equal(g.key, "EGYEB");
    assert.equal(g.name, "My misc");
    assert.equal(g.is_general, true);
    assert.equal(g.archived, false);
    assert.equal(generalCount(), 1);
    assert.equal(projectsRepo.list(true).length, 2);
  });

  it("is idempotent and creates the project when there is none", () => {
    ensureGeneralProject();
    assert.equal(generalCount(), 1);
    db.prepare("DELETE FROM projects WHERE key = 'EGYEB'").run();
    ensureGeneralProject();
    ensureGeneralProject();
    const g = projectsRepo.general()!;
    assert.equal(g.key, "GENERAL");
    assert.equal(g.name, "General");
    assert.equal(g.color, "#71717a");
    assert.deepEqual(g.remotes, []);
    assert.equal(generalCount(), 1);
  });

  it("is listed last", () => {
    projectsRepo.create({ key: "ZED", name: "Zed" });
    const keys = projectsRepo.list().map((p) => p.key);
    assert.equal(keys[keys.length - 1], "GENERAL");
  });
});

describe('project "*"', () => {
  it("resolves to the general project in any spelling", () => {
    for (const ref of ["*", " * ", "general", "GENERAL", "egyeb", "Egyéb"]) {
      assert.equal(projectsRepo.resolveDetailed(ref)?.project.key, "GENERAL", ref);
    }
    assert.equal(projectsRepo.resolveDetailed("*")?.via, "general");
  });

  it("works for create_ticket and search filters", () => {
    const t = service.createTicket({ project: "*", title: "healthz mindenhol", priority: 2 }, "test");
    assert.equal(t.key, "GENERAL-0001");
    assert.deepEqual(service.listTickets({ projects: ["general"] }).map((x) => x.key), ["GENERAL-0001"]);
  });
});

describe("general project protection", () => {
  it("cannot be deleted, archived or given a remote, but can be renamed", async () => {
    assert.equal((await rest("DELETE", "/api/projects/GENERAL?confirm=GENERAL")).status, 409);
    const arch = await rest("PATCH", "/api/projects/GENERAL", { archived: true });
    assert.equal(arch.status, 409);
    assert.equal(arch.json.error, "general_project");
    assert.equal((await rest("PATCH", "/api/projects/GENERAL", { remotes: ["github.com/a/b"] })).status, 409);
    const ok = await rest("PATCH", "/api/projects/GENERAL", { name: "Shared", color: "#777777" });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.project.name, "Shared");
    assert.equal(projectsRepo.general()!.archived, false);
    const viaMcp = await mcpTool("update_project", { project: "*", add_remotes: ["github.com/a/b"] });
    assert.match(viaMcp, /general_project/);
  });
});

describe("moving tickets", () => {
  it("assigns the next key of the target and keeps the old key as an alias", async () => {
    service.createTicket({ project: "CAIRN", title: "one" }, "test");
    service.createTicket({ project: "CAIRN", title: "two" }, "test");
    const parent = service.createTicket({ project: "CAIRN", title: "healthz", priority: 1, status: "working" }, "test");
    assert.equal(parent.key, "CAIRN-0003");
    service.createTicket({ project: "CAIRN", title: "sub a", parent: parent.key }, "test");
    service.createTicket({ project: "CAIRN", title: "sub b", parent: parent.key }, "test");
    service.log({ ticket: parent.key }, { body: "earlier note" }, "test");

    const r = await rest("POST", "/api/tickets/CAIRN-0003/move", { project: "*" });
    assert.equal(r.status, 200);
    const moved = r.json.ticket;
    assert.equal(moved.id, parent.id);
    assert.equal(moved.key, "GENERAL-0002");
    assert.equal(moved.status, "working");
    assert.equal(moved.priority, 1);

    // Old key keeps working: service, REST and MCP.
    assert.equal(findTicket("CAIRN-0003")?.id, parent.id);
    assert.equal(findTicket("cairn-3")?.id, parent.id);
    const got = await rest("GET", "/api/tickets/CAIRN-0003");
    assert.equal(got.json.ticket.key, "GENERAL-0002");
    assert.match(await mcpTool("get_ticket", { key: "CAIRN-0003" }), /# GENERAL-0002: healthz/);
    service.updateTicket("CAIRN-0003", { title: "healthz endpoint" }, "test");
    assert.equal(findTicket("GENERAL-0002")?.title, "healthz endpoint");
    assert.deepEqual(service.listTickets({ query: "CAIRN-0003" }).map((t) => t.key), ["GENERAL-0002"]);

    // History kept, earlier entries show the current key.
    const log = activityRepo.list({ ticketId: parent.id, limit: 50 });
    assert.ok(log.some((a) => a.body === "earlier note" && a.ticket_key === "GENERAL-0002"));
    assert.equal(log.filter((a) => a.body === "Moved: CAIRN-0003 -> GENERAL-0002").length, 1);
  });

  it("moves the subtasks along and logs the move in both projects", () => {
    const parent = findTicket("GENERAL-0002")!;
    const subs = service.listTickets({ parentId: parent.id, includeArchivedProjects: true });
    assert.deepEqual(subs.map((s) => s.key).sort(), ["GENERAL-0003", "GENERAL-0004"]);
    assert.ok(subs.every((s) => s.parent_key === "GENERAL-0002"));
    assert.equal(findTicket("CAIRN-0004")?.title, "sub a");

    const cairn = projectsRepo.findByKey("CAIRN")!;
    const egyeb = projectsRepo.general()!;
    const inProject = (id: number) =>
      activityRepo.list({ projectIds: [id], limit: 100 }).filter((a) => a.body?.startsWith("Moved:")).length;
    assert.equal(inProject(cairn.id), 3);
    assert.equal(inProject(egyeb.id), 3);
    // Numbers are never reused: CAIRN goes on with 6.
    assert.equal(service.createTicket({ project: "CAIRN", title: "after" }, "test").key, "CAIRN-0006");
  });

  it("detaches a subtask moved alone", async () => {
    const out = await mcpTool("move_ticket", { key: "GENERAL-0004", project: "CAIRN" });
    assert.match(out, /GENERAL-0004 -> CAIRN-0007/);
    const t = findTicket("CAIRN-0007")!;
    assert.equal(t.parent_id, null);
    assert.equal(findTicket("CAIRN-0005")?.id, t.id, "the first alias still works after a second move");
    const log = activityRepo.list({ ticketId: t.id, limit: 50 });
    assert.ok(log.some((a) => a.body?.startsWith("Detached from parent GENERAL-0002")));
  });

  it("rejects moving into the same project", async () => {
    const r = await rest("POST", "/api/tickets/CAIRN-0007/move", { project: "CAIRN" });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, "same_project");
  });
});

describe("project_status", () => {
  it("shows the general project's open tickets in normal projects", async () => {
    const s = service.projectStatus("CAIRN");
    assert.ok(s.general);
    assert.equal(s.general.key, "GENERAL");
    assert.equal(s.general.open_count, 3);
    assert.equal(s.general.open_top[0].key, "GENERAL-0002", "most urgent first");
    const text = await mcpTool("project_status", { project: "CAIRN" });
    assert.match(text, /## General project \(GENERAL\) open tickets/);
    assert.match(text, /GENERAL-0002/);
  });

  it("not in the general project's own status", async () => {
    assert.equal(service.projectStatus("*").general, null);
    const text = await mcpTool("project_status", { project: "*" });
    assert.doesNotMatch(text, /## General project/);
    assert.match(text, /general project/);
  });
});
