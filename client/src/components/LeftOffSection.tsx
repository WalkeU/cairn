import { useState } from "react";
import type { Activity } from "../types";
import { formatDateTime, timeAgo } from "../utils/format";
import { KeyBadge } from "./Badges";
import { t } from "../i18n";

const SHOWN = 5;

/** What can be picked up again: the latest session comment of each unfinished ticket. */
export function LeftOffSection({
  items,
  color,
  onOpenTicket,
}: {
  items: Activity[];
  color: string;
  onOpenTicket: (key: string) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <section className="rounded-2xl border-2 bg-surface p-4" style={{ borderColor: `${color}55` }}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="font-display text-xl font-medium text-ink-950">{t("project.leftOff")}</h2>
        <span className="text-xs text-ink-500">{t("project.leftOffSubtitle")}</span>
      </div>
      {items.length === 0 && <p className="text-sm text-ink-500">{t("project.leftOffEmpty")}</p>}
      <ul className="divide-y divide-ink-100">
        {(all ? items : items.slice(0, SHOWN)).map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onOpenTicket(a.ticket_key!)}
              className="block w-full rounded-lg px-2 py-2.5 text-left transition hover:bg-ink-50"
            >
              <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
                <KeyBadge k={a.ticket_key!} color={a.project_color} />
                <span className="min-w-0 truncate text-sm font-medium text-ink-900">{a.ticket_title}</span>
                <span title={formatDateTime(a.created_at)}>
                  {timeAgo(a.created_at)}, {a.author}
                </span>
              </span>
              <span className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-700">
                {a.body}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!all && items.length > SHOWN && (
        <button onClick={() => setAll(true)} className="mt-2 px-2 text-xs font-medium text-ink-500 hover:text-ink-900">
          {t("project.leftOffAll", { count: items.length })}
        </button>
      )}
    </section>
  );
}
