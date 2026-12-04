import { tint } from "../utils/color";
import { DEFAULT_PRIORITY, PRIORITY_BY_VALUE, STATUS_BY_KEY, TYPE_BY_KEY, type Status, type TicketType } from "../types";

export function KeyBadge({ k, color, className = "" }: { k: string; color: string; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold tracking-tight ${className}`}
      style={{ color }}
    >
      <span className="h-1.5 w-1.5 rounded-sm" style={{ backgroundColor: color }} />
      {k}
    </span>
  );
}

export function PriorityBadge({ value, withHint }: { value: number; withHint?: boolean }) {
  const p = PRIORITY_BY_VALUE[value] ?? PRIORITY_BY_VALUE[DEFAULT_PRIORITY];
  // P1 and P2 (the two most urgent) are filled, the rest outlined.
  const filled = p.value <= 2;
  return (
    <span
      title={`${p.label}: ${p.hint}`}
      className="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none"
      style={{
        color: filled ? "rgb(var(--on-accent))" : p.color,
        backgroundColor: filled ? p.color : "transparent",
        boxShadow: filled ? undefined : `inset 0 0 0 1px ${p.color}`,
      }}
    >
      {p.label}
      {withHint && <span className="ml-1 font-sans font-medium">{p.hint}</span>}
    </span>
  );
}

export function TypeBadge({ type, withLabel }: { type: TicketType; withLabel?: boolean }) {
  const t = TYPE_BY_KEY[type];
  return (
    <span
      title={t.label}
      className={`inline-flex shrink-0 items-center gap-1 text-[11px] text-ink-500 ${
        type === "bug" ? "text-urgent" : ""
      }`}
    >
      <span aria-hidden>{t.glyph}</span>
      {withLabel && t.label}
    </span>
  );
}

export function StatusDot({ status, size = 8 }: { status: Status; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: STATUS_BY_KEY[status].accent }}
    />
  );
}

export function Chip({
  active,
  color,
  onClick,
  children,
  title,
}: {
  active: boolean;
  color?: string;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  const c = color ?? "rgb(var(--ink-700))";
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium leading-none transition"
      style={{
        borderColor: active ? c : "rgb(var(--ink-100))",
        backgroundColor: active ? (color ? tint(color, 12) : "rgb(var(--ink-100))") : "rgb(var(--surface))",
        color: active ? c : "rgb(var(--ink-700))",
      }}
    >
      {children}
    </button>
  );
}
