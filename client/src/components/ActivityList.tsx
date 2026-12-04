import { ACTIVITY_LABELS, type Activity, type ActivityKind } from "../types";
import { formatDateTime, timeAgo } from "../utils/format";
import { KeyBadge } from "./Badges";
import { t } from "../i18n";

const KIND_COLOR: Record<ActivityKind, string> = {
  created: "rgb(var(--act-created))",
  status: "rgb(var(--act-status))",
  note: "rgb(var(--act-note))",
  session: "rgb(var(--act-session))",
  decision: "rgb(var(--act-decision))",
  commit: "rgb(var(--act-commit))",
  handoff: "rgb(var(--act-handoff))",
};

const QUIET: ReadonlySet<ActivityKind> = new Set(["created", "status"]);

export function ActivityList({
  items,
  showTarget = true,
  onOpenTicket,
  empty = t("overview.emptyLog"),
}: {
  items: Activity[];
  showTarget?: boolean;
  onOpenTicket?: (key: string) => void;
  empty?: string;
}) {
  if (items.length === 0) return <p className="text-sm text-ink-500">{empty}</p>;
  return (
    <ol className="relative space-y-3 border-l border-ink-100 pl-4">
      {items.map((a) => {
        const quiet = QUIET.has(a.kind);
        const commit = a.meta && typeof a.meta.commit === "string" ? (a.meta.commit as string) : null;
        return (
          <li key={a.id} className="relative">
            <span
              className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-ink-50"
              style={{ backgroundColor: KIND_COLOR[a.kind] }}
            />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-500">
              <span className="font-semibold uppercase tracking-wide" style={{ color: KIND_COLOR[a.kind] }}>
                {ACTIVITY_LABELS[a.kind]}
              </span>
              {showTarget &&
                (a.ticket_key ? (
                  <button
                    type="button"
                    onClick={() => onOpenTicket?.(a.ticket_key!)}
                    className="min-w-0 truncate hover:underline"
                  >
                    <KeyBadge k={a.ticket_key} color={a.project_color} />{" "}
                    <span className="text-ink-700">{a.ticket_title}</span>
                  </button>
                ) : (
                  <KeyBadge k={a.project_key} color={a.project_color} />
                ))}
              <span>·</span>
              <span>{a.author}</span>
              <span title={formatDateTime(a.created_at)}>{timeAgo(a.created_at)}</span>
              {commit && <code className="rounded bg-ink-100 px-1 font-mono text-[10px] text-ink-700">{commit}</code>}
            </div>
            {a.body && !(a.kind === "created" && showTarget) && (
              <p
                className={`mt-0.5 whitespace-pre-wrap break-words ${
                  quiet ? "text-xs text-ink-500" : "text-sm text-ink-900"
                }`}
              >
                {a.body}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
