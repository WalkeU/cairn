// Reminders and deadlines: date rules, alerts, answers, MCP output. Run: npm test

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-reminders-"));
process.env.CAIRN_AUTH = "off";

/* eslint-disable @typescript-eslint/no-require-imports */
// An install from before the dates: the columns are missing, a ticket is there.
{
  const { db } = require("../src/db") as typeof import("../src/db");
  for (const c of ["due_on", "due_release", "remind_on", "remind_repeat", "remind_anchor", "snoozed_until", "dates_by"]) {
    db.exec(`ALTER TABLE tickets DROP COLUMN ${c}`);
  }
  db.exec(`
    INSERT INTO projects (id, key, name, next_number) VALUES (10, 'REM', 'Reminders', 2), (11, 'OTHER', 'Other', 1);
    INSERT INTO tickets (project_id, number, title) VALUES (10, 1, 'old ticket');
  `);
  db.close();
  for (const id of Object.keys(require.cache)) if (/[\\/]server[\\/]src[\\/]/.test(id)) delete require.cache[id];
}
const { addDays, clockAt, evaluate, isDay, nextOccurrence } = require("../src/schedule") as typeof import("../src/schedule");
const { ServiceError, service, requireTicket } = require("../src/service") as typeof import("../src/service");
const { settingsRepo } = require("../src/repositories/settings") as typeof import("../src/repositories/settings");
const { activityRepo } = require("../src/repositories/activity") as typeof import("../src/repositories/activity");
const { createApp } = require("../src/app") as typeof import("../src/app");

// From hour 0, so the results do not depend on when the tests run.
settingsRepo.update({ reminder_hour: 0, time_zone: "UTC" });
const today = () => settingsRepo.clock().today;
const day = (n: number) => addDays(today(), n);
const make = (input: Partial<Parameters<typeof service.createTicket>[0]> = {}) =>
  service.createTicket({ project: "REM", title: "t", ...input }, "ui");
const code = (c: string) => (e: unknown) => e instanceof ServiceError && e.code === c;

describe("date rules", () => {
  it("accepts only real days", () => {
    for (const ok of ["2027-01-03", "2028-02-29"]) assert.ok(isDay(ok), ok);
    for (const bad of ["2027-02-29", "2027-13-01", "2027-1-3", "0002-01-03", "tomorrow", ""]) assert.ok(!isDay(bad), bad);
  });

  it("counts the day in the time zone, and speaks up from the set hour", () => {
    const at = new Date("2027-01-02T23:30:00Z");
    assert.deepEqual(clockAt(at, "Europe/Budapest", 0), { today: "2027-01-03", alertDay: "2027-01-03" });
    assert.deepEqual(clockAt(at, "Europe/Budapest", 8), { today: "2027-01-03", alertDay: "2027-01-02" });
    assert.deepEqual(clockAt(new Date("2027-01-03T07:00:00Z"), "Europe/Budapest", 8).alertDay, "2027-01-03");
    assert.equal(clockAt(at, "UTC", 8).today, "2027-01-02");
  });

  it("finds the next day of a series", () => {
    assert.equal(nextOccurrence("2027-01-04", "weekly", "2027-01-04"), "2027-01-11");
    assert.equal(nextOccurrence("2027-01-04", "weekly", "2027-01-20"), "2027-01-25");
    assert.equal(nextOccurrence("2027-03-27", "daily", "2027-03-28"), "2027-03-29");
    assert.equal(nextOccurrence("2027-01-31", "monthly", "2027-01-31"), "2027-02-28");
    assert.equal(nextOccurrence("2027-01-31", "monthly", "2027-02-28"), "2027-03-31");
    assert.equal(nextOccurrence("2027-11-15", "monthly", "2027-12-20"), "2028-01-15");
  });

  it("alerts for a reminder on its day, for a deadline from the day before", () => {
    const clock = { today: "2027-01-10", alertDay: "2027-01-10" };
    const run = (t: object, closed = false, c = clock) =>
      evaluate({ due_on: null, remind_on: null, snoozed_until: null, ...t }, closed, c);
    assert.deepEqual(run({ remind_on: "2027-01-11" }).alerts, []);
    assert.deepEqual(run({ remind_on: "2027-01-10" }).alerts, ["reminder"]);
    assert.deepEqual(run({ remind_on: "2027-01-10" }, false, { ...clock, alertDay: "2027-01-09" }).alerts, []);
    assert.deepEqual(run({ due_on: "2027-01-12" }), { due_state: null, alerts: [] });
    assert.deepEqual(run({ due_on: "2027-01-11" }), { due_state: "soon", alerts: ["due"] });
    assert.deepEqual(run({ due_on: "2027-01-10" }), { due_state: "today", alerts: ["due"] });
    assert.deepEqual(run({ due_on: "2027-01-09" }), { due_state: "overdue", alerts: ["due"] });
    assert.deepEqual(run({ due_on: "2027-01-09", snoozed_until: "2027-01-11" }), { due_state: "overdue", alerts: [] });
    assert.deepEqual(run({ due_on: "2027-01-09", snoozed_until: "2027-01-10" }).alerts, ["due"]);
    assert.deepEqual(run({ due_on: "2027-01-09", remind_on: "2027-01-09" }, true), { due_state: null, alerts: [] });
  });
});

