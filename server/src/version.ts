import fs from "node:fs";
import path from "node:path";

// server/package.json sits one level above both src/ (tsx) and dist/ (build, Docker image),
// so the same relative path works everywhere. Read once at startup.
function readVersion(): string {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")) as { version?: unknown };
  if (typeof pkg.version !== "string" || !pkg.version) throw new Error("server/package.json: missing version");
  return pkg.version;
}

export const APP_NAME = "cairn";
export const APP_VERSION = readVersion();
