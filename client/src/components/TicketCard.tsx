import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Ticket } from "../types";
import { timeAgo } from "../utils/format";
import { KeyBadge, PriorityBadge, TypeBadge } from "./Badges";
import { ScheduleBadges } from "./Schedule";
import { TagChip } from "./TagChip";
import { useStore } from "../store";
import { t } from "../i18n";

export function TicketCardBody({ ticket, showProject = true }: { ticket: Ticket; showProject?: boolean }) {
  const showTags = useStore().settings.tags_enabled;
  return (
    <>
      <div className="mb-1.5 flex items-center gap-2">
        {showProject ? (
          <KeyBadge k={ticket.key} color={ticket.project_color} />
        ) : (
          <span className="font-mono text-[11px] font-semibold text-ink-500">{ticket.key}</span>
        )}
        <TypeBadge type={ticket.type} />
        <span className="ml-auto">
          <PriorityBadge value={ticket.priority} />
        </span>
      </div>
      {ticket.parent_key && (
        <p className="mb-0.5 truncate text-[11px] font-medium text-ink-500">
          ↳ {ticket.parent_key} {ticket.parent_title}
        </p>
      )}
      <h3 className="line-clamp-3 text-sm font-semibold leading-snug text-ink-950">{ticket.title}</h3>
      {showTags && ticket.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {ticket.tags.map((g) => (
            <TagChip key={g.id} tag={g} />
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 empty:hidden">
        <ScheduleBadges ticket={ticket} />
      </div>
      <div className="mt-2 flex items-center gap-3 text-[11px] text-ink-500">
        {ticket.subtask_count > 0 && (
          <span title={t("board.subtasks")}>
            ☑ {ticket.subtask_done_count}/{ticket.subtask_count}
          </span>
        )}
        {ticket.activity_count > 0 && <span title={t("board.logEntries")}>✎ {ticket.activity_count}</span>}
        <span className="ml-auto" title={t("board.lastChange")}>
          {timeAgo(ticket.last_activity_at ?? ticket.updated_at)}
        </span>
      </div>
    </>
  );
}

export function TicketCard({
  ticket,
  onOpen,
  showProject = true,
}: {
  ticket: Ticket;
  onOpen: () => void;
  showProject?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ticket.id,
  });

  return (
    <div
      ref={setNodeRef}
      data-ticket-id={ticket.id}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
        borderLeftColor: ticket.project_color,
      }}
      {...attributes}
      {...listeners}
      onClick={onOpen}
      className="group cursor-grab rounded-xl border border-l-[3px] border-ink-100 bg-surface p-3 shadow-card transition hover:-translate-y-0.5 hover:shadow-card-hover active:cursor-grabbing"
    >
      <TicketCardBody ticket={ticket} showProject={showProject} />
    </div>
  );
}

/** Non-draggable row for lists (project page, overview). */
export function TicketRow({ ticket, onOpen, showProject = true }: { ticket: Ticket; onOpen: () => void; showProject?: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-ink-100/70"
    >
      <PriorityBadge value={ticket.priority} />
      {showProject ? (
        <KeyBadge k={ticket.key} color={ticket.project_color} />
      ) : (
        <span className="shrink-0 font-mono text-[11px] font-semibold text-ink-500">{ticket.key}</span>
      )}
      <TypeBadge type={ticket.type} />
      <span className="min-w-0 flex-1 truncate text-sm text-ink-900">{ticket.title}</span>
      <ScheduleBadges ticket={ticket} />
      <span className="hidden shrink-0 text-[11px] text-ink-500 sm:inline">
        {timeAgo(ticket.last_activity_at ?? ticket.updated_at)}
      </span>
    </button>
  );
}
