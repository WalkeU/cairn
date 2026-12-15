import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { api } from "../api/client";
import { store, useStore } from "../store";
import { BOARD_STATUSES, STATUS_BY_KEY, type Status, type Ticket } from "../types";
import { applyFilters, useFilters } from "../hooks/useFilters";
import { isTyping, useUi } from "../context/UiContext";
import { FilterBar } from "../components/FilterBar";
import { TicketColumn } from "../components/TicketColumn";
import { BoardScroller, useColumnSizing } from "../components/BoardScroller";
import { TicketCardBody, TicketRow } from "../components/TicketCard";
import { daysSince } from "../utils/format";
import { t } from "../i18n";

type Tab = "board" | "backlog" | "archive";

const WIP_PER_PROJECT = 3;

function GroupedList({
  tickets,
  onOpen,
  empty,
  sort,
}: {
  tickets: Ticket[];
  onOpen: (t: Ticket) => void;
  empty: string;
  sort: (a: Ticket, b: Ticket) => number;
}) {
  const groups = useMemo(() => {
    const m = new Map<string, Ticket[]>();
    for (const tk of tickets) {
      if (!m.has(tk.project_key)) m.set(tk.project_key, []);
      m.get(tk.project_key)!.push(tk);
    }
    return [...m.entries()].map(([k, list]) => [k, list.sort(sort)] as const);
  }, [tickets, sort]);

  if (tickets.length === 0) {
    return (
      <div className="mx-auto flex max-w-3xl items-center justify-center rounded-2xl border border-dashed border-ink-100 py-14 text-sm text-ink-500">
        {empty}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {groups.map(([key, list]) => (
        <section key={key}>
          <h3 className="mb-1.5 flex items-center gap-2 px-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: list[0].project_color }} />
            {list[0].project_name}
            <span className="font-normal normal-case tracking-normal">· {list.length}</span>
          </h3>
          <div className="rounded-xl border border-ink-100 bg-surface p-1">
            {list.map((tk) => (
              <TicketRow key={tk.id} ticket={tk} onOpen={() => onOpen(tk)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function Board() {
  const { tickets, projects, tags, loaded, settings } = useStore();
  /** Done tickets stay on the board this long, then move to the archive tab (Settings > Board). */
  const doneDays = settings.done_archive_days;
  const { openTicket, newTicket } = useUi();
  const { filters, update, clear, active } = useFilters();
  const [tab, setTab] = useState<Tab>("board");
  const [activeId, setActiveId] = useState<number | null>(null);
  const [overColumn, setOverColumn] = useState<Status | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const sizing = useColumnSizing(settings.board_columns);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "/" && !isTyping(e)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visible = useMemo(() => applyFilters(tickets, filters), [tickets, filters]);

  const isArchived = (tk: Ticket) =>
    tk.status === "dropped" || (tk.status === "done" && (daysSince(tk.done_at) ?? 0) > doneDays);

  const columns = useMemo(
    () =>
      BOARD_STATUSES.map((s) => ({
        def: STATUS_BY_KEY[s],
        items: visible.filter((tk) => tk.status === s && !isArchived(tk)).sort((a, b) => a.position - b.position),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, doneDays]
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const archive = useMemo(() => visible.filter(isArchived), [visible, doneDays]);
  const backlog = useMemo(() => visible.filter((tk) => tk.status === "backlog"), [visible]);

  const projectsInView = filters.projects.length || projects.filter((p) => !p.archived).length || 1;
  // Only offer the tags used in the current project scope (plus any selected one).
  const scopeTags = useMemo(() => {
    const inScope = new Set(filters.projects.map((p) => p.toUpperCase()));
    const used = new Set<number>();
    for (const tk of tickets) {
      if (inScope.size && !inScope.has(tk.project_key)) continue;
      for (const g of tk.tags) used.add(g.id);
    }
    return tags.filter((g) => used.has(g.id) || filters.tagIds.includes(g.id));
  }, [tickets, tags, filters.projects, filters.tagIds]);
  const singleProject = filters.projects.length === 1 ? filters.projects[0].toUpperCase() : undefined;

  function findContainer(id: number | string): Status | undefined {
    if (typeof id === "string" && (BOARD_STATUSES as string[]).includes(id)) return id as Status;
    return tickets.find((tk) => tk.id === id)?.status;
  }

  function onDragStart(e: DragStartEvent) {
    setActiveId(e.active.id as number);
  }

  // The ticket stays in its own column while it is dragged: only the target
  // column is highlighted, and the move is saved on drop. Moving it between
  // columns mid-drag shifted the layout under dnd-kit's horizontal auto-scroll,
  // the target flipped back and forth and the board froze in a render loop.
  function onDragOver(e: DragOverEvent) {
    const to = e.over ? findContainer(e.over.id) ?? null : null;
    setOverColumn((cur) => (cur === to ? cur : to));
  }

  function endDrag() {
    setActiveId(null);
    setOverColumn(null);
  }

  async function onDragEnd(e: DragEndEvent) {
    const { active: a, over } = e;
    endDrag();
    if (!over) return;
    const from = findContainer(a.id);
    const container = findContainer(over.id);
    if (!from || !container) return;
    const all = store.get().tickets;
    const moving = all.find((tk) => tk.id === a.id);
    if (!moving) return;
    // Reorder the whole target column, including tickets hidden by filters, so
    // their relative order survives.
    const items = all.filter((tk) => tk.status === container).sort((x, y) => x.position - y.position);
    let reordered: Ticket[];
    if (from === container) {
      const i = items.findIndex((tk) => tk.id === a.id);
      let j = items.findIndex((tk) => tk.id === over.id);
      if (j === -1) j = items.length - 1;
      if (i === j) return;
      reordered = arrayMove(items, i, j);
    } else {
      // Dropped on a card: take its place; dropped on the column: go last.
      const j = items.findIndex((tk) => tk.id === over.id);
      reordered = [...items];
      reordered.splice(j === -1 ? items.length : j, 0, { ...moving, status: container });
    }
    const ids = new Set(reordered.map((tk) => tk.id));
    const before = all;
    store.setTickets([
      ...all.filter((tk) => !ids.has(tk.id)),
      ...reordered.map((tk, i) => ({ ...tk, position: i })),
    ]);
    let d: { tickets: Ticket[] };
    try {
      d = await api<{ tickets: Ticket[] }>("/api/tickets/reorder", {
        method: "PATCH",
        body: { status: container, orderedIds: reordered.map((tk) => tk.id) },
      });
    } catch (err) {
      store.setTickets(before);
      throw err;
    }
    store.setTickets(d.tickets);
  }

  const activeTicket = tickets.find((tk) => tk.id === activeId) ?? null;

  const tabs: { key: Tab; label: string }[] = [
    { key: "board", label: t("board.tabBoard") },
    { key: "backlog", label: `${t("board.tabBacklog")}${backlog.length ? ` (${backlog.length})` : ""}` },
    { key: "archive", label: `${t("board.tabArchive")}${archive.length ? ` (${archive.length})` : ""}` },
  ];

  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b border-ink-100 bg-surface px-3 sm:px-6">
        <div className="mx-auto flex max-w-[1500px] items-center gap-1">
          {tabs.map((tb) => (
            <button
              key={tb.key}
              onClick={() => setTab(tb.key)}
              className="border-b-2 px-3 py-3 text-sm font-medium transition"
              style={{
                borderColor: tab === tb.key ? "rgb(var(--brand-500))" : "transparent",
                color: tab === tb.key ? "rgb(var(--ink-950))" : "rgb(var(--ink-500))",
              }}
            >
              {tb.label}
            </button>
          ))}
          <button
            onClick={() => newTicket({ project: singleProject, status: tab === "backlog" ? "backlog" : "todo" })}
            className="ml-auto rounded-lg border border-ink-100 px-3 py-1.5 text-sm font-medium text-ink-700 transition hover:border-ink-300"
          >
            {tab === "backlog" ? t("board.addBacklog") : t("board.addTodo")}
          </button>
        </div>
      </div>

      <div className="border-b border-ink-100 bg-ink-50/60 px-3 py-3 sm:px-6">
        <div className="mx-auto max-w-[1500px]">
          <FilterBar
            ref={searchRef}
            projects={projects}
            tags={settings.tags_enabled ? scopeTags : []}
            filters={filters}
            update={update}
            clear={clear}
            active={active}
          />
        </div>
      </div>

      <main className="min-w-0 flex-1 px-3 py-4 sm:px-6 sm:py-5">
        {!loaded ? (
          <div className="py-20 text-center text-sm text-ink-500">{t("common.loading")}</div>
        ) : projects.length === 0 ? (
          <div className="py-20 text-center text-sm text-ink-500">{t("board.noProjects")}</div>
        ) : tab === "board" ? (
          <DndContext
            sensors={sensors}
            autoScroll={{ threshold: { x: 0.2, y: 0.25 }, acceleration: 20 }}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDragEnd={onDragEnd}
            onDragCancel={endDrag}
          >
            <BoardScroller
              columns={columns.map((c) => ({ key: c.def.key, label: c.def.label, accent: c.def.accent }))}
              dragging={activeId !== null}
            >
              {columns.map((c) => (
                <TicketColumn
                  key={c.def.key}
                  className={sizing.className}
                  style={sizing.style}
                  def={c.def}
                  highlight={overColumn === c.def.key}
                  tickets={c.items}
                  onOpen={(tk) => openTicket(tk.key)}
                  showProject={!singleProject}
                  wipLimit={c.def.key === "working" ? WIP_PER_PROJECT * projectsInView : undefined}
                />
              ))}
            </BoardScroller>
            <DragOverlay>
              {activeTicket && (
                <div className="w-[250px] rotate-2 rounded-xl border border-ink-100 bg-surface p-3 shadow-card-hover">
                  <TicketCardBody ticket={activeTicket} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        ) : tab === "backlog" ? (
          <GroupedList
            tickets={backlog}
            onOpen={(tk) => openTicket(tk.key)}
            empty={t("board.emptyBacklog")}
            sort={(a, b) => a.priority - b.priority || a.position - b.position}
          />
        ) : (
          <GroupedList
            tickets={archive}
            onOpen={(tk) => openTicket(tk.key)}
            empty={t("board.emptyArchive", { count: doneDays })}
            sort={(a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? "")}
          />
        )}
      </main>
    </div>
  );
}
