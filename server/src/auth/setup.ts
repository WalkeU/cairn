import crypto from "node:crypto";
import { authConfig } from "./config";
import { usersRepo } from "./repo";

// First run: no user exists yet. Whoever creates the owner account must prove
// access to the server by quoting a one-time code printed to its log.

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
let code: string | null = null;

function generate(): string {
  const bytes = crypto.randomBytes(16);
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return chars.match(/.{4}/g)!.join("-");
}

export const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function currentSetupCode(): string {
  if (authConfig.setupCode) return authConfig.setupCode;
  code ??= generate();
  return code;
}

export function consumeSetupCode() {
  code = null;
}

export function announceSetup() {
  if (!authConfig.enabled || usersRepo.count() > 0) return;
  const c = currentSetupCode();
  const line = "=".repeat(62);
  console.log(line);
  console.log(" Cairn first run: there is no user yet.");
  console.log(` Open the web UI and enter this setup code: ${c}`);
  console.log(" (The code changes on every restart and stops working once used.)");
  console.log(line);
}
