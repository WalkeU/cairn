import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { BoardColumns } from "../types";
import { t } from "../i18n";

/** Below this width the board always shows one column per screen. */
const MOBILE_QUERY = "(max-width: 639px)";

function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => setMobile(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return mobile;
}

/**
 * Sizing of one board column for the chosen setting. Widths are CSS calc()s of
 * the scroll container, so they follow resizes without measuring.
 */
export function useColumnSizing(setting: BoardColumns): { className: string; style?: React.CSSProperties } {
  const mobile = useIsMobile();
  if (mobile) return { className: "w-full shrink-0" };
  if (setting === "fit") return { className: "min-w-[200px] max-w-[400px] flex-1 shrink" };
  if (setting === "auto") return { className: "w-[288px] shrink-0" };
  // gap-5 = 20px between columns
  return { className: "shrink-0", style: { width: `max(220px, calc((100% - ${(setting - 1) * 20}px) / ${setting}))` } };
}

interface ColumnInfo {
  key: string;
  label: string;
  accent: string;
}

function Arrow({ dir, disabled, onClick }: { dir: "left" | "right"; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === "left" ? t("board.prevColumns") : t("board.nextColumns")}
      title={dir === "left" ? t("board.prevColumns") : t("board.nextColumns")}
      className="flex h-7 w-7 items-center justify-center rounded-lg border border-ink-100 bg-surface text-ink-700 transition hover:border-ink-300 hover:text-ink-950 disabled:pointer-events-none disabled:opacity-40"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d={dir === "left" ? "M12 5l-5 5 5 5" : "M8 5l5 5-5 5"} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/**
 * Horizontal scroll container for the board columns: scroll-snap to column
 * starts, plus paging arrows and a column indicator when the columns overflow.
 * Those replace the native scrollbar, which would float mid-page under short columns.
 * Snapping is switched off while a card is dragged, so dnd-kit's edge
 * auto-scroll is not pulled back to a snap point.
 */
export function BoardScroller({
  columns,
  dragging,
  children,
}: {
  columns: ColumnInfo[];
  dragging: boolean;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [visible, setVisible] = useState<boolean[]>([]);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);

  const cols = useCallback(() => Array.from(rowRef.current?.children ?? []) as HTMLElement[], []);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft;
    const right = left + el.clientWidth;
    setOverflow(el.scrollWidth > el.clientWidth + 1);
    setAtStart(left <= 1);
    setAtEnd(right >= el.scrollWidth - 1);
    setVisible(
      cols().map((c) => {
        const overlap = Math.min(right, c.offsetLeft + c.offsetWidth) - Math.max(left, c.offsetLeft);
        return overlap >= c.offsetWidth * 0.6;
      })
    );
  }, [cols]);

  useLayoutEffect(() => {
    measure();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (rowRef.current) ro.observe(rowRef.current);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure]);

  function scrollToCol(i: number) {
    const el = scrollRef.current;
    const c = cols()[i];
    if (el && c) el.scrollTo({ left: c.offsetLeft, behavior: "smooth" });
  }

  /** Page by one screen: the first column cut off on that side becomes fully visible. */
  function page(dir: 1 | -1) {
    const el = scrollRef.current;
    if (!el) return;
    const list = cols();
    const left = el.scrollLeft;
    if (dir === 1) {
      const right = left + el.clientWidth;
      const i = list.findIndex((c) => c.offsetLeft + c.offsetWidth > right + 1);
      if (i !== -1) scrollToCol(i);
    } else {
      const target = left - el.clientWidth;
      const i = list.findIndex((c) => c.offsetLeft >= target - 1);
      scrollToCol(Math.max(0, i));
    }
  }

  return (
    <div className="mx-auto max-w-[1500px]">
      {overflow && (
        <div className="mb-3 flex items-center justify-end gap-2">
          <Arrow dir="left" disabled={atStart} onClick={() => page(-1)} />
          <div className="flex items-center gap-1 px-1" role="group" aria-label={t("board.columns")}>
            {columns.map((c, i) => (
              <button
                key={c.key}
                type="button"
                onClick={() => scrollToCol(i)}
                title={c.label}
                aria-label={c.label}
                aria-current={visible[i] ? "true" : undefined}
                className="flex h-6 items-center justify-center px-0.5"
              >
                <span
                  className={`block h-1.5 rounded-full transition-all ${visible[i] ? "w-4" : "w-1.5 opacity-35"}`}
                  style={{ backgroundColor: c.accent }}
                />
              </button>
            ))}
          </div>
          <Arrow dir="right" disabled={atEnd} onClick={() => page(1)} />
        </div>
      )}
      <div
        ref={scrollRef}
        className={`scrollbar-none relative overflow-x-auto overscroll-x-contain pb-2 ${dragging ? "snap-none" : "snap-x snap-mandatory"}`}
      >
        <div ref={rowRef} className="flex gap-4 sm:gap-5">
          {children}
        </div>
      </div>
    </div>
  );
}
