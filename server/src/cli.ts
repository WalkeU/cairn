// Admin CLI for the auth layer, for when you cannot (or should not) use the UI.
//
//   node dist/cli.js users
//   node dist/cli.js create-user <username>
//   node dist/cli.js reset-password <username>
//   node dist/cli.js logout-all <username>
//
// create-user / reset-password read the new password from stdin when it is piped
// (echo "..." | node dist/cli.js reset-password alice), otherwise they generate a
// strong one and print it once. Docker: docker compose exec cairn node server/dist/cli.js users

import crypto from "node:crypto";
import "./db";
import { hashPassword, passwordProblem } from "./auth/crypto";
import { sessionsRepo, usersRepo } from "./auth/repo";

async function readStdin(): Promise<string | null> {
  if (process.stdin.isTTY) return null;
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  const s = Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  return s || null;
}

function generatePassword(): string {
  return crypto.randomBytes(18).toString("base64url");
}

async function newPassword(username: string): Promise<{ password: string; generated: boolean }> {
  const piped = await readStdin();
  const password = piped ?? generatePassword();
  const problem = passwordProblem(password, username);
  if (problem) throw new Error(`Weak password: ${problem} (at least 12 characters, not the username)`);
  return { password, generated: piped === null };
}

function fmt(ms: number) {
  return new Date(ms).toISOString().replace("T", " ").slice(0, 16);
}

async function main() {
  const [cmd, name] = process.argv.slice(2);
  switch (cmd) {
    case "users": {
      const users = usersRepo.list();
      if (!users.length) return console.log("No users (create the first one in the web UI with the setup code).");
      for (const u of users) {
        console.log(`${u.id}\t${u.username}\tcreated ${fmt(u.created_at)}\t${sessionsRepo.list(u.id).length} sessions`);
      }
      return;
    }
    case "create-user": {
      if (!name) throw new Error("Missing username.");
      if (usersRepo.findByUsername(name)) throw new Error(`Already exists: ${name}`);
      const { password, generated } = await newPassword(name);
      usersRepo.create(name, await hashPassword(password));
      console.log(`Created: ${name}`);
      if (generated) console.log(`Password (shown only now): ${password}`);
      return;
    }
    case "reset-password": {
      const user = name && usersRepo.findByUsername(name);
      if (!user) throw new Error(`No such user: ${name ?? "(empty)"}`);
      const { password, generated } = await newPassword(user.username);
      usersRepo.setPassword(user.id, await hashPassword(password));
      const n = sessionsRepo.removeAll(user.id);
      console.log(`New password set for ${user.username}, ${n} sessions signed out.`);
      if (generated) console.log(`Password (shown only now): ${password}`);
      return;
    }
    case "logout-all": {
      const user = name && usersRepo.findByUsername(name);
      if (!user) throw new Error(`No such user: ${name ?? "(empty)"}`);
      console.log(`${sessionsRepo.removeAll(user.id)} sessions signed out: ${user.username}`);
      return;
    }
    default:
      console.log("Usage: cli.js users | create-user <name> | reset-password <name> | logout-all <name>");
      process.exitCode = cmd ? 1 : 0;
  }
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
