import { locale } from "../i18n";

// Reminder and deadline days: "YYYY-MM-DD", without a time zone.

export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "Jan 3", with the year when it is not the current one. */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(locale(), {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: day.slice(0, 4) === localToday().slice(0, 4) ? undefined : "numeric",
  });
}