describe("dates on a ticket", () => {
  it("old tickets have none after the upgrade", () => {
    const t = requireTicket("REM-1");
    assert.equal(t.remind_on, null);
    assert.equal(t.due_release, false);
    assert.deepEqual(t.alerts, []);
  });

  it("stores, logs and clears them, and other edits leave them alone", () => {
    const t = make({ remind_on: day(3), remind_repeat: "weekly", due_release: true });
    assert.equal(t.dates_by, "ui");
    assert.match(activityRepo.list({ ticketId: t.id })[0].body!, /^Dates: reminder .* \(weekly\), due before the next release$/);
    const renamed = service.updateTicket(t.key, { title: "new" }, "agent");
    assert.deepEqual([renamed.remind_on, renamed.due_release, renamed.dates_by], [day(3), true, "ui"]);
    const cleared = service.updateTicket(t.key, { remind_on: null }, "agent");
    assert.deepEqual([cleared.remind_on, cleared.remind_repeat, cleared.due_release], [null, null, true]);
    const log = activityRepo.list({ ticketId: t.id }).length;
    service.updateTicket(t.key, { due_release: true }, "agent");
    assert.equal(activityRepo.list({ ticketId: t.id }).length, log);
  });

  it("refuses a repeat without a day, and new dates on a closed ticket", () => {
    const n = make().number;
    assert.throws(() => make({ remind_repeat: "daily" }), code("repeat_without_day"));
    assert.equal(make().number, n + 1); // the refused ticket was rolled back
    const t = make({ due_on: day(0) });
    const done = service.updateTicket(t.key, { status: "done" }, "ui");
    assert.deepEqual([done.due_on, done.alerts], [day(0), []]);
    assert.throws(() => service.updateTicket(t.key, { remind_on: day(7) }, "ui"), code("ticket_closed"));
    assert.equal(service.updateTicket(t.key, { due_on: null }, "ui").due_on, null);
  });

  it("done clears a one-time reminder and moves a repeating one on", () => {
    const once = make({ remind_on: day(0) });
    assert.deepEqual(once.alerts, ["reminder"]);
    const a = service.answerReminder(once.key, { action: "done" }, "ui");
    assert.deepEqual([a.remind_on, a.alerts, a.status], [null, [], "todo"]);
    assert.throws(() => service.answerReminder(once.key, { action: "done" }, "ui"), code("no_reminder"));

    const weekly = make({ remind_on: day(-8), remind_repeat: "weekly" });
    assert.equal(service.answerReminder(weekly.key, { action: "done" }, "ui").remind_on, day(6));
    // Done early: the next one is skipped, not repeated.
    assert.equal(service.answerReminder(weekly.key, { action: "done" }, "ui").remind_on, day(13));
  });

  it("snooze keeps the dates and a new date ends it", () => {
    const t = make({ remind_on: day(0), remind_repeat: "weekly" });
    const s = service.answerReminder(t.key, { action: "snooze" }, "ui");
    assert.deepEqual([s.snoozed_until, s.remind_on, s.alerts], [day(1), day(0), []]);
    assert.throws(() => service.answerReminder(t.key, { action: "snooze", until: day(0) }, "ui"), code("snooze_past"));
    assert.throws(() => service.answerReminder(make().key, { action: "snooze" }, "ui"), code("no_reminder"));
    assert.deepEqual(service.updateTicket(t.key, { remind_on: day(-1) }, "ui").alerts, ["reminder"]);
  });
});

