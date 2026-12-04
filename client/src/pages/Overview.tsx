import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useStore } from "../store";
import { useUi } from "../context/UiContext";
import { isClosed, type Activity, type Project, type Ticket } from "../types";
import { daysSince, timeAgo } from "../utils/format";
import { ActivityList } from "../components/ActivityList";
import { KeyBadge } from "../components/Badges";
import { TicketRow } from "../components/TicketCard";
import { t } from "../i18n";

type Sort = "recent" | "stale";

function staleness(p: Project): { label: string; color: string } | null {
  const d = daysSince(p.last_activity_at);
  if (d === null) return { label: t("overview.noActivity"), color: "rgb(var(--ink-500))" };
  if (d >= 14) return { label: t("overview.daysIdle", { count: d }), color: "rgb(var(--danger))" };
  if (d >= 5) return { label: t("overview.daysIdle", { count: d }), color: "rgb(var(--warning))" };
  return null;
}

function ProjectCard({ p, onPitch, onOpen }: { p: Project; onPitch: Ticket[]; onOpen: (k: string) => void }) {
  const stale = staleness(p);
  const handoff = p.handoff?.trim();
  return (
    <article
      className="flex flex-col rounded-2xl border border-ink-100 bg-surface p-4 shadow-card transition hover:shadow-card-hover"
      style={{ borderTopColor: p.color, borderTopWidth: 3 }}
    >
      <Link to={`/p/${p.key}`} className="group mb-2 flex items-baseline gap-2">
        <KeyBadge k={p.key} color={p.color} />
        <h3 className="min-w-0 flex-1 truncate font-display text-lg font-medium text-ink-950 group-hover:underline">
          {p.name}
        </h3>
      </Link>

      <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-500">
        <span>{t("overview.openCount", { count: p.open_count })}</span>
        {p.in_progress_count > 0 && <span className="text-ink-700">{t("overview.inProgressCount", { count: p.in_progress_count })}</span>}
        {p.blocked_count > 0 && <span style={{ color: "rgb(var(--danger))" }}>{t("overview.blockedCount", { count: p.blocked_count })}</span>}
        {p.urgent_count > 0 && <span style={{ color: "rgb(var(--urgent))" }}>{t("overview.urgentCount", { count: p.urgent_count })}</span>}
        <span className="ml-auto">{timeAgo(p.last_activity_at)}</span>
      </div>

      <div className="mb-3 rounded-xl bg-ink-50 p-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-ink-500">
          {t("overview.handoff")}{p.handoff_updated_at ? ` · ${timeAgo(p.handoff_updated_at)}` : ""}
        </p>
        {handoff ? (
          <p className="line-clamp-4 whitespace-pre-wrap text-sm leading-relaxed text-ink-900">{handoff}</p>
        ) : (
          <p className="text-sm italic text-ink-500">{t("overview.noHandoff")}</p>
        )}
      </div>

      {onPitch.length > 0 && (
        <div className="-mx-2 mb-1">
          {onPitch.slice(0, 3).map((tk) => (
            <TicketRow key={tk.id} ticket={tk} onOpen={() => onOpen(tk.key)} showProject={false} />
          ))}
        </div>
      )}

      {stale && (
        <p className="mt-auto pt-2 text-[11px] font-medium" style={{ color: stale.color }}>
          {stale.label}
        </p>
      )}
    </article>
  );
}

