import { FormEvent, useEffect, useRef, useState } from "react";
import { tint } from "../utils/color";
import { copyText } from "../utils/clipboard";
import { api, ApiError } from "../api/client";
import { refresh, store, useStore } from "../store";
import {
  PRIORITIES,
  STATUSES,
  STATUS_BY_KEY,
  TAG_COLORS,
  TYPES,
  isClosed,
  type Activity,
  type ActivityKind,
  type Status,
  type Ticket,
} from "../types";
import { formatDay } from "../utils/dates";
import { formatDateTime, timeAgo } from "../utils/format";
import { t } from "../i18n";
import { useEscapeToClose } from "../hooks/useEscapeToClose";
import { useUnsavedGuard } from "../hooks/useUnsavedGuard";
import { useToast } from "../context/ToastContext";
import { ActivityList } from "./ActivityList";
import { KeyBadge, StatusDot, TypeBadge } from "./Badges";
import { ConfirmDialog } from "./ConfirmDialog";
import { AlertActions, BellIcon, ScheduleFields, alertReason, datesBy } from "./Schedule";
import { TagChip } from "./TagChip";

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-500">{children}</span>
);

type LogKind = Exclude<ActivityKind, "created" | "status" | "handoff">;
const LOG_KINDS: LogKind[] = ["note", "decision", "session", "commit"];

