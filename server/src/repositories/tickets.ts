import { db } from "../db";
import { CLOSED_STATUSES, formatKey, type Status, type TicketType } from "../domain";
import { evaluate, type Alert, type DueState, type Schedule } from "../schedule";
import { settingsRepo } from "./settings";
import { tagsRepo, type Tag } from "./tags";

export interface Ticket extends Schedule {
  id: number;
  key: string;
  project_id: number;
  project_key: string;
  project_name: string;
  project_color: string;
  number: number;
  title: string;
  description: string | null;
  status: Status;
  priority: number;
  type: TicketType;
  parent_id: number | null;
  parent_key: string | null;
  parent_title: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  done_at: string | null;
  last_activity_at: string | null;
  activity_count: number;
  subtask_count: number;
  subtask_done_count: number;
  tags: Tag[];
  /** The day a repeating reminder counts from. */
  remind_anchor: string | null;
  /** No alert before this day. */
  snoozed_until: string | null;
  /** Who set the dates last ("ui" = the user, otherwise the agent the user asked). */
  dates_by: string | null;
  /** Set while the deadline is tomorrow, today or past. */
  due_state: DueState | null;
  /** What is due now and should be brought up. */
  alerts: Alert[];
}

type Row = Omit<Ticket, "key" | "parent_key" | "tags" | "due_state" | "alerts"> & { parent_number: number | null };

const SELECT = `
  SELECT t.*, p.key AS project_key, p.name AS project_name, p.color AS project_color,
         par.number AS parent_number, par.title AS parent_title,
         (SELECT MAX(a.created_at) FROM activity a WHERE a.ticket_id = t.id) AS last_activity_at,
         (SELECT COUNT(*) FROM activity a WHERE a.ticket_id = t.id AND a.kind NOT IN ('created','status')) AS activity_count,
         (SELECT COUNT(*) FROM tickets s WHERE s.parent_id = t.id) AS subtask_count,
         (SELECT COUNT(*) FROM tickets s WHERE s.parent_id = t.id AND s.status IN ('done','dropped')) AS subtask_done_count
  FROM tickets t
  JOIN projects p ON p.id = t.project_id
  LEFT JOIN tickets par ON par.id = t.parent_id
`;

function hydrate(rows: Row[]): Ticket[] {
  const tags = tagsRepo.listForTickets(rows.map((r) => r.id));
  if (!rows.length) return [];
  const clock = settingsRepo.clock();
  return rows.map(({ parent_number, ...r }) => ({
    ...r,
    ...evaluate(r, CLOSED_STATUSES.has(r.status), clock),
    due_release: !!r.due_release,
    key: formatKey(r.project_key, r.number),
    parent_key: parent_number != null ? formatKey(r.project_key, parent_number) : null,
    tags: tags.get(r.id) ?? [],
  }));
}

export interface TicketFilter {
  projectIds?: number[];
  statuses?: Status[];
  priorities?: number[];
  types?: TicketType[];
  tagIds?: number[];
  parentId?: number;
  /** Only tickets with a reminder or a deadline. */
  dated?: boolean;
  query?: string;
  includeArchivedProjects?: boolean;
  limit?: number;
}

export interface TicketInsert {
  project_id: number;
  number: number;
  title: string;
  description?: string | null;
  status: Status;
  priority: number;
  type: TicketType;
  parent_id?: number | null;
}

export interface TicketPatch {
  title?: string;
  description?: string | null;
  status?: Status;
  priority?: number;
  type?: TicketType;
  parent_id?: number | null;
}

