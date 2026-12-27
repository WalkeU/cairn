// Reminders and deadlines: badges for lists, the date fields, and the answers to an alert.
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import { useToast } from "../context/ToastContext";
import { store } from "../store";
import { REPEATS, isClosed, type Repeat, type Schedule, type Ticket } from "../types";
import { tint } from "../utils/color";
import { addDays, formatDay, localToday } from "../utils/dates";
import { t } from "../i18n";

export function BellIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 8.5a5 5 0 0 1 10 0c0 4 1.5 5 1.5 5h-13S5 12.5 5 8.5ZM8.3 16.5a2 2 0 0 0 3.4 0" />
    </svg>
  );
}

function FlagIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 17.5v-15M5 3.5h10l-2.5 3.5 2.5 3.5H5" />
    </svg>
  );
}

function Badge({ hot, title, children }: { hot: boolean; title: string; children: React.ReactNode }) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium leading-none ${hot ? "text-urgent" : "text-ink-700"}`}
      style={{ backgroundColor: hot ? tint("rgb(var(--urgent))", 13) : "rgb(var(--ink-100))" }}
    >
      {children}
    </span>
  );
}

const dueText = (tk: Ticket) => (tk.due_state ? t(`schedule.state_${tk.due_state}`) : formatDay(tk.due_on!));

/** The dates of an open ticket; nothing when it has none. */
export function ScheduleBadges({ ticket: tk }: { ticket: Ticket }) {
  if (isClosed(tk.status) || !(tk.remind_on || tk.due_on || tk.due_release)) return null;
  return (
    <>
      {tk.remind_on && (
        <Badge
          hot={tk.alerts.includes("reminder")}
          title={`${t("schedule.reminder")}: ${formatDay(tk.remind_on)}${tk.remind_repeat ? `, ${t(`schedule.repeat_${tk.remind_repeat}`)}` : ""}`}
        >
          <BellIcon />
          {formatDay(tk.remind_on)}
          {tk.remind_repeat && <span aria-hidden>↻</span>}
        </Badge>
      )}
      {tk.due_on && (
        <Badge hot={!!tk.due_state} title={`${t("schedule.deadline")}: ${formatDay(tk.due_on)}`}>
          <FlagIcon />
          {dueText(tk)}
        </Badge>
      )}
      {tk.due_release && (
        <Badge hot={false} title={t("schedule.beforeRelease")}>
          <FlagIcon />
          {t("schedule.releaseShort")}
        </Badge>
      )}
    </>
  );
}

/** Who asked for the dates: always the user, either here or through an agent. */
export function datesBy(tk: Ticket): string {
  return !tk.dates_by || tk.dates_by === "ui" ? t("schedule.byYou") : t("schedule.byAgent", { agent: tk.dates_by });
}

/** Why the ticket is in the alerts: "Reminder: Jan 3 · Deadline: tomorrow". */
export function alertReason(tk: Ticket): string {
  return [
    tk.alerts.includes("reminder") && `${t("schedule.reminder")}: ${formatDay(tk.remind_on!)}`,
    tk.alerts.includes("due") && `${t("schedule.deadline")}: ${dueText(tk)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function AlertActions({ ticket: tk, onAnswered }: { ticket: Ticket; onAnswered?: (t: Ticket) => void }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  async function answer(body: { action: "done" } | { action: "snooze"; until: string }) {
    setBusy(true);
    try {
      const d = await api<{ ticket: Ticket }>(`/api/tickets/${tk.key}/reminder`, { method: "POST", body });
      store.upsertTicket(d.ticket);
      onAnswered?.(d.ticket);
      showToast(
        body.action === "snooze"
          ? t("schedule.snoozed", { day: formatDay(body.until) })
          : d.ticket.remind_on
            ? t("schedule.doneNext", { day: formatDay(d.ticket.remind_on) })
            : t("schedule.doneToast")
      );
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t("errors.saveFailed"), "error");
    } finally {
      setBusy(false);
    }
  }
  const quiet = "rounded-md border border-ink-100 bg-surface px-2.5 py-1 text-xs font-medium text-ink-700 transition hover:border-ink-300 disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tk.alerts.includes("reminder") && (
        <button
          type="button"
          disabled={busy}
          onClick={() => answer({ action: "done" })}
          className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-on transition hover:bg-primary-hover disabled:opacity-50"
        >
          {t("schedule.done")}
        </button>
      )}
      <button type="button" disabled={busy} onClick={() => answer({ action: "snooze", until: addDays(localToday(), 1) })} className={quiet}>
        {t("schedule.snoozeTomorrow")}
      </button>
      <button type="button" disabled={busy} onClick={() => answer({ action: "snooze", until: addDays(localToday(), 7) })} className={quiet}>
        {t("schedule.snoozeWeek")}
      </button>
    </div>
  );
}

