import { locale, t } from "../i18n";

/** Server timestamps are SQLite `datetime('now')`: UTC without a zone marker. */
export function parseUtc(iso: string): Date {
  return new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
}

export function formatDateTime(iso: string): string {
  return parseUtc(iso).toLocaleString(locale(), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "3 days ago", "yesterday", "2 hours ago"... in the current language. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return t("common.never");
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  const diffSec = (parseUtc(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diffSec);
  if (abs < 60) return t("common.justNow");
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), "day");
  if (abs < 86400 * 365) return rtf.format(Math.round(diffSec / (86400 * 30)), "month");
  return rtf.format(Math.round(diffSec / (86400 * 365)), "year");
}

export function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - parseUtc(iso).getTime()) / 86400000);
}
