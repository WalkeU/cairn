// Git remote identity: normalization and project resolution on a throwaway DB.
// Run: npm test

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cairn-remotes-"));

import { cleanRemotes, normalizeRemote, remoteTail } from "../src/remotes";

describe("normalizeRemote", () => {
  const same = "github.com/walkeu/cairn";
  for (const input of [
    "https://github.com/WalkeU/cairn.git",
    "https://github.com/WalkeU/cairn",
    "https://github.com/WalkeU/cairn/",
    "http://github.com/WalkeU/cairn.git",
    "https://x-access-token:ghp_secret@github.com/WalkeU/cairn.git",
    "git@github.com:WalkeU/cairn.git",
    "git@github.com:WalkeU/cairn",
    "ssh://git@github.com/WalkeU/cairn.git",
    "ssh://git@github.com:22/WalkeU/cairn",
    "github.com/WalkeU/cairn",
    "WalkeU/cairn",
    "  https://github.com/WalkeU/cairn.git\n",
  ]) {
    it(input.trim(), () => assert.equal(normalizeRemote(input), same));
  }

  it("keeps a self-hosted host and drops the port", () => {
    assert.equal(normalizeRemote("ssh://git@gitea.example.com:2222/acme/shop.git"), "gitea.example.com/acme/shop");
    assert.equal(normalizeRemote("https://gitea.example.com/acme/shop"), "gitea.example.com/acme/shop");
  });

  it("keeps nested groups", () => {
    assert.equal(normalizeRemote("https://gitlab.com/group/sub/repo.git"), "gitlab.com/group/sub/repo");
  });

  it("strips credentials", () => {
    assert.ok(!normalizeRemote("https://user:pw@github.com/a/b")!.includes("pw"));
  });

  it("rejects local paths and junk", () => {
    for (const bad of ["", "C:\\main\\coding\\cairn", "C:/main/coding/cairn", "/home/user/cairn", "./cairn", "cairn", "CAIRN"]) {
      assert.equal(normalizeRemote(bad), null, bad);
    }
  });

  it("remoteTail is owner/repo", () => {
    assert.equal(remoteTail("github.com/walkeu/cairn"), "walkeu/cairn");
  });

  it("cleanRemotes dedupes and reports invalid entries", () => {
    const r = cleanRemotes(["WalkeU/cairn", "git@github.com:WalkeU/cairn.git", "nope", ""]);
    assert.deepEqual(r.remotes, ["github.com/walkeu/cairn"]);
    assert.deepEqual(r.invalid, ["nope"]);
  });
});

describe("project resolution", () => {
  let repo: typeof import("../src/repositories/projects").projectsRepo;
  let svc: typeof import("../src/service");

  before(async () => {
    repo = (await import("../src/repositories/projects")).projectsRepo;
    svc = await import("../src/service");
    repo.create({ key: "CAIRN", name: "Cairn", remotes: svc.prepareRemotes(["https://github.com/WalkeU/cairn.git"]) });
    repo.create({ key: "API", name: "Folder-name trap", remotes: [] });
    repo.create({
      key: "SHOP",
      name: "Shop",
      remotes: svc.prepareRemotes(["git@github.com:acme/shop.git", "https://gitea.example.com/acme/shop"]),
      repo_path: "C:\\code\\shop",
    });
  });

  it("finds by key", () => {
    assert.equal(repo.resolveDetailed("cairn")?.via, "key");
  });

  it("finds by any remote form, from any clone", () => {
    for (const r of ["git@github.com:WalkeU/cairn.git", "https://github.com/walkeu/cairn", "WalkeU/cairn"]) {
      const hit = repo.resolveDetailed(r);
      assert.equal(hit?.project.key, "CAIRN", r);
      assert.equal(hit?.via, "remote", r);
    }
  });

  it("matches a second remote of the same project (mirror)", () => {
    assert.equal(repo.resolve("ssh://git@gitea.example.com:2222/acme/shop.git")?.key, "SHOP");
  });

  it("falls back to owner/repo when the host differs (cloud git proxy)", () => {
    const hit = repo.resolveDetailed("http://local_proxy@127.0.0.1:41235/git/WalkeU/cairn");
    assert.equal(hit?.project.key, "CAIRN");
    assert.equal(hit?.via, "remote_tail");
  });

  it("still supports a registered local path", () => {
    assert.equal(repo.resolveDetailed("C:\\code\\shop\\src")?.via, "path");
  });

  it("no longer guesses from folder names", () => {
    assert.equal(repo.resolve("C:\\main\\coding\\something\\api"), undefined);
    assert.equal(repo.resolve("/workspace/cairn-wt-fix"), undefined);
  });

  it("unknown remote gives a helpful error", () => {
    assert.throws(() => svc.requireProject("git@github.com:WalkeU/unknown.git"), /update_project|create_project/);
  });

  it("a remote belongs to one project only", () => {
    const shop = repo.findByKey("SHOP")!;
    assert.throws(() => svc.prepareRemotes(["WalkeU/cairn"], shop.id), /CAIRN/);
    const cairn = repo.findByKey("CAIRN")!;
    assert.deepEqual(svc.prepareRemotes(["WalkeU/cairn"], cairn.id), ["github.com/walkeu/cairn"]);
  });

  it("update keeps remotes unless given", () => {
    const cairn = repo.findByKey("CAIRN")!;
    const u = repo.update(cairn.id, { description: "x" })!;
    assert.deepEqual(u.remotes, ["github.com/walkeu/cairn"]);
  });
});
