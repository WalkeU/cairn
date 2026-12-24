import { db } from "../db";

/** The block that belongs to no thread: standing facts about the project. */
export const SHARED_THREAD = "";

/**
 * One saved version of a handoff block. The table is append-only: the newest row
 * of a thread is its current state, a NULL body means the block was cleared.
 * The row id doubles as the version number callers have to build on.
 */
export interface HandoffVersion {
  version: number;
  /** Ticket key or branch name; "" is the shared block. */
  thread: string;
  body: string | null;
  author: string;
  created_at: string;
}

export interface HandoffBlock extends HandoffVersion {
  body: string;
}

const COLS = "id AS version, thread, body, author, created_at";

export const handoffsRepo = {
  /** Current blocks: the shared one first, then the threads, latest first. */
  blocks(projectId: number): HandoffBlock[] {
    return db
      .prepare(
        `SELECT ${COLS} FROM handoff_versions
         WHERE id IN (SELECT MAX(id) FROM handoff_versions WHERE project_id = ? GROUP BY thread) AND body IS NOT NULL
         ORDER BY thread <> '', id DESC`
      )
      .all(projectId) as HandoffBlock[];
  },

  current(projectId: number, thread: string): HandoffVersion | undefined {
    return db
      .prepare(`SELECT ${COLS} FROM handoff_versions WHERE project_id = ? AND thread = ? ORDER BY id DESC LIMIT 1`)
      .get(projectId, thread) as HandoffVersion | undefined;
  },

  find(projectId: number, version: number): HandoffVersion | undefined {
    return db
      .prepare(`SELECT ${COLS} FROM handoff_versions WHERE project_id = ? AND id = ?`)
      .get(projectId, version) as HandoffVersion | undefined;
  },

  /** Every saved version, newest first. */
  history(projectId: number, thread?: string, limit = 50): HandoffVersion[] {
    return db
      .prepare(
        `SELECT ${COLS} FROM handoff_versions
         WHERE project_id = @projectId AND (@thread IS NULL OR thread = @thread) ORDER BY id DESC LIMIT @limit`
      )
      .all({ projectId, thread: thread ?? null, limit }) as HandoffVersion[];
  },

  /** Appends a version and refreshes projects.handoff, the merged text the project lists show. */
  add(projectId: number, thread: string, body: string | null, author: string): HandoffVersion {
    const info = db
      .prepare(`INSERT INTO handoff_versions (project_id, thread, body, author) VALUES (?, ?, ?, ?)`)
      .run(projectId, thread, body, author);
    const merged = this.blocks(projectId)
      .sort((a, b) => b.version - a.version)
      .map((b) => (b.thread ? `[${b.thread}]\n${b.body}` : b.body))
      .join("\n\n");
    db.prepare(
      `UPDATE projects SET handoff = ?, handoff_author = ?, handoff_updated_at = datetime('now'),
         updated_at = datetime('now') WHERE id = ?`
    ).run(merged || null, author, projectId);
    return this.find(projectId, Number(info.lastInsertRowid))!;
  },
};
