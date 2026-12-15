import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { StatusDef, Ticket } from "../types";
import { TicketCard } from "./TicketCard";
import { t } from "../i18n";

export function TicketColumn({
  def,
  tickets,
  onOpen,
  wipLimit,
  showProject,
  footer,
  className = "min-w-[200px] flex-1",
  style,
  highlight,
}: {
  def: StatusDef;
  tickets: Ticket[];
  onOpen: (t: Ticket) => void;
  wipLimit?: number;
  showProject: boolean;
  footer?: React.ReactNode;
  /** Width classes; the board passes them from the column width setting. */
  className?: string;
  style?: React.CSSProperties;
  /** The board marks the column a dragged card would land in. */
  highlight?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: def.key });
  const over = wipLimit !== undefined && tickets.length > wipLimit;

  return (
    <div className={`flex snap-start flex-col ${className}`} style={style}>
      <div className="mb-3 flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: def.accent }} />
          <h2 className="shrink-0 text-sm font-semibold text-ink-900">{def.label}</h2>
          <span className="truncate text-[11px] text-ink-500" title={def.hint}>{def.hint}</span>
        </div>
        <span
          title={wipLimit !== undefined ? t("board.wipLimit", { limit: wipLimit }) : undefined}
          className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
          style={{
            backgroundColor: over ? "rgb(var(--urgent))" : "rgb(var(--ink-100))",
            color: over ? "rgb(var(--on-accent))" : "rgb(var(--ink-500))",
          }}
        >
          {tickets.length}
          {wipLimit !== undefined && `/${wipLimit}`}
        </span>
      </div>

      <div
        ref={setNodeRef}
        className={`flex min-h-[120px] flex-1 flex-col gap-2.5 rounded-2xl border border-dashed p-2.5 transition-colors ${
          isOver || highlight ? "border-brand-400 bg-brand-100/40" : "border-transparent"
        }`}
      >
        <SortableContext items={tickets.map((tk) => tk.id)} strategy={verticalListSortingStrategy}>
          {tickets.map((tk) => (
            <TicketCard key={tk.id} ticket={tk} onOpen={() => onOpen(tk)} showProject={showProject} />
          ))}
        </SortableContext>
        {tickets.length === 0 && (
          <div className="py-2 text-center text-xs text-ink-300">
            {t("board.emptyColumn")}
          </div>
        )}
        {footer}
      </div>
    </div>
  );
}
