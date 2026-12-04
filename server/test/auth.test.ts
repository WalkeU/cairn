// End-to-end auth tests against a real server on a random port with a throwaway
// database. Run: npm test (node:test + tsx, no extra dependencies).

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-test-"));
process.env.DATA_DIR = dataDir;
process.env.CAIRN_AUTH = "on";
process.env.CAIRN_SETUP_CODE = "TEST-CODE-1234";

let base = "";
let server: Server;
let authConfig: typeof import("../src/auth/config").authConfig;
let limiters: typeof import("../src/routes/auth").limiters;

const USER = "alice";
const PASS = "correct horse battery staple";

/** Minimal browser stand-in: keeps the session cookie and the CSRF token. */
class Browser {
  cookie: string | null = null;
  csrf: string | null = null;
  lastSetCookie: string[] = [];

  async req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (this.csrf && method !== "GET" && !("x-csrf-token" in headers)) h["x-csrf-token"] = this.csrf;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    this.lastSetCookie = res.headers.getSetCookie();
    for (const c of this.lastSetCookie) {
      const [pair] = c.split(";");
      const [name, value] = pair.split("=");
      if (!name.includes("cairn_session")) continue;
      this.cookie = value ? `${name}=${value}` : null;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    if (json?.csrf_token) this.csrf = json.csrf_token;
    return { status: res.status, json, headers: res.headers };
  }

  async login(username = USER, password = PASS) {
    return this.req("POST", "/api/auth/login", { username, password });
  }
}

const mcpInit = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};

async function mcp(headers: Record<string, string>) {
  const res = await fetch(base + "/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(mcpInit),
  });
  await res.text();
  return res.status;
}

before(async () => {
  ({ authConfig } = await import("../src/auth/config"));
  ({ limiters } = await import("../src/routes/auth"));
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

beforeEach(() => {
  authConfig.enabled = true;
  limiters.loginIp.clear();
  limiters.setupIp.clear();
  limiters.passwordIp.clear();
  limiters.account.clear();
});

describe("first-run setup", () => {
  it("reports setup_required and blocks the API before an owner exists", async () => {
    const b = new Browser();
    const s = await b.req("GET", "/api/auth/state");
    assert.equal(s.json.auth_enabled, true);
    assert.equal(s.json.setup_required, true);
    assert.equal((await b.req("GET", "/api/projects")).status, 401);
  });

  it("rejects a wrong setup code and a weak password", async () => {
    const b = new Browser();
    const wrong = await b.req("POST", "/api/auth/setup", { setup_code: "NOPE-NOPE", username: USER, password: PASS });
    assert.equal(wrong.status, 403);
    const weak = await b.req("POST", "/api/auth/setup", { setup_code: "test-code-1234", username: USER, password: "short" });
    assert.equal(weak.status, 400);
    assert.equal(weak.json.error, "password_too_short");
  });

  it("creates the owner, logs in with a hardened cookie, and cannot run twice", async () => {
    const b = new Browser();
    const r = await b.req("POST", "/api/auth/setup", { setup_code: "test code 1234", username: USER, password: PASS });
    assert.equal(r.status, 201);
    assert.equal(r.json.user.username, USER);
    const cookie = b.lastSetCookie.find((c) => c.startsWith("cairn_session="))!;
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\//);
    assert.doesNotMatch(cookie, /Secure/, "plain http on localhost: no Secure flag, so local testing works");
    assert.equal((await b.req("GET", "/api/projects")).status, 200);

    const again = await new Browser().req("POST", "/api/auth/setup", { setup_code: "TEST-CODE-1234", username: "x2", password: PASS });
    assert.equal(again.status, 409);
  });
});

describe("login and sessions", () => {
  it("rejects bad credentials with the same answer for unknown users", async () => {
    const a = await new Browser().login(USER, "wrong password here");
    const b = await new Browser().login("nobody", "wrong password here");
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.json.error, b.json.error);
  });

  it("username is case-insensitive", async () => {
    assert.equal((await new Browser().login("ALICE")).status, 200);
  });

  it("locks the account after repeated failures, with Retry-After", async () => {
    const b = new Browser();
    for (let i = 0; i < 5; i++) assert.equal((await b.login("ghost", "wrong-wrong-wrong")).status, 401);
    const locked = await b.login("ghost", "wrong-wrong-wrong");
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get("retry-after")) > 0);
  });

  it("rate-limits logins per IP", async () => {
    const b = new Browser();
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await b.login(`u${i}`, "whatever-whatever")).status;
    assert.equal(last, 429);
  });

  it("rotates the session token on login", async () => {
    const b = new Browser();
    await b.login();
    const first = b.cookie;
    await b.login();
    assert.notEqual(b.cookie, first);
    const stale = new Browser();
    stale.cookie = first;
    assert.equal((await stale.req("GET", "/api/projects")).status, 401, "old token must be dead after rotation");
  });

  it("logout kills the session server-side", async () => {
    const b = new Browser();
    await b.login();
    const token = b.cookie;
    await b.req("POST", "/api/auth/logout");
    const replay = new Browser();
    replay.cookie = token;
    assert.equal((await replay.req("GET", "/api/projects")).status, 401);
  });

  it("can list and revoke other sessions", async () => {
    const laptop = new Browser();
    const phone = new Browser();
    await laptop.login();
    await phone.login();
    const list = await laptop.req("GET", "/api/auth/sessions");
    assert.ok(list.json.sessions.some((s: any) => s.current));
    const r = await laptop.req("POST", "/api/auth/sessions/revoke-others");
    assert.ok(r.json.revoked >= 1);
    assert.equal((await phone.req("GET", "/api/projects")).status, 401);
    assert.equal((await laptop.req("GET", "/api/projects")).status, 200);
  });

  it("sets Secure and the __Host- prefix behind an HTTPS proxy", async () => {
    const b = new Browser();
    await b.req("POST", "/api/auth/login", { username: USER, password: PASS }, { "x-forwarded-proto": "https" });
    const cookie = b.lastSetCookie.find((c) => c.includes("cairn_session="))!;
    assert.match(cookie, /^__Host-cairn_session=/);
    assert.match(cookie, /Secure/);
  });
});