export default function Overview() {
  const { projects, tickets, loaded, version } = useStore();
  const { openTicket, newProject } = useUi();
  const [sort, setSort] = useState<Sort>("recent");
  const [activity, setActivity] = useState<Activity[]>([]);

  useEffect(() => {
    api<{ activity: Activity[] }>("/api/activity?limit=60").then((d) =>
      setActivity(d.activity.filter((a) => a.kind !== "created" && a.kind !== "status").slice(0, 15))
    );
  }, [version]);

  const active = projects.filter((p) => !p.archived);
  const repoProjects = active.filter((p) => !p.is_general);
  // The general project always comes last, whatever the sort.
  const sorted = useMemo(() => {
    const ts = (p: Project) => p.last_activity_at ?? "";
    return [...active].sort(
      (a, b) =>
        Number(a.is_general) - Number(b.is_general) ||
        (sort === "recent" ? ts(b).localeCompare(ts(a)) : ts(a).localeCompare(ts(b)))
    );
  }, [active, sort]);

  const pitch = tickets.filter((tk) => tk.status === "working");
  const blocked = tickets.filter((tk) => tk.status === "blocked");
  const urgent = tickets
    .filter((tk) => tk.priority === 1 && !isClosed(tk.status) && tk.status !== "working")
    .slice(0, 8);

  if (!loaded) return <div className="py-20 text-center text-sm text-ink-500">{t("common.loading")}</div>;

  if (repoProjects.length === 0) {
    const [introBefore, introAfter = ""] = t("overview.getStartedText").split("{example}");
    return (
      <div className="mx-auto flex max-w-lg flex-1 flex-col items-center justify-center px-6 py-20 text-center">
        <h1 className="mb-2 font-display text-3xl font-medium text-ink-950">{t("overview.getStarted")}</h1>
        <p className="mb-6 text-sm leading-relaxed text-ink-500">
          {introBefore}
          <code className="font-mono">{t("overview.exampleKey")}</code>
          {introAfter}
        </p>
        <button
          onClick={newProject}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-on transition hover:bg-primary-hover"
        >
          {t("overview.firstProject")}
        </button>
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1500px] flex-1 px-3 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div>
          <h1 className="font-display text-3xl font-medium text-ink-950">{t("overview.title")}</h1>
          <p className="text-sm text-ink-500">
            {[
              t("overview.projectCount", { count: repoProjects.length }),
              t("overview.inProgressCount", { count: pitch.length }),
              t("overview.blockedCount", { count: blocked.length }),
            ].join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded-lg bg-ink-100 p-0.5 text-xs font-medium">
            {(
              [
                ["recent", t("overview.sortRecent")],
                ["stale", t("overview.sortStale")],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                onClick={() => setSort(k)}
                className="rounded-md px-2.5 py-1 transition"
                style={{
                  backgroundColor: sort === k ? "rgb(var(--surface))" : "transparent",
                  color: sort === k ? "rgb(var(--ink-950))" : "rgb(var(--ink-500))",
                }}
              >
                {l}
              </button>
            ))}
          </div>
          <button
            onClick={newProject}
            className="rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm font-medium text-ink-700 transition hover:border-ink-300"
          >
            {t("overview.addProject")}
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="grid content-start gap-4 sm:grid-cols-2 2xl:grid-cols-3">
          {sorted.map((p) => (
            <ProjectCard
              key={p.id}
              p={p}
              onPitch={pitch.filter((tk) => tk.project_id === p.id)}
              onOpen={openTicket}
            />
          ))}
        </div>

        <aside className="space-y-6">
          {(blocked.length > 0 || urgent.length > 0) && (
            <section className="rounded-2xl border border-ink-100 bg-surface p-3">
              <h2 className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-ink-500">{t("overview.needsAttention")}</h2>
              {blocked.map((tk) => (
                <TicketRow key={tk.id} ticket={tk} onOpen={() => openTicket(tk.key)} />
              ))}
              {urgent.map((tk) => (
                <TicketRow key={tk.id} ticket={tk} onOpen={() => openTicket(tk.key)} />
              ))}
            </section>
          )}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-500">{t("overview.log")}</h2>
              <Link to="/log" className="text-xs font-medium text-ink-500 hover:text-ink-900">
                {t("overview.viewAll")}
              </Link>
            </div>
            <ActivityList items={activity} onOpenTicket={openTicket} />
          </section>
        </aside>
      </div>
    </main>
  );
}
