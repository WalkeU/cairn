// The statistics query on a throwaway DB. Run: npm test

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-stats-"));

/* eslint-disable @typescript-eslint/no-require-imports */
const { service } = require("../src/service") as typeof import("../src/service");
const { projectsRepo } = require("../src/repositories/projects") as typeof import("../src/repositories/projects");
const { statsRepo } = require("../src/repositories/stats") as typeof import("../src/repositories/stats");

projectsRepo.create({ key: "EMPTY", name: "Empty" });
projectsRepo.create({ key: "OLD", name: "Old" });
service.setHandoff("OLD", { text: "second" }, "a");

describe("statistics", () => {
  it("counts tickets and characters per project", () => {
    const t = service.createTicket({ project: "EMPTY", title: "x", description: "árvíz" }, "a");
    service.log({ ticket: t.key }, { body: "1234" }, "a");
    const s = statsRepo.all();
    const p = s.projects.find((x) => x.key === "EMPTY")!;
    assert.deepEqual(
      [p.tickets, p.open, p.done, p.log_entries, p.handoff_chars, p.log_chars, p.description_chars],
      [1, 1, 0, 1, 0, 4, 5]
    );
    assert.equal(s.projects.find((x) => x.key === "OLD")!.handoff_chars, "second".length);
    assert.equal(
      Object.values(s.tickets.by_status).reduce((a, b) => a + b, 0),
      s.projects.reduce((a, x) => a + x.tickets, 0)
    );
    assert.equal(s.facts.longest_description!.key, t.key);
  });
});