describe("CSRF", () => {
  it("cookie writes need the session's CSRF token", async () => {
    const b = new Browser();
    await b.login();
    const body = { key: "CSRF", name: "Csrf" };
    assert.equal((await b.req("POST", "/api/projects", body, { "x-csrf-token": "forged" })).status, 403);
    const ok = await b.req("POST", "/api/projects", body);
    assert.ok(ok.status === 200 || ok.status === 201, `status ${ok.status}`);
  });

  it("blocks cross-site requests even with a valid token", async () => {
    const b = new Browser();
    await b.login();
    const r = await b.req("POST", "/api/projects", { key: "XS", name: "x" }, { "sec-fetch-site": "cross-site" });
    assert.equal(r.status, 403);
    const login = await new Browser().req("POST", "/api/auth/login", { username: USER, password: PASS }, { "sec-fetch-site": "cross-site" });
    assert.equal(login.status, 403);
  });
});

describe("API tokens (MCP)", () => {
  it("MCP needs a token; a browser cookie is not enough", async () => {
    const b = new Browser();
    await b.login();
    assert.equal(await mcp({}), 401);
    assert.equal(await mcp({ cookie: b.cookie! }), 401);

    const created = await b.req("POST", "/api/auth/tokens", { name: "claude-laptop" });
    assert.equal(created.status, 201);
    const token: string = created.json.token;
    assert.match(token, /^cairn_/);
    assert.equal(await mcp({ authorization: `Bearer ${token}` }), 200);

    // REST with a token works without CSRF, but cannot manage the account.
    const rest = await fetch(base + "/api/projects", { headers: { authorization: `Bearer ${token}` } });
    assert.equal(rest.status, 200);
    const mint = await fetch(base + "/api/auth/tokens", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "escalate" }),
    });
    assert.equal(mint.status, 403);

    // The raw token is never listed again.
    const list = await b.req("GET", "/api/auth/tokens");
    assert.ok(!JSON.stringify(list.json).includes(token));

    await b.req("DELETE", `/api/auth/tokens/${created.json.api_token.id}`);
    assert.equal(await mcp({ authorization: `Bearer ${token}` }), 401);
  });

  it("an invalid Bearer never falls back to the cookie", async () => {
    const b = new Browser();
    await b.login();
    const r = await b.req("GET", "/api/projects", undefined, { authorization: "Bearer cairn_bogus" });
    assert.equal(r.status, 401);
  });
});

describe("password change", () => {
  it("needs the current password and logs out every other device", async () => {
    const here = new Browser();
    const other = new Browser();
    await here.login();
    await other.login();
    const bad = await here.req("POST", "/api/auth/password", { current_password: "nope-nope-nope", new_password: "a brand new passphrase" });
    assert.equal(bad.status, 401);
    const ok = await here.req("POST", "/api/auth/password", { current_password: PASS, new_password: "a brand new passphrase" });
    assert.equal(ok.status, 200);
    assert.equal((await other.req("GET", "/api/projects")).status, 401);
    assert.equal((await here.req("GET", "/api/projects")).status, 200);
    assert.equal((await new Browser().login(USER, PASS)).status, 401);
    assert.equal((await new Browser().login(USER, "a brand new passphrase")).status, 200);
    await here.req("POST", "/api/auth/password", { current_password: "a brand new passphrase", new_password: PASS });
  });
});

describe("CAIRN_AUTH=off", () => {
  it("opens the API and MCP without any credentials", async () => {
    authConfig.enabled = false;
    const s = await new Browser().req("GET", "/api/auth/state");
    assert.equal(s.json.auth_enabled, false);
    assert.equal((await new Browser().req("GET", "/api/projects")).status, 200);
    assert.equal((await new Browser().req("POST", "/api/projects", { key: "OPEN", name: "Open" })).status < 300, true);
    assert.equal(await mcp({}), 200);
    assert.equal((await new Browser().login()).status, 404);
  });
});
