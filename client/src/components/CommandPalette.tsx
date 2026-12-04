import { useMemo, useState } from "react";
import { useStore } from "../store";
import { matchesQuery } from "../hooks/useFilters";
import { useEscapeToClose } from "../hooks/useEscapeToClose";
import { isClosed } from "../types";
import { KeyBadge, PriorityBadge, StatusDot } from "./Badges";
import { t } from "../i18n";

type Item =
  | { kind: "project"; id: string; label: string; sub: string; color: string }
  | { kind: "ticket"; id: string; label: string; sub: string; color: string; priority: number; status: any };

export function CommandPalette({
  onClose,
  onOpenTicket,
  onOpenProject,
}: {
  onClose: () => void;
  onOpenTicket: (key: string) => void;
  onOpenProject: (key: string) => void;
}) {
  useEscapeToClose(onClose);
  const { projects, tickets } = useStore();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);

  const items: Item[] = useMemo(() => {
    const s = q.trim().toLowerCase();
    const ps: Item[] = projects
      .filter((p) => !s || p.key.toLowerCase().includes(s) || p.name.toLowerCase().includes(s))
      .map((p) => ({ kind: "project", id: p.key, label: p.name, sub: t("layout.paletteOpenCount", { count: p.open_count }), color: p.color }));
    const ts: Item[] = tickets
      .filter((tk) => (s ? matchesQuery(tk, s) : !isClosed(tk.status)))
      .sort((a, b) => Number(isClosed(a.status)) - Number(isClosed(b.status)) || a.priority - b.priority)
      .slice(0, 40)
      .map((tk) => ({
        kind: "ticket",
        id: tk.key,
        label: tk.title,
        sub: tk.project_name,
        color: tk.project_color,
        priority: tk.priority,
        status: tk.status,
      }));
    return [...ps.slice(0, s ? 5 : 8), ...ts];
  }, [q, projects, tickets]);

  function choose(item: Item | undefined) {
    if (!item) return;
    onClose();
    if (item.kind === "project") onOpenProject(item.id);
    else onOpenTicket(item.id);
  }

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-night/30 animate-fade-in" onClick={onClose} />
      <div className="pointer-events-none fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]">
        <div className="pointer-events-auto w-full max-w-xl animate-rise-in overflow-hidden rounded-2xl border border-ink-100 bg-surface shadow-panel">
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => Math.min(i + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                choose(items[idx]);
              }
            }}
            placeholder={t("layout.palettePlaceholder")}
            className="w-full border-b border-ink-100 bg-transparent px-4 py-3.5 text-base outline-none"
          />
          <ul className="max-h-[55vh] overflow-y-auto p-1.5">
            {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-500">{t("layout.paletteNoResults")}</li>}
            {items.map((it, i) => (
              <li key={`${it.kind}-${it.id}`}>
                <button
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => choose(it)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left"
                  style={{ backgroundColor: i === idx ? "rgb(var(--ink-100))" : "transparent" }}
                >
                  {it.kind === "project" ? (
                    <>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-500">{t("common.project")}</span>
                      <KeyBadge k={it.id} color={it.color} />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink-900">{it.label}</span>
                    </>
                  ) : (
                    <>
                      <StatusDot status={it.status} />
                      <KeyBadge k={it.id} color={it.color} />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink-900">{it.label}</span>
                      <PriorityBadge value={it.priority} />
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
