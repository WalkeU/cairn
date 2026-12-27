import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api/client";
import type { Project, Settings, Tag, Ticket } from "./types";

// One tiny module-level store for the three lists every page needs. Claude
// changes things through MCP behind the UI's back, so the store also refetches
// on window focus and on a slow interval.

interface State {
  loaded: boolean;
  projects: Project[];
  tickets: Ticket[];
  tags: Tag[];
  settings: Settings;
  /** Bumped on every refetch, so pages showing derived data (project status) can follow. */
  version: number;
}

let state: State = {
  loaded: false,
  projects: [],
  tickets: [],
  tags: [],
  settings: { done_archive_days: 30, tags_enabled: false, board_columns: "auto", reminder_hour: 8, time_zone: "" },
  version: 0,
};
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;
let started = false;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function refresh(): Promise<void> {
  if (inflight) return inflight;
  inflight = Promise.all([
    api<{ projects: Project[] }>("/api/projects?archived=1"),
    api<{ tickets: Ticket[] }>("/api/tickets"),
    api<{ tags: Tag[] }>("/api/tags"),
    api<{ settings: Settings }>("/api/settings"),
  ])
    .then(([p, t, g, s]) =>
      set({
        loaded: true,
        projects: p.projects,
        tickets: t.tickets,
        tags: g.tags,
        settings: s.settings,
        version: state.version + 1,
      })
    )
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function start() {
  if (started) return;
  started = true;
  const quiet = () => refresh().catch(() => undefined);
  quiet();
  window.addEventListener("focus", quiet);
  window.setInterval(() => {
    if (document.visibilityState === "visible") quiet();
  }, 30000);
}

export function useStore(): State {
  useEffect(start, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}

export const store = {
  get: () => state,
  setTickets(tickets: Ticket[]) {
    set({ tickets });
  },
  upsertTicket(t: Ticket) {
    const exists = state.tickets.some((x) => x.id === t.id);
    set({ tickets: exists ? state.tickets.map((x) => (x.id === t.id ? t : x)) : [...state.tickets, t] });
  },
  removeTicket(id: number) {
    set({ tickets: state.tickets.filter((t) => t.id !== id && t.parent_id !== id) });
  },
  upsertProject(p: Project) {
    const exists = state.projects.some((x) => x.id === p.id);
    set({ projects: exists ? state.projects.map((x) => (x.id === p.id ? p : x)) : [...state.projects, p] });
  },
  setSettings(settings: Settings) {
    set({ settings });
  },
  addTag(t: Tag) {
    set({ tags: [...state.tags, t].sort((a, b) => a.name.localeCompare(b.name)) });
  },
};
