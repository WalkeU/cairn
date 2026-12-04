#!/usr/bin/env node
// Imports a TODO.md checklist into Cairn through the REST API.
//
//   node scripts/import-todo.mjs <PROJECT_KEY> <path/to/TODO.md> [--dry-run]
//   CAIRN_URL=http://localhost:3000 (default)
//   CAIRN_TOKEN=cairn_... (API token from Settings > API tokens, needed when auth is on)
//
// - "- [ ] ..." -> open ticket in backlog, "- [x] ..." -> done
// - "P1".."P4" anywhere in the line (or the nearest heading) sets the priority (P1 is the most
//   urgent, default P3); the old "P0" is still read as P1
// - a leading "2026-10-18 - " date prefix is dropped from the title
// - the nearest "## heading" is kept in the description, for context
// Non-checkbox lines are ignored. Nothing is deleted; run it once per file.

import fs from "node:fs";

const [, , projectKey, file, ...rest] = process.argv;
const dryRun = rest.includes("--dry-run");
const base = (process.env.CAIRN_URL || "http://localhost:3000").replace(/\/$/, "");

if (!projectKey || !file) {
  console.error("Usage: node scripts/import-todo.mjs <PROJECT_KEY> <TODO.md> [--dry-run]");
  process.exit(1);
}

const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
let heading = "";
const items = [];
for (const line of lines) {
  const h = /^#{1,6}\s+(.*)$/.exec(line);
  if (h) {
    heading = h[1].trim();
    continue;
  }
  const m = /^\s*[-*]\s+\[( |x|X)\]\s+(.+)$/.exec(line);
  if (!m) continue;
  const done = m[1].toLowerCase() === "x";
  let title = m[2].trim().replace(/^\d{4}-\d{2}-\d{2}\s*[-:]\s*/, "");
  const prio = /\bP([0-4])\b/.exec(title) ?? /\bP([0-4])\b/.exec(heading);
  title = title.replace(/\*\*/g, "").replace(/\s*\(?\bP[0-4]\b\)?:?\s*/, " ").trim();
  // Long items: the first sentence becomes the title, the full text the description.
  const full = title;
  if (title.length > 120) {
    const cut = title.search(/[.;](\s|$)/);
    title = cut > 20 && cut < 140 ? title.slice(0, cut) : title.slice(0, 117).replace(/\s+\S*$/, "") + "…";
  }
  items.push({
    title,
    status: done ? "done" : "backlog",
    priority: prio ? Math.max(1, Number(prio[1])) : 3,
    description:
      [full !== title ? full : "", heading && `TODO.md section: ${heading}`].filter(Boolean).join("\n\n") || null,
  });
}

console.log(`${items.length} items (${items.filter((i) => i.status === "backlog").length} open) -> ${projectKey}`);
if (dryRun) {
  for (const i of items) console.log(`  [${i.status === "done" ? "x" : " "}] P${i.priority} ${i.title}`);
  process.exit(0);
}

for (const i of items) {
  const res = await fetch(`${base}/api/tickets`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(process.env.CAIRN_TOKEN ? { authorization: `Bearer ${process.env.CAIRN_TOKEN}` } : {}),
    },
    body: JSON.stringify({ project: projectKey, ...i }),
  });
  const body = await res.json();
  if (!res.ok) {
    console.error(`ERROR: ${i.title}: ${body.message || body.error}`);
    process.exit(1);
  }
  console.log(`  ${body.ticket.key} ${i.title}`);
}
