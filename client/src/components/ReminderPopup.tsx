import { useEffect, useMemo, useState } from "react";
import { useStore } from "../store";
import type { Ticket } from "../types";
import { localToday } from "../utils/dates";
import { KeyBadge } from "./Badges";
import { AlertActions, BellIcon, alertReason, datesBy } from "./Schedule";
import { t } from "../i18n";

const CLOSED_KEY = "cairn-alerts-closed";

/** Ids of the alerts closed today; a new day or a new alert opens the popup again. */
function readClosed(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "null") as { day: string; ids: number[] } | null;
    return v?.day === localToday() && Array.isArray(v.ids) ? v.ids : [];
  } catch {
    return [];
  }
}

export function useAlerts() {
  const { tickets, version } = useStore();
  const alerts = useMemo(
    () =>
      tickets
        .filter((x) => x.alerts.length > 0)
        .sort((a, b) => (a.remind_on ?? a.due_on ?? "").localeCompare(b.remind_on ?? b.due_on ?? "") || a.priority - b.priority),
    [tickets]
  );
  const [closed, setClosed] = useState(readClosed);
  // Every refetch re-reads it, so an app left open notices the new day.
  useEffect(() => setClosed(readClosed()), [version]);
  return {
    alerts,
    open: alerts.some((a) => !closed.includes(a.id)),
    show: () => save([]),
    close: () => save(alerts.map((a) => a.id)),
  };
  function save(ids: number[]) {
    setClosed(ids);
    try {
      localStorage.setItem(CLOSED_KEY, JSON.stringify({ day: localToday(), ids }));
    } catch {
      /* storage blocked: closed until the next refetch */
    }
  }
}

/** What is due now, in the corner. It does not block the page and comes back every day until it is answered. */
export function ReminderPopup({ alerts, onClose, onOpen }: { alerts: Ticket[]; onClose: () => void; onOpen: (key: string) => void }) {
  return (
    <section
      role="region"
      aria-label={t("schedule.popupTitle")}
      className="fixed inset-x-3 bottom-3 z-20 flex max-h-[60vh] animate-rise-in flex-col rounded-2xl border border-ink-300 bg-surface shadow-panel sm:left-auto sm:right-5 sm:bottom-5 sm:w-96"
    >
      <header className="flex items-center gap-2 border-b border-ink-100 px-4 py-3">
        <BellIcon className="h-4 w-4 text-urgent" />
        <h2 className="text-sm font-semibold text-ink-950" role="status">
          {t("schedule.popupTitle")} ({alerts.length})
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("schedule.later")}
          title={t("schedule.later")}
          className="ml-auto rounded-full p-1 text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
        >
          ✕
        </button>
      </header>
      <ul className="divide-y divide-ink-100 overflow-y-auto">
        {alerts.map((a) => (
          <li key={a.id} className="px-4 py-3">
            <button type="button" onClick={() => onOpen(a.key)} className="group block w-full text-left">
              <KeyBadge k={a.key} color={a.project_color} />
              <span className="block text-sm font-semibold leading-snug text-ink-950 group-hover:underline">{a.title}</span>
            </button>
            <p className="mb-2 mt-0.5 text-xs text-ink-500">
              <span className="font-medium text-urgent">{alertReason(a)}</span> · {datesBy(a)}
            </p>
            <AlertActions ticket={a} />
          </li>
        ))}
      </ul>
    </section>
  );
}
