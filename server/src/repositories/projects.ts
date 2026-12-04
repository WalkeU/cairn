import { db } from "../db";
import { normalizeRemote, remoteTail } from "../remotes";

export interface Project {
  id: number;
  key: string;
  name: string;
  description: string | null;
  repo_path: string | null;
  /** Normalized git remotes ("github.com/walkeu/cairn"): the project's identity across clones. */
  remotes: string[];
  color: string;
  handoff: string | null;
  handoff_updated_at: string | null;
  handoff_author: string | null;
  next_number: number;
  archived: boolean;
  /** The built-in general project (EGYEB, project "*"): cannot be archived or deleted, has no remote. */
  is_general: boolean;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectWithStats extends Project {
  open_count: number;
  in_progress_count: number;
  blocked_count: number;
  urgent_count: number;
  last_activity_at: string | null;
}

export interface ProjectInput {
  key: string;
  name: string;
  description?: string | null;
  repo_path?: string | null;
  remotes?: string[];
  color?: string;
}

export interface ProjectUpdate {
  name?: string;
  description?: string | null;
  repo_path?: string | null;
  remotes?: string[];
  color?: string;
  archived?: boolean;
}

const SELECT_WITH_STATS = `
  SELECT p.*,
    (SELECT COUNT(*) FROM tickets t WHERE t.project_id = p.id AND t.status NOT IN ('done','dropped')) AS open_count,
    (SELECT COUNT(*) FROM tickets t WHERE t.project_id = p.id AND t.status = 'working') AS in_progress_count,
    (SELECT COUNT(*) FROM tickets t WHERE t.project_id = p.id AND t.status = 'blocked') AS blocked_count,
    (SELECT COUNT(*) FROM tickets t WHERE t.project_id = p.id AND t.priority <= 2 AND t.status NOT IN ('done','dropped')) AS urgent_count,
    (SELECT MAX(a.created_at) FROM activity a WHERE a.project_id = p.id) AS last_activity_at
  FROM projects p
`;

/** How resolve() found the project, so callers can show what was matched. */
export type ResolvedVia = "general" | "key" | "remote" | "remote_tail" | "path";

/** Refs that always mean the general project, whatever its key or name became. */
// "egyeb" is the key older installs used for it.
const GENERAL_REFS = new Set(["*", "general", "egyeb", "egyéb"]);

export function isGeneralRef(ref: string): boolean {
  return GENERAL_REFS.has(ref.trim().toLowerCase());
}

function parseRemotes(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw as string[];
  try {
    const v = JSON.parse(String(raw ?? "[]"));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function hydrate<T extends { archived: unknown; is_general?: unknown; remotes?: unknown }>(
  row: T
): Omit<T, "archived" | "is_general" | "remotes"> & { archived: boolean; is_general: boolean; remotes: string[] } {
  return { ...row, archived: !!row.archived, is_general: !!row.is_general, remotes: parseRemotes(row.remotes) };
}

export function normalizePath(p: string): string {
  return p.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export const projectsRepo = {
  list(includeArchived = false): ProjectWithStats[] {
    const rows = db
      .prepare(
        `${SELECT_WITH_STATS} ${includeArchived ? "" : "WHERE p.archived = 0"} ORDER BY p.is_general, p.position, p.key`
      )
      .all() as ProjectWithStats[];
    return rows.map(hydrate);
  },

  findByKey(key: string): ProjectWithStats | undefined {
    const row = db
      .prepare(`${SELECT_WITH_STATS} WHERE p.key = ?`)
      .get(key.toUpperCase()) as ProjectWithStats | undefined;
    return row ? hydrate(row) : undefined;
  },

  findById(id: number): ProjectWithStats | undefined {
    const row = db.prepare(`${SELECT_WITH_STATS} WHERE p.id = ?`).get(id) as
      | ProjectWithStats
      | undefined;
    return row ? hydrate(row) : undefined;
  },

  /** The built-in general project (created by the migration in db.ts). */
  general(): ProjectWithStats | undefined {
    const row = db.prepare(`${SELECT_WITH_STATS} WHERE p.is_general = 1 ORDER BY p.id LIMIT 1`).get() as
      | ProjectWithStats
      | undefined;
    return row ? hydrate(row) : undefined;
  },

  /** The project that already owns this normalized remote, if any. */
  findByRemote(normalized: string): ProjectWithStats | undefined {
    return this.list(true).find((p) => p.remotes.includes(normalized));
  },

  /**
   * Resolve a project from whatever a caller has at hand, in this order:
   * 0. "*", "general", "egyeb" (any case): the general project,
   * 1. key ("SHOP"),
   * 2. git remote in any form ("git@github.com:WalkeU/cairn.git"), exact match,
   * 3. the remote's "owner/repo" tail, only if exactly one project has it
   *    (cloud sessions often see a local git proxy instead of github.com),
   * 4. a path inside a registered repo_path (longest prefix; machine-specific).
   * There is no guessing from folder names: an unknown ref resolves to nothing.
   */
  resolveDetailed(ref: string): { project: ProjectWithStats; via: ResolvedVia } | undefined {
    const trimmed = ref.trim();
    if (!trimmed) return undefined;
    if (isGeneralRef(trimmed)) {
      const general = this.general();
      if (general) return { project: general, via: "general" };
    }
    const byKey = this.findByKey(trimmed);
    if (byKey) return { project: byKey, via: "key" };
    const all = this.list(true);
    const remote = normalizeRemote(trimmed);
    if (remote) {
      const exact = all.find((p) => p.remotes.includes(remote));
      if (exact) return { project: exact, via: "remote" };
      const tail = remoteTail(remote);
      const byTail = all.filter((p) => p.remotes.some((r) => remoteTail(r) === tail));
      if (byTail.length === 1) return { project: byTail[0], via: "remote_tail" };
    }
    const wanted = normalizePath(trimmed);
    let best: ProjectWithStats | undefined;
    let bestLen = -1;
    for (const p of all) {
      if (!p.repo_path) continue;
      const rp = normalizePath(p.repo_path);
      if ((wanted === rp || wanted.startsWith(rp + "/")) && rp.length > bestLen) {
        best = p;
        bestLen = rp.length;
      }
    }
    return best ? { project: best, via: "path" } : undefined;
  },

  resolve(ref: string): ProjectWithStats | undefined {
    return this.resolveDetailed(ref)?.project;
  },

  create(input: ProjectInput): ProjectWithStats {
    const pos = (
      db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS pos FROM projects").get() as {
        pos: number;
      }
    ).pos;
    const info = db
      .prepare(
        `INSERT INTO projects (key, name, description, repo_path, remotes, color, position)
         VALUES (@key, @name, @description, @repoPath, @remotes, @color, @pos)`
      )
      .run({
        key: input.key.toUpperCase(),
        name: input.name,
        description: input.description ?? null,
        repoPath: input.repo_path ?? null,
        remotes: JSON.stringify(input.remotes ?? []),
        color: input.color ?? "#3a8a74",
        pos,
      });
    return this.findById(info.lastInsertRowid as number)!;
  },

  update(id: number, input: ProjectUpdate): ProjectWithStats | undefined {
    const existing = this.findById(id);
    if (!existing) return undefined;
    db.prepare(
      `UPDATE projects SET name = @name, description = @description, repo_path = @repoPath,
         remotes = @remotes, color = @color, archived = @archived, updated_at = datetime('now') WHERE id = @id`
    ).run({
      id,
      name: input.name ?? existing.name,
      description: input.description !== undefined ? input.description : existing.description,
      repoPath: input.repo_path !== undefined ? input.repo_path : existing.repo_path,
      remotes: JSON.stringify(input.remotes ?? existing.remotes),
      color: input.color ?? existing.color,
      archived: (input.archived ?? existing.archived) ? 1 : 0,
    });
    return this.findById(id);
  },

  setHandoff(id: number, text: string | null, author: string) {
    db.prepare(
      `UPDATE projects SET handoff = ?, handoff_author = ?, handoff_updated_at = datetime('now'),
         updated_at = datetime('now') WHERE id = ?`
    ).run(text, author, id);
  },

  /** Hands out the next ticket number and bumps the counter in one step. */
  takeNumber(id: number): number {
    const row = db
      .prepare("UPDATE projects SET next_number = next_number + 1 WHERE id = ? RETURNING next_number - 1 AS n")
      .get(id) as { n: number };
    return row.n;
  },

  remove(id: number) {
    db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  },
};
