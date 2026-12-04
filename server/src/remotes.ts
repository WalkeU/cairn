// Git remotes identify a project independently of where it is cloned: the same
// repo has the same remote on every machine, in every worktree and in a fresh
// cloud checkout. Agents send `git remote get-url origin`; we normalize it to
// "host/owner/repo" (lowercase, no scheme, credentials, port or .git).

/** Normalized form of a git remote URL, or null if it does not look like one. */
export function normalizeRemote(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  // Windows paths and absolute Unix paths are not remotes.
  if (/^[a-z]:[\\/]/i.test(s) || s.startsWith("/") || s.startsWith("\\") || s.startsWith(".")) return null;

  let host: string;
  let path: string;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(s);
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(.+)$/.exec(s);
  if (scheme) {
    // https://user:pass@host:port/owner/repo.git, ssh://git@host:2222/owner/repo
    let rest = scheme[2];
    const slash = rest.indexOf("/");
    if (slash < 0) return null;
    let authority = rest.slice(0, slash);
    path = rest.slice(slash + 1);
    authority = authority.slice(authority.lastIndexOf("@") + 1);
    host = authority.replace(/:\d+$/, "");
  } else if (scp) {
    // git@github.com:WalkeU/cairn.git
    host = scp[1];
    path = scp[2];
  } else {
    // Bare forms: "github.com/WalkeU/cairn" or the short "WalkeU/cairn" (GitHub).
    const parts = s.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    if (parts.length === 2 || !parts[0].includes(".")) {
      host = "github.com";
      path = parts.join("/");
    } else {
      host = parts[0];
      path = parts.slice(1).join("/");
    }
  }

  path = path
    .split(/[?#]/)[0]
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+/, "");
  const segments = path.split("/").filter(Boolean);
  if (!host || segments.length < 2) return null;
  if (segments.some((p) => /\s/.test(p))) return null;
  return `${host}/${segments.join("/")}`.toLowerCase();
}

/**
 * "owner/repo" part of a normalized remote: the last two segments. Used as a
 * fallback when the host differs (local git proxies in cloud sessions, a
 * mirror) but the repo is clearly the same.
 */
export function remoteTail(normalized: string): string {
  return normalized.split("/").slice(-2).join("/");
}

/** Normalize, drop invalid and duplicate entries, keep the given order. */
export function cleanRemotes(list: readonly string[]): { remotes: string[]; invalid: string[] } {
  const remotes: string[] = [];
  const invalid: string[] = [];
  for (const raw of list) {
    if (!raw.trim()) continue;
    const n = normalizeRemote(raw);
    if (!n) invalid.push(raw);
    else if (!remotes.includes(n)) remotes.push(n);
  }
  return { remotes, invalid };
}
