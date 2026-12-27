import { forwardRef, useState } from "react";
import { PRIORITIES, TYPES, type Project, type Tag } from "../types";
import type { Filters } from "../hooks/useFilters";
import { Chip } from "./Badges";
import { BellIcon } from "./Schedule";
import { t } from "../i18n";

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

const Divider = () => <div className="hidden h-6 w-px bg-ink-300/60 sm:block" />;

export const FilterBar = forwardRef<
  HTMLInputElement,
  {
    projects: Project[];
    tags: Tag[];
    filters: Filters;
    update: (p: Partial<Filters>) => void;
    clear: () => void;
    active: boolean;
    hideProjects?: boolean;
  }
>(function FilterBar({ projects, tags, filters, update, clear, active, hideProjects }, ref) {
  const selected = new Set(filters.projects.map((p) => p.toUpperCase()));
  // Tags stay folded behind one button: there can be many, and they matter rarely.
  const [tagsOpen, setTagsOpen] = useState(false);
  const activeTags = filters.tagIds.length;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {!hideProjects && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {projects
              .filter((p) => !p.archived)
              .map((p) => (
                <Chip
                  key={p.id}
                  active={selected.has(p.key)}
                  color={p.color}
                  title={p.name}
                  onClick={() => update({ projects: toggle(filters.projects.map((x) => x.toUpperCase()), p.key) })}
                >
                  <span className="h-1.5 w-1.5 rounded-sm" style={{ backgroundColor: p.color }} />
                  <span className="font-mono">{p.key}</span>
                </Chip>
              ))}
          </div>
          <Divider />
        </>
      )}

      <div className="flex items-center gap-1">
        {PRIORITIES.map((p) => (
          <Chip
            key={p.value}
            active={filters.priorities.includes(p.value)}
            color={p.color}
            title={p.hint}
            onClick={() => update({ priorities: toggle(filters.priorities, p.value) })}
          >
            <span className="font-mono">{p.label}</span>
          </Chip>
        ))}
      </div>

      <Divider />

      <div className="flex flex-wrap items-center gap-1">
        {TYPES.map((ty) => (
          <Chip
            key={ty.key}
            active={filters.types.includes(ty.key)}
            onClick={() => update({ types: toggle(filters.types, ty.key) })}
          >
            <span aria-hidden>{ty.glyph}</span>
            {ty.label}
          </Chip>
        ))}
      </div>

      <Chip active={filters.dated} title={t("schedule.filterTitle")} onClick={() => update({ dated: !filters.dated })}>
        <BellIcon />
        {t("schedule.filter")}
      </Chip>

      {tags.length > 0 && (
        <>
          <Divider />
          <Chip
            active={tagsOpen || activeTags > 0}
            onClick={() => setTagsOpen((o) => !o)}
            title={t("board.filterByTag")}
          >
            # {t("board.tags")}{activeTags ? ` (${activeTags})` : ""}
            <span aria-hidden className="text-[10px]">{tagsOpen ? "▴" : "▾"}</span>
          </Chip>
        </>
      )}

      {tagsOpen && tags.length > 0 && (
        <div className="order-last flex w-full flex-wrap items-center gap-1">
          {tags.map((g) => (
            <Chip
              key={g.id}
              active={filters.tagIds.includes(g.id)}
              color={g.color}
              onClick={() => update({ tagIds: toggle(filters.tagIds, g.id) })}
            >
              #{g.name}
            </Chip>
          ))}
        </div>
      )}

      <div className="flex min-w-[180px] flex-1 items-center gap-2 sm:flex-none">
        <input
          ref={ref}
          value={filters.q}
          onChange={(e) => update({ q: e.target.value })}
          placeholder={t("board.searchPlaceholder")}
          className="w-full rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100 sm:w-60"
        />
        {active && (
          <button onClick={clear} className="shrink-0 text-xs font-medium text-ink-500 hover:text-ink-900">
            {t("board.clearFilters")}
          </button>
        )}
      </div>
    </div>
  );
});
