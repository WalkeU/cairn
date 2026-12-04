// Public health endpoint: /healthz (and the /api/health alias) answer without auth
// with the version from server/package.json. Run: npm test

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-health-"));
process.env.DATA_DIR = dataDir;
process.env.CAIRN_AUTH = "on";
process.env.CAIRN_SETUP_CODE = "TEST-CODE-1234";

const pkgVersion = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")).version;

let base = "";
let server: Server;

before(async () => {
  const { authConfig } = await import("../src/auth/config");
  authConfig.enabled = true;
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

describe("health endpoint", () => {
  it("answers /healthz without auth with name and the package.json version only", async () => {
    // Sanity: the rest of the API is locked with auth on.
    assert.equal((await fetch(base + "/api/projects")).status, 401);

    const res = await fetch(base + "/healthz");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    assert.deepEqual(await res.json(), { ok: true, name: "cairn", version: pkgVersion });
  });

  it("keeps /api/health as an alias with the same body", async () => {
    const res = await fetch(base + "/api/health");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, name: "cairn", version: pkgVersion });
  });

  it("reads the version the MCP server also uses from package.json", async () => {
    const { APP_VERSION } = await import("../src/version");
    assert.equal(APP_VERSION, pkgVersion);
  });
});
