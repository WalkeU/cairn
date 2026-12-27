#!/usr/bin/env node
// Fills an EMPTY Cairn instance with demo projects, tickets, handoff notes and
// activity, so you can try the UI (and so the README screenshots have content).
//
//   CAIRN_URL=http://localhost:3000 node scripts/seed-demo.mjs
//   CAIRN_TOKEN=cairn_...   (API token from Settings > API tokens, needed when auth is on)
//
// Everything goes through the public REST API and the MCP endpoint, the same
// doors agents use. It refuses to run when the instance already has projects
// other than the built-in general one.

const base = (process.env.CAIRN_URL || "http://localhost:3000").replace(/\/$/, "");
const auth = process.env.CAIRN_TOKEN ? { authorization: `Bearer ${process.env.CAIRN_TOKEN}` } : {};

async function rest(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...auth },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${json.message || json.error || ""}`);
  return json;
}

let rpcId = 0;
/** Calls an MCP tool as the given agent (author name in the activity log). */
async function mcp(client, name, args) {
  const res = await fetch(`${base}/mcp?client=${encodeURIComponent(client)}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...auth },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  });
  const raw = await res.text();
  const line = raw.trim().startsWith("{") ? raw : raw.split("\n").find((l) => l.startsWith("data:"))?.slice(5);
  const json = JSON.parse(line ?? "{}");
  const text = json.result?.content?.[0]?.text ?? "";
  if (!res.ok || json.error || json.result?.isError) throw new Error(`${name}: ${text || JSON.stringify(json.error)}`);
  return text;
}

const keyOf = (text) => /([A-Z][A-Z0-9]+-\d{4})/.exec(text)?.[1];

const { projects } = await rest("GET", "/api/projects");
if (projects.some((p) => !p.is_general)) {
  console.error("This instance already has projects. The demo seed only runs on an empty instance.");
  process.exit(1);
}

const PROJECTS = [
  { key: "SHOP", name: "Shop", color: "#c85a4a", remotes: ["github.com/acme/shop"], description: "Storefront and checkout (Next.js)." },
  { key: "API", name: "Public API", color: "#4d7ea8", remotes: ["github.com/acme/api"], description: "REST API and webhooks." },
  { key: "BLOG", name: "Blog", color: "#3a8a74", remotes: ["github.com/acme/blog"], description: "Engineering blog, static site." },
  { key: "INFRA", name: "Infra", color: "#7c6bb0", remotes: ["github.com/acme/infra"], description: "Servers, backups and deploys." },
];
for (const p of PROJECTS) await rest("POST", "/api/projects", p);

// [project, title, status, priority, type, agent, description]
const TICKETS = [
  ["SHOP", "Checkout: Apple Pay button", "working", 2, "feature", "claude-code", "Show the Apple Pay button on Safari when the device supports it."],
  ["SHOP", "Cart badge shows stale count", "test", 2, "bug", "claude-code", "After removing an item the header badge keeps the old number until reload."],
  ["SHOP", "Product page image zoom", "todo", 3, "feature", "ui"],
  ["SHOP", "Discount codes for newsletter", "todo", 3, "feature", "ui"],
  ["SHOP", "Order confirmation email redesign", "ready", 3, "feature", "codex"],
  ["SHOP", "Upgrade to Next.js 16", "backlog", 4, "chore", "ui"],
  ["SHOP", "Wishlist", "backlog", 4, "idea", "ui"],
  ["SHOP", "Search results pagination", "done", 3, "feature", "claude-code"],
  ["API", "Rate limit per API key", "working", 1, "feature", "codex", "Token bucket per key, 429 with Retry-After."],
  ["API", "Webhook retries with backoff", "blocked", 2, "feature", "claude-code", "Waiting for the queue service decision."],
  ["API", "500 on empty filter parameter", "todo", 1, "bug", "ui"],
  ["API", "OpenAPI spec for v2 endpoints", "todo", 3, "chore", "ui"],
  ["API", "Pagination cursors", "ready", 3, "feature", "codex"],
  ["API", "GraphQL gateway", "backlog", 4, "research", "ui"],
  ["BLOG", "Post: how we cut CI time in half", "working", 3, "chore", "ui"],
  ["BLOG", "RSS feed misses drafts filter", "test", 3, "bug", "claude-code"],
  ["BLOG", "Dark mode code blocks", "todo", 4, "feature", "ui"],
  ["INFRA", "Nightly database backups", "done", 2, "chore", "claude-code"],
  ["INFRA", "Move staging to the new host", "todo", 2, "chore", "ui"],
  ["INFRA", "Uptime alerts to chat", "todo", 3, "feature", "ui"],
  ["*", "Every app gets a /healthz endpoint", "todo", 3, "chore", "claude-code", "Same JSON shape everywhere, so the monitoring can probe all of them."],
  ["*", "Rotate deploy keys", "todo", 2, "chore", "ui"],
];

const keys = {};
for (const [project, title, status, priority, type, agent, description] of TICKETS) {
  const text = await mcp(agent === "ui" ? "you" : agent, "create_ticket", { project, title, status, priority, type, description });
  keys[title] = keyOf(text);
}

const log = (agent, title, text, kind = "note") => mcp(agent, "log_work", { ticket: keys[title], text, kind });
await log("claude-code", "Checkout: Apple Pay button", "Using the Payment Request API, the Stripe element handles the fallback.", "decision");
await log("claude-code", "Checkout: Apple Pay button", "Button renders on Safari 17; still needs the domain verification file.");
await log("claude-code", "Cart badge shows stale count", "Fixed: the badge now reads from the cart store instead of the SSR snapshot. Ready for a manual check.", "session");
await log("codex", "Rate limit per API key", "Redis token bucket, 60 req/min default, configurable per plan.", "decision");
await log("codex", "Pagination cursors", "Opaque base64 cursors, merged into dev.", "session");
await log("claude-code", "Webhook retries with backoff", "Blocked until we pick a queue (SQS vs. Redis streams).");

// Where the work was left off: session comments on the tickets.
await log("claude-code", "Checkout: Apple Pay button", "Done: the button renders on Safari 17.\n\nNext: the domain verification file, then test on a real iPhone.", "session");
await log("codex", "Rate limit per API key", "Done: the token bucket works for one key.\n\nNext: per-plan limits, then the Retry-After header.", "session");
await log("you", "Post: how we cut CI time in half", "The draft is half done, the charts are missing.", "session");

await mcp("claude-code", "set_handoff", {
  project: "SHOP",
  text: `Heading for the spring release, checkout first (${keys["Checkout: Apple Pay button"]}).\nWatch out: the Stripe test keys expire on the 15th.`,
});
await mcp("codex", "set_handoff", { project: "API", text: "Open question: the queue for webhook retries." });

console.log(`Demo data created: ${PROJECTS.length} projects, ${TICKETS.length} tickets. Open ${base}/board`);