export function TicketPanel({
  ticketKey,
  onClose,
  onOpenTicket,
}: {
  ticketKey: string;
  onClose: () => void;
  onOpenTicket: (key: string) => void;
}) {
  const { tags: allTags, projects, version, settings } = useStore();
  const { showToast } = useToast();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [leftOff, setLeftOff] = useState<Activity | null>(null);
  const [subtasks, setSubtasks] = useState<Ticket[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [logText, setLogText] = useState("");
  const [logKind, setLogKind] = useState<LogKind>("note");
  const [commit, setCommit] = useState("");
  const [subTitle, setSubTitle] = useState("");
  const [newTag, setNewTag] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLTextAreaElement>(null);

  const descriptionDirty = !!ticket && description.trim() !== (ticket.description ?? "").trim();
  const dirty = descriptionDirty || logText.trim() !== "";
  const { guard, confirming, dialog } = useUnsavedGuard(dirty);
  const requestClose = () => guard(onClose);
  useEscapeToClose(confirming || confirmDelete ? () => {} : requestClose);

  async function load(resetForm: boolean) {
    try {
      const d = await api<{ ticket: Ticket; left_off: Activity | null; activity: Activity[]; subtasks: Ticket[] }>(
        `/api/tickets/${encodeURIComponent(ticketKey)}`
      );
      setTicket(d.ticket);
      setLeftOff(d.left_off);
      setActivity(d.activity);
      setSubtasks(d.subtasks);
      setNotFound(false);
      if (resetForm) {
        setTitle(d.ticket.title);
        setDescription(d.ticket.description ?? "");
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
    }
  }

  useEffect(() => {
    setTicket(null);
    load(true);
  }, [ticketKey]);

  // Follow background refreshes (e.g. Claude logging via MCP) without
  // clobbering what is being typed.
  useEffect(() => {
    if (ticket) load(false);
  }, [version]);

  useEffect(() => {
    const el = titleRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [title, ticket?.id]);

  async function patch(body: Record<string, unknown>) {
    if (!ticket) return;
    setSaving(true);
    try {
      const d = await api<{ ticket: Ticket }>(`/api/tickets/${ticket.key}`, { method: "PATCH", body });
      setTicket(d.ticket);
      store.upsertTicket(d.ticket);
      if (["status", "remind_on", "remind_repeat", "due_on", "due_release"].some((k) => k in body)) load(false);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t("errors.saveFailed"), "error");
    } finally {
      setSaving(false);
    }
  }

  async function submitLog(e: FormEvent) {
    e.preventDefault();
    if (!ticket || !logText.trim()) return;
    await api(`/api/tickets/${ticket.key}/activity`, {
      method: "POST",
      body: { kind: logKind, body: logText.trim(), commit: commit.trim() || undefined },
    });
    setLogText("");
    setCommit("");
    load(false);
    refresh();
  }

  async function addSubtask(e: FormEvent) {
    e.preventDefault();
    if (!ticket || !subTitle.trim()) return;
    const d = await api<{ ticket: Ticket }>("/api/tickets", {
      method: "POST",
      body: { project: ticket.project_key, title: subTitle.trim(), parent: ticket.key, status: "todo" },
    });
    store.upsertTicket(d.ticket);
    setSubTitle("");
    load(false);
  }

  async function createTag(e: FormEvent) {
    e.preventDefault();
    if (!ticket || !newTag.trim()) return;
    try {
      const d = await api<{ tag: { id: number; name: string; color: string } }>("/api/tags", {
        method: "POST",
        body: { name: newTag.trim(), color: TAG_COLORS[allTags.length % TAG_COLORS.length] },
      });
      store.addTag(d.tag);
      setNewTag("");
      patch({ tag_ids: [...ticket.tags.map((x) => x.id), d.tag.id] });
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t("ticket.tagCreateFailed"), "error");
    }
  }

  async function doDelete() {
    if (!ticket) return;
    await api(`/api/tickets/${ticket.key}`, { method: "DELETE" });
    store.removeTicket(ticket.id);
    showToast(t("ticket.deleted", { key: ticket.key }));
    onClose();
  }

  async function moveTo(projectKey: string) {
    if (!ticket || projectKey === ticket.project_key) return;
    const oldKey = ticket.key;
    setSaving(true);
    try {
      const d = await api<{ ticket: Ticket }>(`/api/tickets/${ticket.key}/move`, {
        method: "POST",
        body: { project: projectKey },
      });
      showToast(t("ticket.moved", { from: oldKey, to: d.ticket.key }));
      // Subtasks got new keys too: reload everything, then follow the new key.
      refresh();
      onOpenTicket(d.ticket.key);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t("ticket.moveFailed"), "error");
    } finally {
      setSaving(false);
    }
  }

  function setStatus(s: Status) {
    patch({ status: s });
  }

  const shell = (content: React.ReactNode) => (
    <>
      <div className="fixed inset-0 z-30 bg-night/20 animate-fade-in" onClick={requestClose} />
      <aside className="fixed right-0 top-0 z-40 flex h-full w-full max-w-xl animate-panel-in flex-col border-l border-ink-100 bg-ink-50 shadow-panel">
        {content}
      </aside>
      {dialog}
    </>
  );

  if (notFound) {
    return shell(
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-ink-700">{t("ticket.notFound", { key: ticketKey })}</p>
        <button onClick={onClose} className="text-sm font-medium text-brand-600">
          {t("common.close")}
        </button>
      </div>
    );
  }
  if (!ticket) {
    return shell(<div className="flex flex-1 items-center justify-center text-sm text-ink-500">{t("common.loading")}</div>);
  }

  const logEntries = activity;

  return shell(
    <>
      <div className="border-b border-ink-100 bg-surface px-5 py-4">
        <div className="mb-1 flex items-center gap-2">
          <KeyBadge k={ticket.key} color={ticket.project_color} className="text-xs" />
          <span className="truncate text-xs text-ink-500">{ticket.project_name}</span>
          <span className="ml-auto text-[11px] text-ink-500">{saving ? t("common.saving") : ""}</span>
          <button
            onClick={() =>
              copyText(ticket.key).then((ok) =>
                ok ? showToast(t("ticket.copiedKey", { key: ticket.key })) : showToast(t("ticket.copyFailed"), "error")
              )
            }
            title={t("ticket.copyKey")}
            className="rounded-md px-1.5 py-0.5 text-xs text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
          >
            ⧉
          </button>
          <button
            onClick={requestClose}
            className="rounded-full p-1 text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
            aria-label={t("common.close")}
          >
            ✕
          </button>
        </div>
        {ticket.parent_key && (
          <button
            onClick={() => guard(() => onOpenTicket(ticket.parent_key!))}
            className="mb-0.5 block max-w-full truncate text-left text-xs font-medium text-ink-500 hover:text-ink-900"
          >
            ↳ {ticket.parent_key} {ticket.parent_title}
          </button>
        )}
        <textarea
          ref={titleRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            const next = title.trim();
            if (!next) return setTitle(ticket.title);
            if (next !== ticket.title) patch({ title: next });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLTextAreaElement).blur();
            }
          }}
          rows={1}
          className="w-full resize-none overflow-hidden break-words rounded-md border border-transparent bg-transparent text-lg font-semibold leading-snug text-ink-950 outline-none transition hover:border-ink-100 focus:border-brand-400 focus:bg-ink-50 focus:px-2 focus:py-1"
        />
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {ticket.alerts.length > 0 && (
          <section className="rounded-xl border-2 border-urgent/40 bg-surface p-3">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-urgent">
              <BellIcon className="h-4 w-4" />
              {alertReason(ticket)}
            </p>
            <AlertActions
              ticket={ticket}
              onAnswered={(tk) => {
                setTicket(tk);
                load(false);
              }}
            />
          </section>
        )}

        {leftOff && !isClosed(ticket.status) && (
          <section className="rounded-xl border-2 bg-surface p-3" style={{ borderColor: `${ticket.project_color}55` }}>
            <div className="mb-1.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
              <h3 className="text-sm font-semibold text-ink-950">{t("ticket.leftOff")}</h3>
              <span title={formatDateTime(leftOff.created_at)}>
                {timeAgo(leftOff.created_at)}, {leftOff.author}
              </span>
              <button
                type="button"
                onClick={() => {
                  setLogKind("session");
                  logRef.current?.focus();
                }}
                className="ml-auto font-medium hover:text-ink-900"
              >
                {t("ticket.leftOffNew")}
              </button>
            </div>
            <p className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-900">
              {leftOff.body}
            </p>
          </section>
        )}

        <section>
          <Label>{t("ticket.status")}</Label>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => {
              const active = ticket.status === s.key;
              return (
                <button
                  key={s.key}
                  onClick={() => setStatus(s.key)}
                  title={s.hint}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition"
                  style={{
                    borderColor: active ? s.accent : "rgb(var(--ink-100))",
                    backgroundColor: active ? tint(s.accent, 13) : "rgb(var(--surface))",
                    color: active ? "rgb(var(--ink-950))" : "rgb(var(--ink-700))",
                  }}
                >
                  <StatusDot status={s.key} />
                  {s.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label>{t("ticket.priority")}</Label>
            <div className="flex gap-1">
              {PRIORITIES.map((p) => {
                const active = ticket.priority === p.value;
                return (
                  <button
                    key={p.value}
                    onClick={() => patch({ priority: p.value })}
                    title={p.hint}
                    className="flex-1 rounded-lg border py-1.5 font-mono text-xs font-bold transition"
                    style={{
                      borderColor: active ? p.color : "rgb(var(--ink-100))",
                      backgroundColor: active ? p.color : "rgb(var(--surface))",
                      color: active ? "rgb(var(--on-accent))" : p.color,
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <Label>{t("ticket.type")}</Label>
            <select
              value={ticket.type}
              onChange={(e) => patch({ type: e.target.value })}
              className="w-full rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-400"
            >
              {TYPES.map((ty) => (
                <option key={ty.key} value={ty.key}>
                  {ty.glyph} {ty.label}
                </option>
              ))}
            </select>
          </div>
        </section>

        {!isClosed(ticket.status) && (
          <section>
            <ScheduleFields value={ticket} onChange={patch} saveDelay={800} />
            {(ticket.remind_on || ticket.due_on || ticket.due_release) && (
              <p className="mt-1.5 text-[11px] text-ink-500">
                {datesBy(ticket)}
                {ticket.snoozed_until && ` · ${t("schedule.snoozedUntil", { day: formatDay(ticket.snoozed_until) })}`}
              </p>
            )}
          </section>
        )}

        <section>
          <Label>{t("common.project")}</Label>
          <select
            value={ticket.project_key}
            onChange={(e) => guard(() => moveTo(e.target.value))}
            disabled={saving}
            className="w-full rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-400"
          >
            {projects
              .filter((p) => !p.archived || p.id === ticket.project_id)
              .map((p) => (
                <option key={p.id} value={p.key}>
                  {p.key} · {p.name}
                </option>
              ))}
          </select>
          <p className="mt-1 text-[11px] text-ink-500">
            {t("ticket.moveHint", { key: ticket.key })}
            {ticket.parent_id
              ? ` ${t("ticket.moveHintSubtask")}`
              : ticket.subtask_count > 0
                ? ` ${t("ticket.moveHintSubtasks")}`
                : ""}
          </p>
        </section>

        {settings.tags_enabled && (
        <section>
          <Label>{t("ticket.tags")}</Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {allTags.map((tag) => {
              const on = ticket.tags.some((x) => x.id === tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() =>
                    patch({
                      tag_ids: on
                        ? ticket.tags.filter((x) => x.id !== tag.id).map((x) => x.id)
                        : [...ticket.tags.map((x) => x.id), tag.id],
                    })
                  }
                >
                  <TagChip tag={tag} active={on} />
                </button>
              );
            })}
            <form onSubmit={createTag}>
              <input
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder={t("ticket.newTag")}
                className="w-28 rounded-full border border-dashed border-ink-300 bg-transparent px-2.5 py-1 text-[11px] outline-none focus:border-brand-400"
              />
            </form>
          </div>
        </section>
        )}

        <section>
          <Label>{t("ticket.description")}</Label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={Math.min(14, Math.max(4, description.split("\n").length + 1))}
            placeholder={t("ticket.descriptionPlaceholder")}
            className="w-full resize-y rounded-lg border border-ink-100 bg-surface px-3 py-2 font-mono text-[13px] leading-relaxed text-ink-900 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          />
          <div className="mt-1.5 flex justify-end">
            <button
              onClick={() => patch({ description: description.trim() || null })}
              disabled={!descriptionDirty}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-on transition hover:bg-primary-hover disabled:opacity-40"
            >
              {t("ticket.saveDescription")}
            </button>
          </div>
        </section>

        {!ticket.parent_id && (
          <section>
            <Label>
              {t("ticket.subtasks")}
              {subtasks.length > 0 &&
                ` · ${subtasks.filter((s) => isClosed(s.status)).length}/${subtasks.length}`}
            </Label>
            <div className="space-y-0.5">
              {subtasks.map((s) => (
                <button
                  key={s.id}
                  onClick={() => guard(() => onOpenTicket(s.key))}
                  className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-ink-100/60"
                >
                  <StatusDot status={s.status} />
                  <span className="shrink-0 font-mono text-[11px] text-ink-500">{s.key}</span>
                  <TypeBadge type={s.type} />
                  <span
                    className={`min-w-0 flex-1 truncate text-sm ${
                      isClosed(s.status) ? "text-ink-500 line-through" : "text-ink-900"
                    }`}
                  >
                    {s.title}
                  </span>
                  <span className="text-[11px] text-ink-500">{STATUS_BY_KEY[s.status].label}</span>
                </button>
              ))}
            </div>
            <form onSubmit={addSubtask} className="mt-1.5">
              <input
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
                placeholder={t("ticket.addSubtask")}
                className="w-full rounded-lg border border-dashed border-ink-300 bg-transparent px-3 py-1.5 text-sm outline-none focus:border-brand-400 focus:bg-surface"
              />
            </form>
          </section>
        )}

        <section>
          <Label>{t("ticket.log")}</Label>
          <form onSubmit={submitLog} className="mb-4 rounded-xl border border-ink-100 bg-surface p-2.5">
            <textarea
              ref={logRef}
              value={logText}
              onChange={(e) => setLogText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submitLog(e as unknown as FormEvent);
              }}
              rows={2}
              placeholder={t("ticket.logPlaceholder")}
              className="w-full resize-y bg-transparent text-sm text-ink-900 outline-none"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {LOG_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setLogKind(k)}
                  className="rounded-full px-2.5 py-1 text-[11px] font-medium transition"
                  style={{
                    backgroundColor: logKind === k ? "rgb(var(--night))" : "rgb(var(--ink-100))",
                    color: logKind === k ? "rgb(var(--on-accent))" : "rgb(var(--ink-700))",
                  }}
                >
                  {t(`common.activity_${k}`)}
                </button>
              ))}
              {logKind === "commit" && (
                <input
                  value={commit}
                  onChange={(e) => setCommit(e.target.value)}
                  placeholder="sha"
                  className="w-24 rounded-md border border-ink-100 bg-ink-50 px-2 py-0.5 font-mono text-[11px] outline-none"
                />
              )}
              <button
                type="submit"
                disabled={!logText.trim()}
                className="ml-auto rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-on transition hover:bg-primary-hover disabled:opacity-40"
              >
                {t("ticket.logSubmit")}
              </button>
            </div>
          </form>
          <ActivityList items={logEntries} showTarget={false} />
        </section>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-ink-100 bg-surface px-5 py-3 text-[11px] text-ink-500">
        <span>
          {t("ticket.createdAt", { date: formatDateTime(ticket.created_at) })}
          {ticket.started_at && ` · ${t("ticket.startedAt", { date: formatDateTime(ticket.started_at) })}`}
          {ticket.done_at && ` · ${t("ticket.closedAt", { date: formatDateTime(ticket.done_at) })}`}
        </span>
        <button onClick={() => setConfirmDelete(true)} className="font-medium hover:text-urgent">
          {t("common.delete")}
        </button>
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title={t("ticket.deleteTitle", { key: ticket.key })}
          message={t("ticket.deleteMessage")}
          confirmLabel={t("common.delete")}
          danger
          onConfirm={doDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}
