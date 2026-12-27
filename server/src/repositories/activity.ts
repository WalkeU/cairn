import { db } from "../db";
import { formatKey, type ActivityKind, type Status } from "../domain";

export interface Activity {
  id: number;
  project_id: number;
  project_key: string;
  project_color: string;
  ticket_id: number | null;
  ticket_key: string | null;
  ticket_title: string | null;
  kind: ActivityKind;
  body: string | null;
  author: string;
  meta: Record<string, unknown> | null;
  created_at: string;
}

type Row = Omit<Activity, "ticket_key" | "meta"> & {
  ticket_number: number | null;
  ticket_project_key: string | null;
  meta: string | null;
};

const SELECT = `
  SELECT a.id, a.project_id, p.key AS project_key, p.color AS project_color,
         a.ticket_id, t.number AS ticket_number, tp.key AS ticket_project_key, t.title AS ticket_title,
         a.kind, a.body, a.author, a.meta, a.created_at
  FROM activity a
  JOIN projects p ON p.id = a.project_id
  LEFT JOIN tickets t ON t.id = a.ticket_id
  LEFT JOIN projects tp ON tp.id = t.project_id
`;

function hydrate(r: Row): Activity {
  const { ticket_number, ticket_project_key, meta, ...rest } = r;
  let parsed: Record<string, unknown> | null = null;
  if (meta) {
    try {
      parsed = JSON.parse(meta);
    } catch {
      parsed = null;
    }
  }
  return {
    ...rest,
    // The ticket's current key: it may have moved to another project since this entry.
    ticket_key: ticket_number != null ? formatKey(ticket_project_key ?? r.project_key, ticket_number) : null,
    meta: parsed,
  };
}

export interface ActivityFilter {
  projectIds?: number[];
  ticketId?: number;
  kinds?: ActivityKind[];
  limit?: number;
}

export const activityRepo = {
  add(entry: {
    project_id: number;
    ticket_id?: number | null;
    kind: ActivityKind;
    body?: string | null;
    author: string;
    meta?: Record<string, unknown> | null;
  }): Activity {
    const info = db
      .prepare(
        `INSERT INTO activity (project_id, ticket_id, kind, body, author, meta)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.project_id,
        entry.ticket_id ?? null,
        entry.kind,
        entry.body ?? null,
        entry.author,
        entry.meta ? JSON.stringify(entry.meta) : null
      );
    return this.findById(info.lastInsertRowid as number)!;
  },

  findById(id: number): Activity | undefined {
    const row = db.prepare(`${SELECT} WHERE a.id = ?`).get(id) as Row | undefined;
    return row ? hydrate(row) : undefined;
  },

  list(filter: ActivityFilter = {}): Activity[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.projectIds?.length) {
      where.push(`a.project_id IN (${filter.projectIds.map(() => "?").join(",")})`);
      params.push(...filter.projectIds);
    }
    if (filter.ticketId) {
      where.push("a.ticket_id = ?");
      params.push(filter.ticketId);
      // A move is logged in both projects; the ticket's own log shows it once.
      where.push("COALESCE(json_valid(a.meta) AND json_extract(a.meta, '$.move_mirror') = 1, 0) = 0");
    }
    if (filter.kinds?.length) {
      where.push(`a.kind IN (${filter.kinds.map(() => "?").join(",")})`);
      params.push(...filter.kinds);
    }
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
    const sql = `${SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit}`;
    return (db.prepare(sql).all(...params) as Row[]).map(hydrate);
  },

  /** Where a ticket was left off: its latest session comment. */
  leftOff(ticketId: number): Activity | undefined {
    return this.list({ ticketId, kinds: ["session"], limit: 1 })[0];
  },

  /** The latest session comment of every ticket of a project in these statuses, newest first. */
  leftOffByProject(projectId: number, statuses: readonly Status[]): Activity[] {
    const rows = db
      .prepare(
        `${SELECT} WHERE t.project_id = ? AND t.status IN (${statuses.map(() => "?").join(",")})
           AND a.id = (SELECT s.id FROM activity s WHERE s.ticket_id = t.id AND s.kind = 'session'
                       ORDER BY s.created_at DESC, s.id DESC LIMIT 1)
         ORDER BY a.created_at DESC, a.id DESC`
      )
      .all(projectId, ...statuses) as Row[];
    return rows.map(hydrate);
  },

  remove(id: number) {
    db.prepare("DELETE FROM activity WHERE id = ?").run(id);
  },
};
