// Keep in sync with server/src/domain.ts.
import { t } from "./i18n";

export type Status = "backlog" | "todo" | "working" | "blocked" | "test" | "ready" | "done" | "dropped";

export interface StatusDef {
  key: Status;
  label: string;
  hint: string;
  accent: string;
}

// Kanban: Backlog is the "some day" list on its own tab, Todo is the commitment
// point. The columns follow the git-release flow: feature branch -> dev -> release -> main.
// label/hint are getters so they follow the current language.
function status(key: Status, accent: string): StatusDef {
  return {
    key,
    accent,
    get label() {
      return t(`common.status_${key}`);
    },
    get hint() {
      return t(`common.statusHint_${key}`);
    },
  };
}

export const STATUSES: StatusDef[] = [
  status("backlog", "rgb(var(--st-backlog))"),
  status("todo", "rgb(var(--st-todo))"),
  status("working", "rgb(var(--st-working))"),
  status("blocked", "rgb(var(--st-blocked))"),
  status("test", "rgb(var(--st-test))"),
  status("ready", "rgb(var(--st-ready))"),
  status("done", "rgb(var(--st-done))"),
  status("dropped", "rgb(var(--st-dropped))"),
];

export const STATUS_BY_KEY = Object.fromEntries(STATUSES.map((s) => [s.key, s])) as Record<
  Status,
  StatusDef
>;

/** The board columns; backlog has its own tab, dropped and old done tickets live on the archive tab. */
export const BOARD_STATUSES: Status[] = ["todo", "working", "blocked", "test", "ready", "done"];

export const isClosed = (s: Status) => s === "done" || s === "dropped";

export type TicketType = "feature" | "bug" | "chore" | "idea" | "research";

function ticketType(key: TicketType, glyph: string) {
  return {
    key,
    glyph,
    get label() {
      return t(`common.type_${key}`);
    },
  };
}

export const TYPES: { key: TicketType; readonly label: string; glyph: string }[] = [
  ticketType("feature", "◆"),
  ticketType("bug", "✕"),
  ticketType("chore", "⚙"),
  ticketType("idea", "✦"),
  ticketType("research", "?"),
];
export const TYPE_BY_KEY = Object.fromEntries(TYPES.map((t) => [t.key, t])) as Record<
  TicketType,
  (typeof TYPES)[number]
>;

// 1 is the most urgent. Keep in sync with server/src/domain.ts (PRIORITY_MIN/MAX, DEFAULT_PRIORITY).
function priority(value: 1 | 2 | 3 | 4, color: string) {
  return {
    value,
    label: `P${value}`,
    color,
    get hint() {
      return t(`common.priorityHint_${value}`);
    },
  };
}

export const PRIORITIES: { value: number; label: string; readonly hint: string; color: string }[] = [
  priority(1, "rgb(var(--prio-1))"),
  priority(2, "rgb(var(--prio-2))"),
  priority(3, "rgb(var(--prio-3))"),
  priority(4, "rgb(var(--prio-4))"),
];

export const DEFAULT_PRIORITY = 3;

export const PRIORITY_BY_VALUE = Object.fromEntries(PRIORITIES.map((p) => [p.value, p])) as Record<
  number,
  (typeof PRIORITIES)[number]
>;

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export const TAG_COLORS = ["#d99a3d", "#4d7ea8", "#7c6bb0", "#3a8a74", "#c85a4a", "#c15b8c"] as const;

export const PROJECT_COLORS = [
  "#3a8a74",
  "#4d7ea8",
  "#7c6bb0",
  "#d99a3d",
  "#c85a4a",
  "#c15b8c",
  "#5f8f3e",
  "#2f8fa3",
] as const;

