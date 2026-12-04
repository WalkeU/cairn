// Fixed vocabularies. Keep in sync with client/src/types.ts.

export const STATUSES = ["backlog", "todo", "working", "blocked", "test", "ready", "done", "dropped"] as const;
export type Status = (typeof STATUSES)[number];

// Kanban: backlog is the "some day" list (its own tab, not a column); todo is the
// commitment point. The columns follow the git-release flow: todo -> working ->
// test -> ready (verified, merged into dev, not released yet) -> done (released).
export const STATUS_LABELS: Record<Status, string> = {
  backlog: "Backlog",
  todo: "Todo",
  working: "Working",
  blocked: "Blocked",
  test: "Test",
  ready: "Ready",
  done: "Done",
  dropped: "Dropped",
};

/** Pre-v0.3 status names, still accepted from older agents and scripts. */
export const LEGACY_STATUSES: Record<string, Status> = {
  next: "todo",
  in_progress: "working",
  review: "test",
};

/** Maps a legacy status name to the current one; anything else passes through. */
export function normalizeStatus(v: unknown): unknown {
  return typeof v === "string" && Object.hasOwn(LEGACY_STATUSES, v) ? LEGACY_STATUSES[v] : v;
}

export const CLOSED_STATUSES: ReadonlySet<Status> = new Set(["done", "dropped"]);

export const TYPES = ["feature", "bug", "chore", "idea", "research"] as const;
export type TicketType = (typeof TYPES)[number];

// Priorities: 1 is the most urgent (P1 urgent, P2 important, P3 normal, P4 can wait).
// The scale used to be 0-3; db.ts shifts stored values once (settings key priority_scale).
export const PRIORITY_MIN = 1;
export const PRIORITY_MAX = 4;
export const DEFAULT_PRIORITY = 3;

/** Maps the old most urgent value 0 to 1 (older agents and scripts); anything else passes through. */
export function normalizePriority(v: unknown): unknown {
  return v === 0 ? 1 : v;
}

export const ACTIVITY_KINDS = [
  "created",
  "status",
  "note",
  "session",
  "decision",
  "commit",
  "handoff",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const PROJECT_KEY_RE = /^[A-Z][A-Z0-9]{1,15}$/;
const TICKET_KEY_RE = /^([A-Za-z][A-Za-z0-9]*)-0*(\d+)$/;

export function formatKey(projectKey: string, number: number): string {
  return `${projectKey}-${String(number).padStart(4, "0")}`;
}

export function parseKey(key: string): { projectKey: string; number: number } | null {
  const m = TICKET_KEY_RE.exec(key.trim());
  if (!m) return null;
  return { projectKey: m[1].toUpperCase(), number: Number(m[2]) };
}
