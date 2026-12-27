// Reminders and deadlines: pure date rules. Days are "YYYY-MM-DD" in the time zone of the settings.
// The server works out what is due, so the UI and the agents always say the same.

export const REPEATS = ["daily", "weekly", "monthly"] as const;
export type Repeat = (typeof REPEATS)[number];

/** The dates stored on a ticket. */
export interface Schedule {
  /** To be finished by this day. */
  due_on: string | null;
  /** To be finished before the project's next release. */
  due_release: boolean;
  /** Look at it again on this day. */
  remind_on: string | null;
  remind_repeat: Repeat | null;
}
export type SchedulePatch = Partial<Schedule>;

export type DueState = "soon" | "today" | "overdue";
export type Alert = "reminder" | "due";

export interface Clock {
  /** The calendar day. */
  today: string;
  /** The day whose alerts are already out: yesterday until the hour set in the settings. */
  alertDay: string;
}

export function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return s >= "2000" && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isTimeZone(s: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: s });
    return true;
  } catch {
    return false;
  }
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** timeZone "" = the server's own. */
export function clockAt(now: Date, timeZone: string, fromHour: number): Clock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  return { today, alertDay: Number(parts.hour) >= fromHour ? today : addDays(today, -1) };
}

/** The first occurrence after `after`. Monthly counts from the anchor, so the 31st stays the last day of short months. */
export function nextOccurrence(anchor: string, repeat: Repeat, after: string): string {
  if (repeat !== "monthly") {
    const step = repeat === "daily" ? 1 : 7;
    const diff = Math.round((Date.parse(after) - Date.parse(anchor)) / 86400000);
    return addDays(anchor, Math.max(0, Math.floor(diff / step) + 1) * step);
  }
  const [y, m, d] = anchor.split("-").map(Number);
  const [ay, am] = after.split("-").map(Number);
  for (let i = Math.max(0, (ay - y) * 12 + (am - m)); ; i++) {
    const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate();
    const day = new Date(Date.UTC(y, m - 1 + i, Math.min(d, last))).toISOString().slice(0, 10);
    if (day > after) return day;
  }
}

/** What to show and what to speak up about. Closed tickets never alert; a deadline speaks up from the day before. */
export function evaluate(
  t: Pick<Schedule, "due_on" | "remind_on"> & { snoozed_until: string | null },
  closed: boolean,
  clock: Clock
): { due_state: DueState | null; alerts: Alert[] } {
  if (closed) return { due_state: null, alerts: [] };
  const { today, alertDay } = clock;
  const due_state = !t.due_on
    ? null
    : t.due_on < today
      ? "overdue"
      : t.due_on === today
        ? "today"
        : t.due_on === addDays(today, 1)
          ? "soon"
          : null;
  const alerts: Alert[] = [];
  if (!t.snoozed_until || t.snoozed_until <= alertDay) {
    if (t.remind_on && t.remind_on <= alertDay) alerts.push("reminder");
    if (t.due_on && t.due_on <= addDays(alertDay, 1)) alerts.push("due");
  }
  return { due_state, alerts };
}

/** "reminder 2027-01-03 (weekly), due 2027-01-05 (overdue), due before the next release" */
export function describe(t: Schedule & { due_state?: DueState | null }): string {
  const parts: string[] = [];
  if (t.remind_on) parts.push(`reminder ${t.remind_on}${t.remind_repeat ? ` (${t.remind_repeat})` : ""}`);
  if (t.due_on) {
    const state = t.due_state === "soon" ? "tomorrow" : t.due_state;
    parts.push(`due ${t.due_on}${state ? ` (${state})` : ""}`);
  }
  if (t.due_release) parts.push("due before the next release");
  return parts.join(", ");
}