export const ticketsRepo = {
  list(filter: TicketFilter = {}): Ticket[] {
    const where: string[] = [];
    const params: unknown[] = [];
    const inList = (col: string, values: unknown[]) => {
      where.push(`${col} IN (${values.map(() => "?").join(",")})`);
      params.push(...values);
    };
    if (!filter.includeArchivedProjects) where.push("p.archived = 0");
    if (filter.projectIds?.length) inList("t.project_id", filter.projectIds);
    if (filter.statuses?.length) inList("t.status", filter.statuses);
    if (filter.priorities?.length) inList("t.priority", filter.priorities);
    if (filter.types?.length) inList("t.type", filter.types);
    if (filter.parentId) {
      where.push("t.parent_id = ?");
      params.push(filter.parentId);
    }
    if (filter.tagIds?.length) {
      where.push(
        `EXISTS (SELECT 1 FROM ticket_tags tt WHERE tt.ticket_id = t.id AND tt.tag_id IN (${filter.tagIds
          .map(() => "?")
          .join(",")}))`
      );
      params.push(...filter.tagIds);
    }
    if (filter.dated) where.push("(t.due_on IS NOT NULL OR t.due_release = 1 OR t.remind_on IS NOT NULL)");
    const q = filter.query?.trim();
    if (q) {
      // "shop-12", "SHOP-0012" and plain "12" all hit the ticket number too.
      const keyMatch = /^(?:([A-Za-z][A-Za-z0-9]*)-)?0*(\d+)$/.exec(q);
      const like = `%${q.replace(/[%_]/g, (c) => "\\" + c)}%`;
      const clauses = [
        "t.title LIKE ? ESCAPE '\\'",
        "t.description LIKE ? ESCAPE '\\'",
        "EXISTS (SELECT 1 FROM activity a WHERE a.ticket_id = t.id AND a.body LIKE ? ESCAPE '\\')",
      ];
      params.push(like, like, like);
      if (keyMatch) {
        if (keyMatch[1]) {
          clauses.push("(p.key = ? AND t.number = ?)");
          params.push(keyMatch[1].toUpperCase(), Number(keyMatch[2]));
          // The old key of a moved ticket finds it too.
          clauses.push("EXISTS (SELECT 1 FROM ticket_key_aliases ka WHERE ka.ticket_id = t.id AND ka.old_key = ?)");
          params.push(formatKey(keyMatch[1].toUpperCase(), Number(keyMatch[2])));
        } else {
          clauses.push("t.number = ?");
          params.push(Number(keyMatch[2]));
        }
      }
      where.push(`(${clauses.join(" OR ")})`);
    }
    const limit = filter.limit ? `LIMIT ${Math.min(Math.max(filter.limit, 1), 1000)}` : "";
    const sql = `${SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY t.status, t.position ASC, t.priority ASC, t.id ASC ${limit}`;
    return hydrate(db.prepare(sql).all(...params) as Row[]);
  },

  findById(id: number): Ticket | undefined {
    const row = db.prepare(`${SELECT} WHERE t.id = ?`).get(id) as Row | undefined;
    return row ? hydrate([row])[0] : undefined;
  },

  findByKey(projectKey: string, number: number): Ticket | undefined {
    const row = db
      .prepare(`${SELECT} WHERE p.key = ? AND t.number = ?`)
      .get(projectKey.toUpperCase(), number) as Row | undefined;
    return row ? hydrate([row])[0] : undefined;
  },

  /** A ticket by a key it had before it was moved to another project. */
  findByAlias(projectKey: string, number: number): Ticket | undefined {
    const row = db
      .prepare("SELECT ticket_id FROM ticket_key_aliases WHERE old_key = ?")
      .get(formatKey(projectKey.toUpperCase(), number)) as { ticket_id: number } | undefined;
    return row ? this.findById(row.ticket_id) : undefined;
  },

  /** Re-homes a ticket under a new project and number, keeping the old key as an alias. */
  relocate(id: number, oldKey: string, projectId: number, number: number, parentId: number | null) {
    db.prepare("INSERT OR REPLACE INTO ticket_key_aliases (old_key, ticket_id) VALUES (?, ?)").run(oldKey, id);
    db.prepare(
      `UPDATE tickets SET project_id = ?, number = ?, parent_id = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(projectId, number, parentId, id);
  },

  nextPosition(status: Status): number {
    return (
      db
        .prepare("SELECT COALESCE(MAX(position), -1) + 1 AS pos FROM tickets WHERE status = ?")
        .get(status) as { pos: number }
    ).pos;
  },

  insert(input: TicketInsert): Ticket {
    const closed = input.status === "done" || input.status === "dropped";
    const info = db
      .prepare(
        `INSERT INTO tickets (project_id, number, title, description, status, priority, type, parent_id,
                              position, started_at, done_at)
         VALUES (@project_id, @number, @title, @description, @status, @priority, @type, @parent_id,
                 @position,
                 CASE WHEN @status = 'working' THEN datetime('now') END,
                 CASE WHEN @closed THEN datetime('now') END)`
      )
      .run({
        ...input,
        description: input.description ?? null,
        parent_id: input.parent_id ?? null,
        position: this.nextPosition(input.status),
        closed: closed ? 1 : 0,
      });
    return this.findById(info.lastInsertRowid as number)!;
  },

  /**
   * Applies a patch. Status timestamps follow the status: started_at is set
   * the first time a ticket goes on the pitch, done_at while it is closed.
   */
  update(id: number, patch: TicketPatch): Ticket | undefined {
    const existing = this.findById(id);
    if (!existing) return undefined;
    const status = patch.status ?? existing.status;
    const statusChanged = status !== existing.status;
    const position =
      statusChanged ? this.nextPosition(status) : existing.position;
    db.prepare(
      `UPDATE tickets SET
         title = @title, description = @description, status = @status, priority = @priority,
         type = @type, parent_id = @parent_id, position = @position,
         started_at = CASE WHEN @status = 'working' AND started_at IS NULL THEN datetime('now') ELSE started_at END,
         done_at = CASE WHEN @status IN ('done','dropped') THEN COALESCE(CASE WHEN @statusChanged THEN NULL ELSE done_at END, datetime('now')) ELSE NULL END,
         updated_at = datetime('now')
       WHERE id = @id`
    ).run({
      id,
      title: patch.title ?? existing.title,
      description: patch.description !== undefined ? patch.description : existing.description,
      status,
      priority: patch.priority ?? existing.priority,
      type: patch.type ?? existing.type,
      parent_id: patch.parent_id !== undefined ? patch.parent_id : existing.parent_id,
      position,
      statusChanged: statusChanged ? 1 : 0,
    });
    return this.findById(id);
  },

  /** Reminder and deadline fields; only the given ones change. */
  setSchedule(id: number, patch: Partial<Schedule & { remind_anchor: string | null; snoozed_until: string | null; dates_by: string }>) {
    const cols = Object.entries(patch).filter(([, v]) => v !== undefined);
    db.prepare(`UPDATE tickets SET ${cols.map(([k]) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`).run(
      ...cols.map(([, v]) => (typeof v === "boolean" ? Number(v) : v)),
      id
    );
  },

  /**
   * Rewrites a column's order (drag-and-drop). Returns the tickets whose status
   * changed so the caller can log them.
   */
  reorder(status: Status, orderedIds: number[]): { id: number; from: Status }[] {
    const getStatus = db.prepare("SELECT status FROM tickets WHERE id = ?");
    const stmt = db.prepare(
      `UPDATE tickets SET position = @pos, status = @status,
         started_at = CASE WHEN @status = 'working' AND started_at IS NULL THEN datetime('now') ELSE started_at END,
         done_at = CASE WHEN @status IN ('done','dropped') THEN (CASE WHEN @changed THEN datetime('now') ELSE COALESCE(done_at, datetime('now')) END) ELSE NULL END,
         updated_at = CASE WHEN @changed THEN datetime('now') ELSE updated_at END
       WHERE id = @id`
    );
    const moved: { id: number; from: Status }[] = [];
    db.transaction(() => {
      orderedIds.forEach((id, pos) => {
        const row = getStatus.get(id) as { status: Status } | undefined;
        if (!row) return;
        const changed = row.status !== status;
        if (changed) moved.push({ id, from: row.status });
        stmt.run({ id, pos, status, changed: changed ? 1 : 0 });
      });
    })();
    return moved;
  },

  remove(id: number) {
    db.prepare("DELETE FROM tickets WHERE id = ?").run(id);
  },
};
