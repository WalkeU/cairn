// Handoff blocks (conflict protection, threads, history): starts from a database with the old single note. Run: npm test

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-handoff-"));

/* eslint-disable @typescript-eslint/no-require-imports */
// An install from before the blocks: the table is missing, the note is in projects.handoff.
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

const idOf = (key: string) => projectsRepo.findByKey(key)!.id;
const threads = (key: string) => handoffsRepo.blocks(idOf(key)).map((b) => b.thread);

describe("migration", () => {
  it("imports the old note and its earlier versions as the shared block", () => {
    assert.deepEqual(handoffsRepo.history(idOf("OLD")).map((v) => v.body), ["second", "first"]);
    assert.deepEqual(handoffsRepo.blocks(idOf("OLD")).map((b) => [b.thread, b.body]), [["", "second"]]);
  });

  it("keeps a cleared note cleared", () => {
    assert.deepEqual(handoffsRepo.blocks(idOf("EMPTY")), []);
    assert.equal(handoffsRepo.history(idOf("EMPTY")).length, 2);
  });
});

describe("handoff blocks", () => {
  projectsRepo.create({ key: "HO", name: "Handoff" });
  projectsRepo.create({ key: "HOTWO", name: "Other" });

  it("refuses a second session that did not read the note, and returns the text", () => {
    const { block } = service.setHandoff("HO", { text: "from A" }, "a");
    for (const base of [undefined, block!.version - 1]) {
      assert.throws(
        () => service.setHandoff("HO", { text: "from B", base }, "b"),
        (e) => e instanceof ServiceError && e.code === "handoff_conflict" && e.status === 409 && e.message.includes("from A")
      );
    }
    // Clearing is a write too.
    assert.throws(() => service.setHandoff("HO", { text: "" }, "b"), ServiceError);
    assert.equal(projectsRepo.findByKey("HO")!.handoff, "from A");
    const merged = service.setHandoff("HO", { text: "from A and B", base: block!.version }, "b");
    assert.equal(merged.block!.body, "from A and B");
  });

  it("keeps threads apart and drops the block of a closed ticket", () => {
    const one = service.createTicket({ project: "HO", title: "one" }, "a");
    const two = service.createTicket({ project: "HO", title: "two" }, "a");
    service.setHandoff("HO", { text: "work on one", thread: "ho-1" }, "a");
    service.setHandoff("HO", { text: "work on two", thread: two.key }, "b");
    service.setHandoff("HO", { text: "on a branch", thread: "fix/x" }, "c");
    assert.deepEqual(threads("HO"), ["", "fix/x", two.key, one.key]);
    service.updateTicket(one.key, { status: "ready" }, "a");
    assert.ok(threads("HO").includes(one.key));
    service.updateTicket(one.key, { status: "done" }, "a");
    service.reorder("dropped", [two.id], "ui");
    assert.deepEqual(threads("HO"), ["", "fix/x"]);
    assert.ok(!projectsRepo.findByKey("HO")!.handoff!.includes("work on"));
  });

  it("restores an earlier version, under the same conflict rule", () => {
    const history = handoffsRepo.history(idOf("HO"), "HO-0001");
    assert.deepEqual(history.map((v) => v.body), [null, "work on one"]);
    service.restoreHandoff("HO", history[1].version, undefined, "ui");
    assert.ok(threads("HO").includes("HO-0001"));
    const shared = handoffsRepo.history(idOf("HO"), "");
    assert.throws(() => service.restoreHandoff("HO", shared[1].version, undefined, "ui"), ServiceError);
    service.restoreHandoff("HO", shared[1].version, shared[0].version, "ui");
    assert.equal(handoffsRepo.current(idOf("HO"), "")!.body, "from A");
    assert.throws(() => service.restoreHandoff("HOTWO", shared[1].version, undefined, "ui"), ServiceError);
  });

  it("moves the block with its ticket", () => {
    const t = service.createTicket({ project: "HO", title: "mover" }, "a");
    service.setHandoff("HO", { text: "moving", thread: t.key }, "a");
    const moved = service.moveTicket(t.key, "HOTWO", "a");
    assert.ok(!threads("HO").includes(t.key));
    assert.deepEqual(threads("HOTWO"), [moved.key]);
  });
});