/**
 * A date input that reports only finished dates. While one is typed the browser sends every step (year
 * 0002, day 1 before 12), so with a delay it waits for a pause, for leaving the field or for closing.
 */
function DayInput({
  value,
  onChange,
  label,
  delay,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  label: string;
  delay: number;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const pending = useRef<{ day: string; timer: number } | null>(null);
  const report = useRef(onChange);
  report.current = onChange;
  const flush = useRef(() => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    window.clearTimeout(p.timer);
    report.current(p.day);
  });
  useEffect(() => setDraft(value ?? ""), [value]);
  useEffect(() => flush.current, []);
  function change(day: string) {
    setDraft(day);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
    if (day < "2000" || day === value) return;
    if (!delay) return onChange(day);
    pending.current = { day, timer: window.setTimeout(() => flush.current(), delay) };
  }
  return (
    <span className="relative flex min-w-0 flex-1 items-center">
      <input
        type="date"
        aria-label={label}
        value={draft}
        max="9999-12-31"
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          if (pending.current) flush.current();
          else setDraft(value ?? "");
        }}
        className="w-full min-w-0 rounded-lg border border-ink-100 bg-surface px-2.5 py-1.5 text-sm text-ink-900 outline-none focus:border-brand-400"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={`${label}: ${t("common.remove")}`}
          title={t("common.remove")}
          className="ml-1 shrink-0 rounded p-1 text-xs text-ink-500 hover:text-ink-900"
        >
          ✕
        </button>
      )}
    </span>
  );
}

/** saveDelay: for a form that saves every change at once, how long to wait while a date is typed (ms). */
export function ScheduleFields({
  value,
  onChange,
  saveDelay = 0,
}: {
  value: Schedule;
  onChange: (patch: Partial<Schedule>) => void;
  saveDelay?: number;
}) {
  const quick = (days: number, label: string) => (
    <button
      type="button"
      onClick={() => onChange({ remind_on: addDays(localToday(), days) })}
      className="rounded-full bg-ink-100 px-2.5 py-1 text-[11px] font-medium text-ink-700 transition hover:text-ink-950"
    >
      {label}
    </button>
  );
  const heading = "mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <span className={heading}>
          <BellIcon /> {t("schedule.reminder")}
        </span>
        <DayInput delay={saveDelay} label={t("schedule.reminder")} value={value.remind_on} onChange={(remind_on) => onChange({ remind_on })} />
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {value.remind_on ? (
            <select
              aria-label={t("schedule.repeat")}
              value={value.remind_repeat ?? ""}
              onChange={(e) => onChange({ remind_repeat: (e.target.value || null) as Repeat | null })}
              className="rounded-lg border border-ink-100 bg-surface px-2 py-1 text-xs text-ink-700 outline-none focus:border-brand-400"
            >
              <option value="">{t("schedule.once")}</option>
              {REPEATS.map((r) => (
                <option key={r} value={r}>
                  {t(`schedule.repeat_${r}`)}
                </option>
              ))}
            </select>
          ) : (
            <>
              {quick(1, t("schedule.tomorrow"))}
              {quick(7, t("schedule.inAWeek"))}
              {quick(30, t("schedule.inAMonth"))}
            </>
          )}
        </div>
      </div>
      <div>
        <span className={heading}>
          <FlagIcon /> {t("schedule.deadline")}
        </span>
        <DayInput delay={saveDelay} label={t("schedule.deadline")} value={value.due_on} onChange={(due_on) => onChange({ due_on })} />
        <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-ink-700">
          <input
            type="checkbox"
            checked={value.due_release}
            onChange={(e) => onChange({ due_release: e.target.checked })}
            className="h-4 w-4 accent-brand-600"
          />
          {t("schedule.beforeRelease")}
        </label>
      </div>
    </div>
  );
}
