import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { refresh, store, useStore } from "../store";
import { useUi } from "../context/UiContext";
import { STATUS_BY_KEY, type ProjectStatus, type Status, type Ticket } from "../types";
import { HandoffSection } from "../components/HandoffSection";
import { LeftOffSection } from "../components/LeftOffSection";
import { ActivityList } from "../components/ActivityList";
import { StatusDot } from "../components/Badges";
import { TicketRow } from "../components/TicketCard";
import { ProjectModal } from "../components/ProjectModal";
import { t } from "../i18n";

function Section({
  status,
  title,
  tickets,
  onOpen,
  extra,
}: {
  status: Status;
  title?: string;
  tickets: Ticket[];
  onOpen: (k: string) => void;
  extra?: React.ReactNode;
}) {
  if (tickets.length === 0 && !extra) return null;
  const def = STATUS_BY_KEY[status];
  return (
    <section>
      <h3 className="mb-1 flex items-center gap-2 px-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
        <StatusDot status={status} />
        {title ?? def.label}
        <span className="font-normal normal-case tracking-normal">· {def.hint}</span>
      </h3>
      <div className="rounded-xl border border-ink-100 bg-surface p-1">
        {tickets.map((tk) => (
          <TicketRow key={tk.id} ticket={tk} onOpen={() => onOpen(tk.key)} showProject={false} />
        ))}
        {extra}
      </div>
    </section>
  );
}

export default function ProjectPage() {
  const { key = "" } = useParams();
  const navigate = useNavigate();
  const { version } = useStore();
  const { openTicket, newTicket } = useUi();
  const [data, setData] = useState<ProjectStatus | null>(null);
  const [missing, setMissing] = useState(false);
  const [note, setNote] = useState("");
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    api<ProjectStatus>(`/api/projects/${encodeURIComponent(key)}/status`)
      .then((d) => {
        setData(d);
        setMissing(false);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
      });
  }, [key, version]);

  if (missing) {
    return (
      <div className="py-20 text-center text-sm text-ink-500">
        {t("project.notFound", { key })}{" "}
        <Link to="/overview" className="font-medium text-brand-600">
          {t("common.back")}
        </Link>
      </div>
    );
  }
  if (!data) return <div className="py-20 text-center text-sm text-ink-500">{t("common.loading")}</div>;

  const p = data.project;

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    await api(`/api/projects/${p.key}/activity`, { method: "POST", body: { kind: "note", body: note.trim() } });
    setNote("");
    refresh();
  }

  async function toggleArchive() {
    const d = await api<{ project: typeof p }>(`/api/projects/${p.key}`, {
      method: "PATCH",
      body: { archived: !p.archived },
    });
    store.upsertProject(d.project);
    refresh();
  }

  return (
    <main className="mx-auto w-full max-w-[1300px] flex-1 px-3 py-6 sm:px-6">
      <header className="mb-6 flex flex-wrap items-start gap-3">
        <span className="mt-2 h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: p.color }} />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-xs font-semibold" style={{ color: p.color }}>
            {p.key} · {t("project.nextTicket", { key: `${p.key}-${String(p.next_number).padStart(4, "0")}` })}
            {p.archived && ` · ${t("project.archived")}`}
          </p>
          <h1 className="font-display text-3xl font-medium text-ink-950">{p.name}</h1>
          {p.description && <p className="mt-1 max-w-2xl text-sm text-ink-500">{p.description}</p>}
          {p.is_general ? (
            <p className="mt-1 text-[11px] text-ink-500">
              {t("project.generalHintBefore")} <code className="font-mono">"*"</code>
              {t("project.generalHintAfter")}
            </p>
          ) : p.remotes.length > 0 ? (
            <p className="mt-1 font-mono text-[11px] text-ink-500">{p.remotes.join(" · ")}</p>
          ) : (
            <p className="mt-1 text-[11px] text-ink-500">{t("project.noRemote")}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/board?p=${p.key}`}
            className="rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm font-medium text-ink-700 transition hover:border-ink-300"
          >
            {t("project.board")}
          </Link>
          <button
            onClick={() => setSettings(true)}
            className="rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm font-medium text-ink-700 transition hover:border-ink-300"
          >
            {t("project.settings")}
          </button>
          {!p.is_general && (
            <button
              onClick={toggleArchive}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-ink-500 transition hover:text-ink-900"
            >
              {p.archived ? t("project.restore") : t("project.archive")}
            </button>
          )}
          <button
            onClick={() => newTicket({ project: p.key })}
            className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-on transition hover:bg-primary-hover"
          >
            {t("project.newTicketHere")}
          </button>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <HandoffSection key={p.key} project={p} note={data.handoff} />
          <LeftOffSection key={`left-off-${p.key}`} items={data.left_off} color={p.color} onOpenTicket={openTicket} />

          {data.before_release.length > 0 && (
            <section>
              <h3 className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-ink-500">{t("schedule.beforeRelease")}</h3>
              <div className="rounded-xl border border-ink-100 bg-surface p-1">
                {data.before_release.map((tk) => (
                  <TicketRow key={tk.id} ticket={tk} onOpen={() => openTicket(tk.key)} showProject={false} />
                ))}
              </div>
            </section>
          )}
          <Section status="working" tickets={data.working} onOpen={openTicket} />
          <Section status="blocked" tickets={data.blocked} onOpen={openTicket} />
          <Section status="test" tickets={data.test} onOpen={openTicket} />
          <Section status="ready" tickets={data.ready} onOpen={openTicket} />
          <Section
            status="todo"
            title={t("project.todoTop", { count: data.todo_count })}
            tickets={data.todo_top}
            onOpen={openTicket}
            extra={
              data.todo_count === 0 ? (
                <p className="px-2 py-1.5 text-sm text-ink-500">{t("project.todoEmpty")}</p>
              ) : undefined
            }
          />
          <Section
            status="backlog"
            title={t("project.backlogTop", { count: data.backlog_count })}
            tickets={data.backlog_top}
            onOpen={openTicket}
          />
          <Section status="done" title={t("project.recentlyDone")} tickets={data.recently_done} onOpen={openTicket} />
        </div>

        <aside>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">{t("project.log")}</h2>
          <form onSubmit={addNote} className="mb-4 flex gap-2">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("project.notePlaceholder")}
              className="min-w-0 flex-1 rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm outline-none focus:border-brand-400"
            />
            <button
              type="submit"
              disabled={!note.trim()}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-on disabled:opacity-40"
            >
              {t("project.logSubmit")}
            </button>
          </form>
          <ActivityList items={data.activity} onOpenTicket={openTicket} />
        </aside>
      </div>

      {settings && (
        <ProjectModal
          project={p}
          onClose={() => setSettings(false)}
          onSaved={() => {
            setSettings(false);
            refresh();
            navigate(`/p/${p.key}`);
          }}
        />
      )}
    </main>
  );
}