describe("over REST and MCP", () => {
  let server: http.Server;
  let base = "";
  before(async () => {
    server = createApp().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => server.close());

  async function mcp(name: string, args: object) {
    const res = await fetch(`${base}/mcp?client=bot`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const raw = await res.text();
    const line = raw.startsWith("{") ? raw : raw.split("\n").find((l) => l.startsWith("data:"))!.slice(5);
    const json = JSON.parse(line);
    return (json.result?.content?.[0]?.text ?? JSON.stringify(json.error)) as string;
  }

  it("project_status brings up what is due, from other projects too", async () => {
    const key = /REM-\d+/.exec(await mcp("create_ticket", { project: "REM", title: "Look back", remind_on: day(0) }))![0];
    const own = await mcp("project_status", { project: "REM" });
    assert.match(own, new RegExp(`Today: ${today()}`));
    assert.match(own, new RegExp(`## DUE NOW[^#]*${key}`));
    assert.match(await mcp("project_status", { project: "OTHER" }), new RegExp(`## DUE NOW[^#]*${key}.*other project: Reminders`));
    assert.match(await mcp("get_ticket", { key }), /set by bot, at the user's request · DUE NOW/);

    assert.match(await mcp("answer_reminder", { key, action: "done" }), /reminder done\. The ticket is still todo/);
    assert.doesNotMatch(await mcp("project_status", { project: "REM" }), new RegExp(`## DUE NOW[^#]*${key}`));
  });

  it("an empty string clears a date, a wrong one is refused", async () => {
    const t = make({ due_on: day(5), remind_on: day(5) });
    assert.match(await mcp("update_ticket", { key: t.key, due_on: "2027-02-30" }), /real day/);
    assert.match(await mcp("update_ticket", { key: t.key, remind_on: "" }), new RegExp(`due ${day(5)}$`));
    assert.match(await mcp("search_tickets", { dated: true }), new RegExp(t.key));
    await mcp("update_ticket", { key: t.key, due_on: "" });
    assert.doesNotMatch(await mcp("search_tickets", { dated: true }), new RegExp(t.key));
  });

  it("before the next release: listed, and release_tickets warns about the open ones", async () => {
    const t = service.createTicket({ project: "OTHER", title: "Docs", due_release: true }, "ui");
    assert.match(await mcp("project_status", { project: "OTHER" }), new RegExp(`## Before the next release\n- ${t.key}`));
    assert.match(await mcp("release_tickets", { project: "OTHER", version: "v1" }), new RegExp(`WARNING[^]*${t.key}`));
    service.updateTicket(t.key, { status: "ready" }, "ui");
    assert.doesNotMatch(await mcp("release_tickets", { project: "OTHER", version: "v2" }), /WARNING/);
  });

  it("REST: answer, settings and validation", async () => {
    const t = make({ remind_on: day(0) });
    const send = async (method: string, url: string, body: object) => {
      const r = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json()) as any };
    };
    const s = await send("POST", `/api/tickets/${t.key}/reminder`, { action: "snooze", until: day(7) });
    assert.equal(s.body.ticket.snoozed_until, day(7));
    assert.equal((await send("PATCH", `/api/tickets/${t.key}`, { remind_on: "soon" })).status, 400);
    assert.equal((await send("PUT", "/api/settings", { time_zone: "Mars/Base" })).status, 400);
    assert.equal((await send("PUT", "/api/settings", { reminder_hour: 24 })).status, 400);
    const ok = await send("PUT", "/api/settings", { time_zone: "Europe/Budapest", reminder_hour: 9 });
    assert.deepEqual([ok.body.settings.time_zone, ok.body.settings.reminder_hour], ["Europe/Budapest", 9]);
  });
});