export interface Project {
  id: number;
  key: string;
  name: string;
  description: string | null;
  repo_path: string | null;
  /** Normalized git remotes ("github.com/acme/shop"). */
  remotes: string[];
  color: string;
  handoff: string | null;
  handoff_updated_at: string | null;
  handoff_author: string | null;
  next_number: number;
  archived: boolean;
  /** The built-in general project (key GENERAL, EGYEB on older installs): cross-project tickets, cannot be archived or deleted. */
  is_general: boolean;
  position: number;
  created_at: string;
  updated_at: string;
  open_count: number;
  /** Tickets in the working column. */
  in_progress_count: number;
  blocked_count: number;
  urgent_count: number;
  last_activity_at: string | null;
}

export const REPEATS = ["daily", "weekly", "monthly"] as const;
export type Repeat = (typeof REPEATS)[number];

/** Reminder and deadline; days are YYYY-MM-DD. */
export interface Schedule {
  due_on: string | null;
  /** To be finished before the project's next release. */
  due_release: boolean;
  remind_on: string | null;
  remind_repeat: Repeat | null;
}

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
  /** No alert before this day. */
  snoozed_until: string | null;
  /** Who set the dates last: "ui" or the agent's name. */
  dates_by: string | null;
  /** Set while the deadline is tomorrow, today or past. Worked out by the server. */
  due_state: "soon" | "today" | "overdue" | null;
  /** What is due now and shows up in the popup. Worked out by the server. */
  alerts: ("reminder" | "due")[];
}

export type ActivityKind = "created" | "status" | "note" | "session" | "decision" | "commit" | "handoff";

const ACTIVITY_KINDS: ActivityKind[] = ["created", "status", "note", "session", "decision", "commit", "handoff"];

/** Activity kind -> label in the current language. */
export const ACTIVITY_LABELS = Object.defineProperties(
  {},
  Object.fromEntries(
    ACTIVITY_KINDS.map((k) => [k, { enumerable: true, get: () => t(`common.activity_${k}`) }])
  )
) as Readonly<Record<ActivityKind, string>>;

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

export interface HandoffVersion {
  version: number;
  /** null: the note was cleared. */
  body: string | null;
  author: string;
  created_at: string;
}

export interface ProjectStatus {
  project: Project;
  /** The project note, null while it is empty. */
  handoff: HandoffVersion | null;
  /** Unfinished tickets due before the next release. */
  before_release: Ticket[];
  /** Latest session comment of the unfinished tickets, newest first. */
  left_off: Activity[];
  working: Ticket[];
  blocked: Ticket[];
  test: Ticket[];
  ready: Ticket[];
  todo_top: Ticket[];
  todo_count: number;
  backlog_top: Ticket[];
  backlog_count: number;
  recently_done: Ticket[];
  activity: Activity[];
  /** The general project's open tickets; null on the general project itself. */
  general: { key: string; name: string; open_top: Ticket[]; open_count: number } | null;
}

export interface Settings {
  /** Done tickets leave the board for the archive after this many days. */
  done_archive_days: number;
  /** Tags on tickets; off by default. */
  tags_enabled: boolean;
  /** Board column width: all fit, auto width with horizontal scroll, or N columns per screen. */
  board_columns: BoardColumns;
  /** Reminders and deadlines speak up from this hour of their day. */
  reminder_hour: number;
  /** "" until the first browser reports its zone. */
  time_zone: string;
}

export type BoardColumns = "fit" | "auto" | 2 | 3 | 4 | 5 | 6;

export interface ProjectStats {
  key: string;
  name: string;
  color: string;
  archived: boolean;
  tickets: number;
  open: number;
  done: number;
  log_entries: number;
  handoff_chars: number;
  log_chars: number;
  description_chars: number;
}

/** GET /api/stats */
export interface Stats {
  tickets: Record<"by_status" | "by_type" | "by_priority", Record<string, number>>;
  projects: ProjectStats[];
  /** Unix seconds of the last year's log entries. */
  activity: number[];
  first_activity_at: string | null;
  facts: {
    median_work_seconds: number | null;
    top_author: { author: string; entries: number } | null;
    longest_description: { key: string; title: string; chars: number } | null;
    most_logged: { key: string; title: string; entries: number } | null;
    oldest_open: { key: string; title: string; created_at: string } | null;
  };
}
