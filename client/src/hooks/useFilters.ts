import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import type { Ticket, TicketType } from "../types";

// Board filters live in the URL (?p=SHOP,BLOG&prio=1,2&type=bug&tag=3&q=login)
// so a filtered view can be bookmarked and survives a reload.

export interface Filters {
  projects: string[];
  priorities: number[];
  types: TicketType[];
  tagIds: number[];
  /** Only tickets with a reminder or a deadline (?dated=1). */
  dated: boolean;
  q: string;
}

const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

export function useFilters() {
  const [params, setParams] = useSearchParams();

  const filters: Filters = useMemo(
    () => ({
      projects: list(params.get("p")),
      priorities: list(params.get("prio")).map(Number),
      types: list(params.get("type")) as TicketType[],
      tagIds: list(params.get("tag")).map(Number),
      dated: params.get("dated") === "1",
      q: params.get("q") ?? "",
    }),
    [params]
  );

  const update = useCallback(
    (patch: Partial<Filters>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const put = (name: string, value: (string | number)[] | string | undefined) => {
            const s = Array.isArray(value) ? value.join(",") : value ?? "";
            if (s) next.set(name, s);
            else next.delete(name);
          };
          if (patch.projects) put("p", patch.projects);
          if (patch.priorities) put("prio", patch.priorities);
          if (patch.types) put("type", patch.types);
          if (patch.tagIds) put("tag", patch.tagIds);
          if (patch.dated !== undefined) put("dated", patch.dated ? "1" : "");
          if (patch.q !== undefined) put("q", patch.q);
          return next;
        },
        { replace: true }
      );
    },
    [setParams]
  );

  const clear = useCallback(
    () => update({ projects: [], priorities: [], types: [], tagIds: [], dated: false, q: "" }),
    [update]
  );

  const active =
    filters.projects.length + filters.priorities.length + filters.types.length + filters.tagIds.length > 0 ||
    filters.dated ||
    !!filters.q;

  return { filters, update, clear, active };
}

export function matchesQuery(t: Ticket, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const keyM = /^(?:([a-z][a-z0-9]*)-)?0*(\d+)$/.exec(s);
  if (keyM) {
    const [, proj, num] = keyM;
    if (Number(num) === t.number && (!proj || proj === t.project_key.toLowerCase())) return true;
  }
  return (
    t.title.toLowerCase().includes(s) ||
    t.key.toLowerCase().includes(s) ||
    (t.description ?? "").toLowerCase().includes(s)
  );
}

export function applyFilters(tickets: Ticket[], f: Filters): Ticket[] {
  const projects = new Set(f.projects.map((p) => p.toUpperCase()));
  return tickets.filter(
    (t) =>
      (projects.size === 0 || projects.has(t.project_key)) &&
      (f.priorities.length === 0 || f.priorities.includes(t.priority)) &&
      (f.types.length === 0 || f.types.includes(t.type)) &&
      (f.tagIds.length === 0 || t.tags.some((g) => f.tagIds.includes(g.id))) &&
      (!f.dated || !!(t.remind_on || t.due_on || t.due_release)) &&
      matchesQuery(t, f.q)
  );
}
