// The project note (conflict protection, history) and where tickets were left off: starts from a database with the old single note. Run: npm test

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-handoff-"));

/* eslint-disable @typescript-eslint/no-require-imports */
// An install from before the versions: the table is missing, the note is in projects.handoff.
{
  const { db } = require("../src/db") as typeof import("../src/db");
  db.exec(`
    DROP TABLE handoff_versions;
    INSERT INTO projects (id, key, name, handoff, handoff_author, handoff_updated_at) VALUES
      (10, 'OLD', 'Old', 'second', 'claude', '2026-01-02 00:00:00'), (11, 'EMPTY', 'Empty', NULL, NULL, NULL);
    INSERT INTO activity (project_id, kind, body, author, created_at) VALUES
      (10, 'handoff', 'first', 'claude', '2026-01-01 00:00:00'), (10, 'handoff', 'second', 'claude', '2026-01-02 00:00:00'),
      (11, 'handoff', 'cleared later', 'claude', '2026-01-01 00:00:00');
  `);
  db.close();
  for (const id of Object.keys(require.cache)) if (/[\\/]server[\\/]src[\\/]/.test(id)) delete require.cache[id];
}
const { ServiceError, service } = require("../src/service") as typeof import("../src/service");
const { projectsRepo } = require("../src/repositories/projects") as typeof import("../src/repositories/projects");
const { handoffsRepo } = require("../src/repositories/handoffs") as typeof import("../src/repositories/handoffs");
const { activityRepo } = require("../src/repositories/activity") as typeof import("../src/repositories/activity");

const idOf = (key: string) => projectsRepo.findByKey(key)!.id;

describe("migration", () => {
  it("imports the old note with its earlier versions", () => {
    assert.deepEqual(handoffsRepo.history(idOf("OLD")).map((v) => v.body), ["second", "first"]);
    assert.equal(service.projectStatus("OLD").handoff!.body, "second");
  });

  it("keeps a cleared note cleared", () => {
    assert.equal(service.projectStatus("EMPTY").handoff, null);
    assert.equal(handoffsRepo.history(idOf("EMPTY")).length, 2);
  });
});

describe("project note", () => {
  projectsRepo.create({ key: "HO", name: "Handoff" });

  it("refuses a second session that did not read the note, and returns the text", () => {
    const { note } = service.setHandoff("HO", { text: "from A" }, "a");
    for (const base of [undefined, note!.version - 1]) {
      assert.throws(
        () => service.setHandoff("HO", { text: "from B", base }, "b"),
        (e) => e instanceof ServiceError && e.code === "handoff_conflict" && e.status === 409 && e.message.includes("from A")
      );
    }
    // Clearing is a write too.
    assert.throws(() => service.setHandoff("HO", { text: "" }, "b"), ServiceError);
    assert.equal(projectsRepo.findByKey("HO")!.handoff, "from A");
    const merged = service.setHandoff("HO", { text: "from A and B", base: note!.version }, "b");
    assert.equal(merged.note!.body, "from A and B");
  });

  it("restores an earlier version, under the same conflict rule", () => {
    const [now, before] = handoffsRepo.history(idOf("HO"));
    assert.throws(() => service.restoreHandoff("HO", before.version, undefined, "ui"), ServiceError);
    service.restoreHandoff("HO", before.version, now.version, "ui");
    assert.equal(projectsRepo.findByKey("HO")!.handoff, "from A");
    assert.throws(() => service.restoreHandoff("OLD", before.version, undefined, "ui"), ServiceError);
  });
});

describe("where tickets were left off", () => {
  projectsRepo.create({ key: "LO", name: "Left off" });
  projectsRepo.create({ key: "LOTWO", name: "Other" });
  const leftOff = (key: string) => service.projectStatus(key).left_off.map((a) => [a.ticket_key, a.body]);
  const comment = (ticket: string, body: string, author = "a") => service.log({ ticket }, { body, kind: "session" }, author);

  it("keeps parallel sessions apart and shows only the latest session comment", () => {
    const one = service.createTicket({ project: "LO", title: "one", status: "working" }, "a");
    const two = service.createTicket({ project: "LO", title: "two", status: "working" }, "b");
    comment(one.key, "one: first");
    comment(two.key, "two", "b");
    comment(one.key, "one: second");
    service.log({ ticket: one.key }, { body: "just a note" }, "a");
    assert.deepEqual(leftOff("LO"), [[one.key, "one: second"], [two.key, "two"]]);
    // Finished tickets leave the list, their comments stay on them.
    service.updateTicket(one.key, { status: "ready" }, "a");
    service.updateTicket(two.key, { status: "done" }, "b");
    assert.deepEqual(leftOff("LO"), []);
    assert.equal(activityRepo.leftOff(one.id)!.body, "one: second");
  });

  it("goes with a moved ticket", () => {
    const t = service.createTicket({ project: "LO", title: "mover" }, "a");
    comment(t.key, "moving");
    const moved = service.moveTicket(t.key, "LOTWO", "a");
    assert.deepEqual(leftOff("LO"), []);
    assert.deepEqual(leftOff("LOTWO"), [[moved.key, "moving"]]);
  });

  it("warns only while a session may still be on the ticket", () => {
    const { key } = service.createTicket({ project: "LO", title: "busy" }, "a");
    const inUse = (author: string) => service.startTicket(key, author).in_use !== null;
    assert.equal(inUse("a"), false);
    assert.equal(inUse("b"), true);
    comment(key, "stopped here");
    assert.equal(inUse("b"), false);
    assert.equal(inUse("a"), true);
    // Dragged to Working by the user: no session has it yet.
    service.updateTicket(key, { status: "todo" }, "ui");
    service.updateTicket(key, { status: "working" }, "ui");
    assert.equal(inUse("a"), false);
    assert.equal(inUse("b"), true);
  });
});
