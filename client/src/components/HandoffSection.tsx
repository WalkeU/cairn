import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import { refresh } from "../store";
import { useToast } from "../context/ToastContext";
import type { HandoffBlock, HandoffVersion, Project } from "../types";
import { formatDateTime, timeAgo } from "../utils/format";
import { KeyBadge } from "./Badges";
import { errorMessage, t } from "../i18n";

const TICKET_KEY = /^[A-Z][A-Z0-9]*-\d+$/;

interface Draft {
  /** null: a new block, its thread is still being typed. */
  thread: string | null;
  text: string;
  /** The version the text was edited from; the server refuses the save if it is no longer current. */
  base: number | null;
}

function ThreadName({ thread, color, onOpenTicket }: { thread: string; color: string; onOpenTicket: (key: string) => void }) {
  if (!thread) return <span className="text-xs font-semibold text-ink-700">{t("project.handoffShared")}</span>;
  if (!TICKET_KEY.test(thread)) return <code className="font-mono text-xs font-semibold text-ink-700">{thread}</code>;
  return (
    <button type="button" onClick={() => onOpenTicket(thread)} className="hover:underline">
      <KeyBadge k={thread} color={color} />
    </button>
  );
}

export function HandoffSection({
  project: p,
  blocks,
  onOpenTicket,
}: {
  project: Project;
  blocks: HandoffBlock[];
  onOpenTicket: (key: string) => void;
}) {
  const { showToast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newThread, setNewThread] = useState("");
  const [conflict, setConflict] = useState<HandoffVersion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HandoffVersion[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const latest = blocks.reduce((max, b) => Math.max(max, b.version), 0);

  useEffect(() => {
    if (!showHistory) return;
    api<{ versions: HandoffVersion[] }>(`/api/projects/${p.key}/handoff/history`)
      .then((d) => setHistory(d.versions))
      .catch((e) => setError(errorMessage(e)));
    // The block count changes when one is cleared, the latest version when one is saved.
  }, [showHistory, p.key, latest, blocks.length]);

  function edit(next: Draft | null) {
    setDraft(next);
    setNewThread("");
    setConflict(null);
    setError(null);
  }

  async function save() {
    if (!draft) return;
    try {
      await api(`/api/projects/${p.key}/handoff`, {
        method: "PUT",
        body: { thread: draft.thread ?? newThread, text: draft.text, base: draft.base },
      });
    } catch (e) {
      const current = e instanceof ApiError && e.body?.error === "handoff_conflict" ? (e.body.current as HandoffVersion) : null;
      if (current) {
        // Show the other text; the next save builds on it.
        setConflict(current);
        setError(null);
        setDraft({ ...draft, base: current.version });
      } else {
        setError(errorMessage(e, "errors.saveFailed"));
      }
      return;
    }
    edit(null);
    showToast(t("project.handoffSaved"));
    refresh();
  }

  async function restore(v: HandoffVersion) {
    const base = blocks.find((b) => b.thread === v.thread)?.version ?? null;
    try {
      await api(`/api/projects/${p.key}/handoff/restore`, { method: "POST", body: { version: v.version, base } });
      setError(null);
      showToast(t("project.handoffRestored"));
    } catch (e) {
      setError(errorMessage(e, "errors.saveFailed"));
    }
    refresh();
  }

  const editor = draft && (
    <div>
      {draft.thread === null && (
        <input
          value={newThread}
          onChange={(e) => setNewThread(e.target.value)}
          aria-label={t("project.handoffThread")}
          placeholder={t("project.handoffThread")}
          className="mb-2 w-full rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 font-mono text-[13px] outline-none focus:border-brand-400"
        />
      )}
      {conflict && (
        <div role="alert" className="mb-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm text-ink-900">
          <p className="font-medium">{t("project.handoffConflict", { author: conflict.author })}</p>
          <p className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-[13px]">{conflict.body}</p>
        </div>
      )}
      <textarea
        autoFocus
        value={draft.text}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
          if (e.key === "Escape") edit(null);
        }}
        rows={8}
        aria-label={t("project.handoff")}
        placeholder={t("project.handoffPlaceholder")}
        className="w-full resize-y rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 font-mono text-[13px] leading-relaxed outline-none focus:border-brand-400"
      />
      <div className="mt-2 flex justify-end gap-2">
        <button onClick={() => edit(null)} className="px-3 py-1.5 text-xs font-medium text-ink-500">
          {t("common.cancel")}
        </button>
        <button
          onClick={save}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-on hover:bg-primary-hover"
        >
          {t("project.saveShortcut")}
        </button>
      </div>
    </div>
  );

  return (
    <section className="rounded-2xl border-2 bg-surface p-4" style={{ borderColor: `${p.color}55` }}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="font-display text-xl font-medium text-ink-950">{t("project.handoff")}</h2>
        <span className="text-xs text-ink-500">{t("project.handoffSubtitle")}</span>
        <div className="ml-auto flex gap-3 text-xs font-medium text-ink-500">
          <button onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory} className="hover:text-ink-900">
            {t("project.handoffHistory")}
          </button>
          {!draft && (
            <button onClick={() => edit({ thread: null, text: "", base: null })} className="hover:text-ink-900">
              {t("project.handoffNew")}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-2 text-sm text-danger-text">
          {error}
        </p>
      )}
      {draft?.thread === null && <div className="mb-4">{editor}</div>}
      {blocks.length === 0 && !draft && <p className="text-sm italic text-ink-500">{t("project.handoffEmpty")}</p>}

      <div className="divide-y divide-ink-100">
        {blocks.map((b) => (
          <div key={b.thread} className="py-3 first:pt-0 last:pb-0">
            <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
              <ThreadName thread={b.thread} color={p.color} onOpenTicket={onOpenTicket} />
              <span title={formatDateTime(b.created_at)}>
                {timeAgo(b.created_at)}, {b.author}
              </span>
              {!draft && (
                <button
                  onClick={() => edit({ thread: b.thread, text: b.body, base: b.version })}
                  className="ml-auto font-medium hover:text-ink-900"
                >
                  {t("common.edit")}
                </button>
              )}
            </div>
            {draft?.thread === b.thread ? (
              editor
            ) : (
              <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink-900">{b.body}</p>
            )}
          </div>
        ))}
        {/* The block being edited was cleared elsewhere meanwhile: keep the draft on screen. */}
        {draft && draft.thread !== null && !blocks.some((b) => b.thread === draft.thread) && (
          <div className="py-3">{editor}</div>
        )}
      </div>

      {showHistory && history && (
        <div className="mt-4 border-t border-ink-100 pt-3">
          <h3 className="mb-2 text-xs font-semibold text-ink-700">{t("project.handoffHistory")}</h3>
          {history.length === 0 && <p className="text-sm text-ink-500">{t("overview.emptyLog")}</p>}
          <ul className="max-h-[28rem] space-y-1 overflow-y-auto">
            {history.map((v) => {
              const isCurrent = blocks.some((b) => b.version === v.version);
              return (
                <li key={v.version}>
                  <details className="rounded-lg px-2 py-1 open:bg-ink-50">
                    <summary className="cursor-pointer text-xs text-ink-500">
                      <span className="font-mono font-semibold text-ink-700">{v.thread || t("project.handoffShared")}</span>{" "}
                      {formatDateTime(v.created_at)}, {v.author}
                      {" · "}
                      {v.body === null
                        ? t("project.handoffCleared")
                        : isCurrent
                          ? t("project.handoffCurrent")
                          : t("common.characters", { count: v.body.length })}
                    </summary>
                    {v.body !== null && (
                      <div className="pb-2 pt-2">
                        <p className="whitespace-pre-wrap break-words text-sm text-ink-900">{v.body}</p>
                        {!isCurrent && (
                          <button
                            onClick={() => restore(v)}
                            className="mt-2 rounded-md border border-ink-100 bg-surface px-2.5 py-1 text-xs font-medium text-ink-700 hover:border-ink-300"
                          >
                            {t("project.handoffRestore")}
                          </button>
                        )}
                      </div>
                    )}
                  </details>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
