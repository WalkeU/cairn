import { FormEvent, useRef, useState } from "react";
import { tint } from "../utils/color";
import { api, ApiError } from "../api/client";
import { store, useStore } from "../store";
import { DEFAULT_PRIORITY, PRIORITIES, STATUSES, TYPES, isClosed, type Schedule, type Status, type Ticket, type TicketType } from "../types";
import { useEscapeToClose } from "../hooks/useEscapeToClose";
import { ScheduleFields } from "./Schedule";
import { TagChip } from "./TagChip";
import { t } from "../i18n";

const NO_DATES: Schedule = { remind_on: null, remind_repeat: null, due_on: null, due_release: false };

const LAST_PROJECT = "cairn-last-project";

function readLast(): string {
  try {
    return localStorage.getItem(LAST_PROJECT) ?? "";
  } catch {
    return "";
  }
}

/**
 * Inline shorthand in the title: "p1".."p4" sets priority (the old "p0" means p1), "#name" adds an
 * existing tag, "bug"/"idea"... as a leading word sets the type.
 *   "bug p1 login timeout #auth" -> bug, P1, tag auth, title "login timeout"
 */
function parseQuick(raw: string, tagNames: Map<string, number>) {
  let priority: number | undefined;
  let type: TicketType | undefined;
  const tagIds: number[] = [];
  const words = raw.split(/\s+/).filter((w) => {
    const lw = w.toLowerCase();
    const pm = /^p([0-4])$/.exec(lw);
    if (pm) {
      priority = Math.max(1, Number(pm[1]));
      return false;
    }
    if (lw.startsWith("#") && tagNames.has(lw.slice(1))) {
      tagIds.push(tagNames.get(lw.slice(1))!);
      return false;
    }
    return true;
  });
  const first = words[0]?.toLowerCase().replace(/:$/, "");
  if (first && TYPES.some((ty) => ty.key === first) && words.length > 1) {
    type = first as TicketType;
    words.shift();
  }
  return { title: words.join(" "), priority, type, tagIds };
}

