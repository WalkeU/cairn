import { db } from "../db";

/**
 * One saved version of a project's note. The table is append-only: the newest row
 * is the current text, a NULL body means the note was cleared. The row id doubles
 * as the version number callers have to build on.
 */
export interface HandoffVersion {
  version: number;
  body: string | null;
  author: string;
  created_at: string;
}

const COLS = "id AS version, body, author, created_at";

export const handoffsRepo = {
  current(projectId: number): HandoffVersion | undefined {
    return this.history(projectId, 1)[0];
  },

  find(projectId: number, version: number): HandoffVersion | undefined {
    return db
      .prepare(`SELECT ${COLS} FROM handoff_versions WHERE project_id = ? AND id = ?`)
      .get(projectId, version) as HandoffVersion | undefined;
  },

  /** Every saved version, newest first. */
  history(projectId: number, limit = 50): HandoffVersion[] {
    return db
      .prepare(`SELECT ${COLS} FROM handoff_versions WHERE project_id = ? ORDER BY id DESC LIMIT ?`)
      .all(projectId, limit) as HandoffVersion[];
  },

  /** Appends a version and copies it to projects.handoff, which the project lists show. */
  add(projectId: number, body: string | null, author: string): HandoffVersion {
    const info = db
      .prepare(`INSERT INTO handoff_versions (project_id, body, author) VALUES (?, ?, ?)`)
      .run(projectId, body, author);
    db.prepare(
      `UPDATE projects SET handoff = ?, handoff_author = ?, handoff_updated_at = datetime('now'),
         updated_at = datetime('now') WHERE id = ?`
    ).run(body, author, projectId);
    return this.find(projectId, Number(info.lastInsertRowid))!;
  },
};
