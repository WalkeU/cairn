import { db } from "../db";
import { formatKey } from "../domain";

export interface ProjectStats {
  key: string;
  name: string;
  color: string;
  archived: boolean;
  tickets: number;
  open: number;
  done: number;
  log_entries: number;
  /** Characters in the current handoff blocks, the written log entries and the ticket descriptions. */
  handoff_chars: number;
  log_chars: number;
  description_chars: number;
}

// A move is logged in both projects, so its copy is not counted. Handoff entries are
// left out of the written log: saving a note ten times is not ten notes.
const REAL = `COALESCE(json_valid(a.meta) AND json_extract(a.meta, '$.move_mirror') = 1, 0) = 0`;
const WRITTEN = `a.kind NOT IN ('created', 'status', 'handoff')`;

type TicketRef = { project_key: string; number: number; title: string };
const withKey = <T extends TicketRef>(r: T | undefined) => {
  if (!r) return null;
  const { project_key, number, ...rest } = r;
  return { key: formatKey(project_key, number), ...rest };
};

export const statsRepo = {
  /** Archived projects count too: the page is about everything that ever happened. */
  all() {
    const count = (column: "status" | "type" | "priority") =>
      Object.fromEntries(
        (
          db.prepare(`SELECT ${column} AS k, COUNT(*) AS n FROM tickets GROUP BY ${column}`).all() as {
            k: string | number;
            n: number;
          }[]
        ).map((r) => [r.k, r.n])
      ) as Record<string, number>;

    const projects = (
      db
        .prepare(
          `SELECT p.key, p.name, p.color, p.archived,
             (SELECT COUNT(*) FROM tickets t WHERE t.project_id = p.id) AS tickets,
             (SELECT COUNT(*) FROM tickets t WHERE t.project_id = p.id AND t.status NOT IN ('done','dropped')) AS open,
             (SELECT COUNT(*) FROM tickets t WHERE t.project_id = p.id AND t.status = 'done') AS done,
             (SELECT COUNT(*) FROM activity a WHERE a.project_id = p.id AND ${WRITTEN} AND ${REAL}) AS log_entries,
             (SELECT COALESCE(SUM(LENGTH(h.body)), 0) FROM handoff_versions h WHERE h.id IN
               (SELECT MAX(id) FROM handoff_versions WHERE project_id = p.id GROUP BY thread)) AS handoff_chars,
             (SELECT COALESCE(SUM(LENGTH(a.body)), 0) FROM activity a
               WHERE a.project_id = p.id AND ${WRITTEN} AND ${REAL}) AS log_chars,
             (SELECT COALESCE(SUM(LENGTH(t.description)), 0) FROM tickets t WHERE t.project_id = p.id) AS description_chars
           FROM projects p ORDER BY tickets DESC, p.key`
        )
        .all() as (Omit<ProjectStats, "archived"> & { archived: number })[]
    ).map((p): ProjectStats => ({ ...p, archived: !!p.archived }));

    // Days are built in the browser, only it knows the reader's time zone. 53 weeks and a spare day.
    const activity = (
      db
        .prepare(
          `SELECT CAST(strftime('%s', a.created_at) AS INTEGER) AS s FROM activity a
           WHERE a.created_at >= datetime('now', '-372 days') AND ${REAL} ORDER BY a.id`
        )
        .all() as { s: number }[]
    ).map((r) => r.s);

    const durations = (
      db
        .prepare(
          `SELECT CAST(strftime('%s', done_at) AS INTEGER) - CAST(strftime('%s', started_at) AS INTEGER) AS s
           FROM tickets WHERE status = 'done' AND started_at IS NOT NULL AND done_at >= started_at ORDER BY s`
        )
        .all() as { s: number }[]
    ).map((r) => r.s);
    const mid = Math.floor(durations.length / 2);
    const median = !durations.length
      ? null
      : durations.length % 2
        ? durations[mid]
        : Math.round((durations[mid - 1] + durations[mid]) / 2);

    return {
      tickets: { by_status: count("status"), by_type: count("type"), by_priority: count("priority") },
      projects,
      activity,
      first_activity_at: (db.prepare(`SELECT MIN(created_at) AS at FROM activity`).get() as { at: string | null }).at,
      facts: {
        median_work_seconds: median,
        top_author:
          (db
            .prepare(
              `SELECT a.author, COUNT(*) AS entries FROM activity a WHERE ${REAL}
               GROUP BY a.author ORDER BY entries DESC, a.author LIMIT 1`
            )
            .get() as { author: string; entries: number } | undefined) ?? null,
        longest_description: withKey(
          db
            .prepare(
              `SELECT p.key AS project_key, t.number, t.title, LENGTH(t.description) AS chars
               FROM tickets t JOIN projects p ON p.id = t.project_id
               WHERE LENGTH(t.description) > 0 ORDER BY chars DESC, t.id LIMIT 1`
            )
            .get() as (TicketRef & { chars: number }) | undefined
        ),
        most_logged: withKey(
          db
            .prepare(
              `SELECT p.key AS project_key, t.number, t.title, COUNT(*) AS entries
               FROM activity a JOIN tickets t ON t.id = a.ticket_id JOIN projects p ON p.id = t.project_id
               WHERE ${REAL} GROUP BY t.id ORDER BY entries DESC, t.id LIMIT 1`
            )
            .get() as (TicketRef & { entries: number }) | undefined
        ),
        oldest_open: withKey(
          db
            .prepare(
              `SELECT p.key AS project_key, t.number, t.title, t.created_at
               FROM tickets t JOIN projects p ON p.id = t.project_id
               WHERE t.status NOT IN ('done','dropped') ORDER BY t.created_at, t.id LIMIT 1`
            )
            .get() as (TicketRef & { created_at: string }) | undefined
        ),
      },
    };
  },
};
