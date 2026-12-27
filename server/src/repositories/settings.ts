import { db } from "../db";
import { clockAt, isTimeZone, type Clock } from "../schedule";

/**
 * Board column width: "fit" squeezes every column onto the screen, "auto" gives
 * each column a comfortable fixed width and scrolls horizontally, a number shows
 * exactly that many columns per screen width.
 */
export type BoardColumns = "fit" | "auto" | 2 | 3 | 4 | 5 | 6;

export function parseBoardColumns(value: string): BoardColumns | undefined {
  if (value === "fit" || value === "auto") return value;
  const n = Number(value);
  if (Number.isInteger(n) && n >= 2 && n <= 6) return n as BoardColumns;
  return undefined;
}

/** App-wide settings. Stored as key/value rows; unknown or missing keys fall back to the defaults. */
export interface Settings {
  /** Done tickets leave the board for the archive after this many days. */
  done_archive_days: number;
  /** Tags on tickets. Off by default: they piled up and cluttered the board. */
  tags_enabled: boolean;
  /** How wide the board columns are (see BoardColumns). */
  board_columns: BoardColumns;
  /** Reminders and deadlines speak up from this hour of their day (0-23). */
  reminder_hour: number;
  /** IANA time zone the days are counted in. "" = the server's own, until the first browser reports its zone. */
  time_zone: string;
}

export const DEFAULT_SETTINGS: Settings = {
  done_archive_days: 30,
  tags_enabled: false,
  board_columns: "auto",
  reminder_hour: 8,
  time_zone: "",
};

export const settingsRepo = {
  get(): Settings {
    const rows = db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[];
    const out: Settings = { ...DEFAULT_SETTINGS };
    for (const r of rows) {
      if (r.key === "done_archive_days") {
        const n = Number(r.value);
        if (Number.isInteger(n) && n >= 1 && n <= 365) out.done_archive_days = n;
      } else if (r.key === "tags_enabled") {
        out.tags_enabled = r.value === "true";
      } else if (r.key === "board_columns") {
        out.board_columns = parseBoardColumns(r.value) ?? DEFAULT_SETTINGS.board_columns;
      } else if (r.key === "reminder_hour") {
        const n = Number(r.value);
        if (Number.isInteger(n) && n >= 0 && n <= 23) out.reminder_hour = n;
      } else if (r.key === "time_zone") {
        if (isTimeZone(r.value)) out.time_zone = r.value;
      }
    }
    return out;
  },

  /** Today, in the time zone and with the hour of the settings. */
  clock(now = new Date()): Clock {
    const s = this.get();
    return clockAt(now, s.time_zone, s.reminder_hour);
  },

  update(patch: Partial<Settings>): Settings {
    const stmt = db.prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    );
    db.transaction(() => {
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) stmt.run(k, String(v));
      }
    })();
    return this.get();
  },
};
