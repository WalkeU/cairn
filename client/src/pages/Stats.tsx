import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useStore } from "../store";
import { useUi } from "../context/UiContext";
import { STATUSES, type ProjectStats, type Stats as StatsData } from "../types";
import { StatusDot } from "../components/Badges";
import { LEVELS, WEEKS_NARROW, activityFacts, activityWeeks, level, type Day } from "../utils/activity";
import { formatDuration, formatNumber as num, parseUtc, timeAgo } from "../utils/format";
import { errorMessage, locale, t } from "../i18n";

const LEVEL_BG = ["bg-ink-100", "bg-brand-500/25", "bg-brand-500/50", "bg-brand-500/75", "bg-brand-500"];

const day = (d: Date) => d.toLocaleDateString(locale(), { year: "numeric", month: "short", day: "numeric" });
const written = (p: ProjectStats) => p.handoff_chars + p.log_chars + p.description_chars;
const sum = <T,>(list: T[], pick: (x: T) => number) => list.reduce((n, x) => n + pick(x), 0);

function Card({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-ink-100 bg-surface p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-lg font-medium text-ink-950">{title}</h2>
        {note && <span className="text-xs text-ink-500">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="flex flex-col bg-surface p-4 sm:px-5">
      <dt className="text-xs font-medium text-ink-500">{label}</dt>
      <dd className="mt-1 font-display text-3xl font-medium text-ink-950">{num(value)}</dd>
      <dd className="mt-1 text-xs text-ink-500">{note}</dd>
    </div>
  );
}

function ActivityCard({ weeks }: { weeks: Day[][] }) {
  const [hover, setHover] = useState<Day | null>(null);
  const total = (w: Day[][]) => sum(w.flat(), (d) => d.count);
  const days = weeks.flat().filter((d) => d.count).reverse();
  const old = weeks.length - WEEKS_NARROW;
  return (
    <Card
      title={t("stats.activity")}
      note={
        hover ? (
          <>
            <strong className="text-ink-900">{t("stats.entries", { count: hover.count, n: num(hover.count) })}</strong> {day(hover.date)}
          </>
        ) : (
          <>
            <span className="hidden md:inline">{t("stats.lastYear", { n: num(total(weeks)) })}</span>
            <span className="md:hidden">{t("stats.lastHalfYear", { n: num(total(weeks.slice(-WEEKS_NARROW))) })}</span>
          </>
        )
      }
    >
      {/* The table below says the same for screen readers. */}
      <div aria-hidden="true" className="flex" onPointerLeave={() => setHover(null)}>
        <div className="mr-1.5 shrink-0 pt-4 text-[10px] leading-none text-ink-500">
          {weeks[0].map((d, i) => (
            <div key={i} className="flex h-[calc(100%/7)] items-center">
              {i % 2 ? "" : d.date.toLocaleDateString(locale(), { weekday: "short" })}
            </div>
          ))}
        </div>
        {weeks.map((week, i) => {
          const first = week.find((d) => d.date.getDate() === 1);
          return (
            <div key={i} className={`min-w-0 flex-1 ${i < old ? "hidden md:block" : ""}`}>
              <div className="h-4 whitespace-nowrap text-[10px] leading-none text-ink-500">
                {/* No room for a name over the last column. */}
                {first && i < weeks.length - 1 ? first.date.toLocaleDateString(locale(), { month: "short" }) : ""}
              </div>
              {week.map((d) => (
                // The padding belongs to the target, so there are no dead gaps between days.
                <div
                  key={d.date.getTime()}
                  className="p-px"
                  onPointerEnter={() => setHover(d)}
                  onPointerDown={() => setHover(d)}
                >
                  <div
                    className={`aspect-square rounded-[3px] ${LEVEL_BG[level(d.count)]} ${
                      hover === d ? "outline outline-2 outline-ink-700" : ""
                    }`}
                  />
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-start gap-x-6 gap-y-2 text-xs text-ink-500">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{t("stats.perDay")}</span>
          {LEVELS.map((l, i) => (
            <span key={l} className="flex items-center gap-1">
              <span className={`h-2.5 w-2.5 rounded-[3px] ${LEVEL_BG[i]}`} />
              {l}
            </span>
          ))}
        </div>
        <details className="sm:ml-auto">
          <summary className="cursor-pointer hover:text-ink-900">{t("stats.asTable")}</summary>
          <div tabIndex={0} role="group" aria-label={t("stats.perDay")} className="mt-2 max-h-60 overflow-y-auto pr-3">
            <table className="tabular-nums">
              <thead>
                <tr className="text-left">
                  <th scope="col" className="pr-6 font-medium">{t("stats.day")}</th>
                  <th scope="col" className="text-right font-medium">{t("stats.logEntries")}</th>
                </tr>
              </thead>
              <tbody className="text-ink-900">
                {days.map((d) => (
                  <tr key={d.date.getTime()}>
                    <td className="py-0.5 pr-6">{day(d.date)}</td>
                    <td className="text-right">{num(d.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </Card>
  );
}

function StatusCard({ byStatus }: { byStatus: Record<string, number> }) {
  const max = Math.max(1, ...Object.values(byStatus));
  return (
    <Card title={t("stats.byStatus")}>
      <ul className="space-y-2.5">
        {STATUSES.map((s) => {
          const n = byStatus[s.key] ?? 0;
          return (
            <li key={s.key} className="grid grid-cols-[6rem_1fr_2.5rem] items-center gap-3 text-sm">
              <span className="flex items-center gap-2 text-ink-700">
                <StatusDot status={s.key} />
                {s.label}
              </span>
              <span className="h-2">
                <span
                  className="block h-full rounded-r"
                  style={{ width: `${(n / max) * 100}%`, backgroundColor: `rgb(var(--st-${s.key}))` }}
                />
              </span>
              <span className="text-right tabular-nums text-ink-900">{num(n)}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function FactsCard({ data, weeks }: { data: StatsData; weeks: Day[][] }) {
  const { openTicket } = useUi();
  const f = data.facts;
  const a = activityFacts(weeks, data.activity);
  const ticket = (x: { key: string; title: string }) => (
    <button type="button" title={x.title} onClick={() => openTicket(x.key)} className="font-mono text-[13px] font-semibold text-brand-600 hover:underline">
      {x.key}
    </button>
  );
  const rows: [string, ReactNode, string?][] = [];
  if (a.busiest) rows.push([t("stats.busiestDay"), day(a.busiest.date), t("stats.entries", { count: a.busiest.count, n: num(a.busiest.count) })]);
  if (a.streak > 1) rows.push([t("stats.streak"), t("stats.days", { count: a.streak })]);
  if (a.hour !== null) rows.push([t("stats.busiestHour"), `${a.hour}:00-${a.hour + 1}:00`]);
  if (f.top_author) rows.push([t("stats.topAuthor"), f.top_author.author, t("stats.entries", { count: f.top_author.entries, n: num(f.top_author.entries) })]);
  if (f.median_work_seconds !== null) rows.push([t("stats.medianWork"), formatDuration(f.median_work_seconds)]);
  if (f.most_logged) rows.push([t("stats.mostLogged"), ticket(f.most_logged), t("stats.entries", { count: f.most_logged.entries, n: num(f.most_logged.entries) })]);
  if (f.longest_description)
    rows.push([t("stats.longestDescription"), ticket(f.longest_description), t("common.characters", { count: num(f.longest_description.chars) })]);
  if (f.oldest_open) rows.push([t("stats.oldestOpen"), ticket(f.oldest_open), timeAgo(f.oldest_open.created_at)]);
  return (
    <Card title={t("stats.facts")}>
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value, note]) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4">
            <dt className="text-ink-500">{label}</dt>
            <dd className="text-ink-900">
              {value}
              {note && <span className="text-ink-500"> ({note})</span>}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function ProjectsCard({ projects }: { projects: ProjectStats[] }) {
  const max = Math.max(1, ...projects.map(written));
  const th = "whitespace-nowrap pb-2 pl-4 text-right font-medium";
  const td = "py-2 pl-4 text-right tabular-nums text-ink-900";
  return (
    <Card title={t("stats.byProject")} note={t("stats.byProjectNote")}>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={t("stats.byProject")}>
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-ink-100 text-xs text-ink-500">
              <th scope="col" className="pb-2 text-left font-medium">{t("common.project")}</th>
              <th scope="col" className={th}>{t("common.tickets")}</th>
              <th scope="col" className={th}>{t("stats.open")}</th>
              <th scope="col" className={th}>{t("common.status_done")}</th>
              <th scope="col" className={th}>{t("project.handoff")}</th>
              <th scope="col" className={th}>{t("stats.log")}</th>
              <th scope="col" className={th}>{t("stats.descriptions")}</th>
              <th scope="col" className={th}>{t("stats.allText")}</th>
              <th className="w-[18%]" />
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.key} className="border-b border-ink-100 last:border-0">
                <th scope="row" className="py-2 text-left font-normal">
                  <Link to={`/p/${p.key}`} className="flex items-center gap-2 hover:underline">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: p.color }} />
                    <span className="text-ink-900">{p.name}</span>
                    {p.archived && <span className="text-xs text-ink-500">{t("stats.archived")}</span>}
                  </Link>
                </th>
                <td className={td}>{num(p.tickets)}</td>
                <td className={td}>{num(p.open)}</td>
                <td className={td}>{num(p.done)}</td>
                <td className={td}>{num(p.handoff_chars)}</td>
                <td className={td}>{num(p.log_chars)}</td>
                <td className={td}>{num(p.description_chars)}</td>
                <td className={`${td} font-semibold`}>{num(written(p))}</td>
                <td className="pl-3">
                  <span className="block h-2 rounded-r bg-brand-500" style={{ width: `${(written(p) / max) * 100}%` }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function Stats() {
  const { version } = useStore();
  const [data, setData] = useState<StatsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<StatsData>("/api/stats")
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [version]);

  const weeks = useMemo(() => activityWeeks(data?.activity ?? []), [data]);

  if (!data) {
    return <div className="py-20 text-center text-sm text-ink-500">{error ?? t("common.loading")}</div>;
  }

  const ps = data.projects;
  const total = sum(ps, (p) => p.tickets);
  const open = sum(ps, (p) => p.open);
  const done = data.tickets.by_status.done ?? 0;
  const handoffs = sum(ps, (p) => p.handoff_chars);
  const withHandoff = ps.filter((p) => p.handoff_chars > 0).length;

  return (
    <main className="mx-auto w-full max-w-[1100px] flex-1 px-3 py-6 sm:px-6">
      <h1 className="mb-1 font-display text-3xl font-medium text-ink-950">{t("stats.title")}</h1>
      <p className="mb-5 text-sm text-ink-500">
        {data.first_activity_at ? t("stats.since", { date: day(parseUtc(data.first_activity_at)) }) : t("overview.emptyLog")}
      </p>
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-ink-100 bg-ink-100 lg:grid-cols-4">
          <Tile label={t("common.tickets")} value={total} note={t("stats.inProjects", { count: ps.length })} />
          <Tile label={t("stats.openTickets")} value={open} note={t("stats.workingNow", { n: num(data.tickets.by_status.working ?? 0) })} />
          <Tile label={t("stats.doneTickets")} value={done} note={t("stats.share", { n: total ? Math.round((done / total) * 100) : 0 })} />
          <Tile label={t("stats.handoffChars")} value={handoffs} note={t("stats.inProjects", { count: withHandoff })} />
        </dl>
        <ActivityCard weeks={weeks} />
        <div className="grid gap-5 md:grid-cols-2">
          <StatusCard byStatus={data.tickets.by_status} />
          <FactsCard data={data} weeks={weeks} />
        </div>
        <ProjectsCard projects={ps} />
      </div>
    </main>
  );
}