export function NewTicketModal({
  defaultProject,
  defaultStatus = "todo",
  onClose,
  onCreated,
}: {
  defaultProject?: string;
  defaultStatus?: Status;
  onClose: () => void;
  onCreated: (t: Ticket) => void;
}) {
  useEscapeToClose(onClose);
  const { projects, tags: allTags, settings } = useStore();
  const tags = settings.tags_enabled ? allTags : [];
  const active = projects.filter((p) => !p.archived);
  const [project, setProject] = useState(
    () => defaultProject || (active.some((p) => p.key === readLast()) ? readLast() : active[0]?.key) || ""
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<Status>(defaultStatus);
  const [priority, setPriority] = useState(DEFAULT_PRIORITY);
  const [type, setType] = useState<TicketType>("feature");
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [dates, setDates] = useState<Schedule>(NO_DATES);
  const [another, setAnother] = useState(false);
  const [lastCreated, setLastCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const tagNames = new Map(tags.map((tag) => [tag.name.toLowerCase(), tag.id]));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = parseQuick(title.trim(), tagNames);
    if (!q.title) return setError(t("ticket.titleRequired"));
    if (!project) return setError(t("ticket.createProjectFirst"));
    setSubmitting(true);
    setError(null);
    try {
      const d = await api<{ ticket: Ticket }>("/api/tickets", {
        method: "POST",
        body: {
          project,
          title: q.title,
          description: description.trim() || null,
          status,
          priority: q.priority ?? priority,
          type: q.type ?? type,
          ...(isClosed(status) ? {} : { ...dates, remind_repeat: dates.remind_on ? dates.remind_repeat : null }),
          tag_ids: [...new Set([...tagIds, ...q.tagIds])],
        },
      });
      try {
        localStorage.setItem(LAST_PROJECT, project);
      } catch {
        /* per-viewer convenience only */
      }
      store.upsertTicket(d.ticket);
      if (another) {
        setLastCreated(`${d.ticket.key} ${d.ticket.title}`);
        setTitle("");
        setDescription("");
        setDates(NO_DATES);
        titleRef.current?.focus();
      } else {
        onCreated(d.ticket);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("ticket.createFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  const label = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-500";

  return (
    <>
      <div className="fixed inset-0 z-50 bg-night/25 animate-fade-in" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh] pointer-events-none">
        <form
          onSubmit={submit}
          className="pointer-events-auto max-h-[85vh] w-full max-w-lg animate-rise-in overflow-y-auto rounded-2xl border border-ink-100 bg-surface p-5 shadow-panel"
        >
          <div className="mb-4 flex items-center gap-2">
            <h2 className="font-display text-xl font-medium text-ink-950">{t("ticket.newTicket")}</h2>
            <select
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className="ml-auto rounded-lg border border-ink-100 bg-ink-50 px-2.5 py-1.5 font-mono text-xs font-semibold outline-none focus:border-brand-400"
            >
              {active.length === 0 && <option value="">{t("ticket.noProject")}</option>}
              {active.map((p) => (
                <option key={p.id} value={p.key}>
                  {p.key} · {p.name}
                </option>
              ))}
            </select>
          </div>

          <input
            ref={titleRef}
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="bug p1 login timeout #auth"
            className="mb-1 w-full rounded-lg border border-ink-100 bg-ink-50/60 px-3.5 py-2.5 text-sm outline-none transition focus:border-brand-400 focus:bg-surface focus:ring-2 focus:ring-brand-100"
          />
          <p className="mb-3.5 text-[11px] text-ink-500">
            {t("ticket.quickShorthand")} <code>p1</code>-<code>p4</code> {t("ticket.quickPriority")},{" "}
            <code>#{t("ticket.quickTag")}</code>, {t("ticket.quickFirstWord")} <code>bug</code>/<code>idea</code>/
            <code>chore</code>/<code>research</code>.
          </p>

          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder={t("ticket.descriptionOptional")}
            className="mb-4 w-full resize-y rounded-lg border border-ink-100 bg-ink-50/60 px-3.5 py-2.5 text-sm outline-none transition focus:border-brand-400 focus:bg-surface focus:ring-2 focus:ring-brand-100"
          />

          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <div>
              <span className={label}>{t("ticket.priority")}</span>
              <div className="flex gap-1">
                {PRIORITIES.map((p) => (
                  <button
                    type="button"
                    key={p.value}
                    onClick={() => setPriority(p.value)}
                    title={p.hint}
                    className="flex-1 rounded-lg border py-1.5 font-mono text-xs font-bold"
                    style={{
                      borderColor: priority === p.value ? p.color : "rgb(var(--ink-100))",
                      backgroundColor: priority === p.value ? p.color : "transparent",
                      color: priority === p.value ? "rgb(var(--on-accent))" : p.color,
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className={label}>{t("ticket.type")}</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as TicketType)}
                className="w-full rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-400"
              >
                {TYPES.map((ty) => (
                  <option key={ty.key} value={ty.key}>
                    {ty.glyph} {ty.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mb-4">
            <span className={label}>{t("ticket.destination")}</span>
            <div className="flex flex-wrap gap-1.5">
              {STATUSES.filter((s) => s.key !== "dropped").map((s) => (
                <button
                  type="button"
                  key={s.key}
                  onClick={() => setStatus(s.key)}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium"
                  style={{
                    borderColor: status === s.key ? s.accent : "rgb(var(--ink-100))",
                    backgroundColor: status === s.key ? tint(s.accent, 13) : "transparent",
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.accent }} />
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {!isClosed(status) && (
            <div className="mb-4">
              <ScheduleFields value={dates} onChange={(patch) => setDates((d) => ({ ...d, ...patch }))} />
            </div>
          )}

          {tags.length > 0 && (
            <div className="mb-4">
              <span className={label}>{t("ticket.tags")}</span>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <button
                    type="button"
                    key={tag.id}
                    onClick={() =>
                      setTagIds((prev) => (prev.includes(tag.id) ? prev.filter((x) => x !== tag.id) : [...prev, tag.id]))
                    }
                  >
                    <TagChip tag={tag} active={tagIds.includes(tag.id)} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <div className="mb-3 rounded-lg bg-urgent/10 px-3 py-2 text-sm text-urgent">{error}</div>}
          {lastCreated && (
            <p role="status" className="mb-3 truncate rounded-lg bg-brand-100 px-3 py-2 text-xs font-medium text-ink-950">
              {t("ticket.lastCreated", { ticket: lastCreated })}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <label className="mr-auto flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-700">
              <input
                type="checkbox"
                checked={another}
                onChange={(e) => setAnother(e.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              {t("ticket.createAnother")}
            </label>
            <button type="button" onClick={onClose} className="rounded-lg px-3.5 py-2 text-sm font-medium text-ink-500 hover:text-ink-900">
              {lastCreated ? t("ticket.done") : t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-on transition hover:bg-primary-hover disabled:opacity-60"
            >
              {t("common.create")}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
