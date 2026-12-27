import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import { refresh } from "../store";
import { useToast } from "../context/ToastContext";
import type { HandoffVersion, Project } from "../types";
import { formatDateTime, timeAgo } from "../utils/format";
import { errorMessage, t } from "../i18n";

interface Draft {
  text: string;
  /** The version the text was edited from; the server refuses the save if it is no longer current. */
  base: number | null;
}

/** The project note: a few lines that belong to no single ticket, with its earlier versions. */
export function HandoffSection({ project: p, note }: { project: Project; note: HandoffVersion | null }) {
  const { showToast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [conflict, setConflict] = useState<HandoffVersion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HandoffVersion[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (!showHistory) return;
    api<{ versions: HandoffVersion[] }>(`/api/projects/${p.key}/handoff/history`)
      .then((d) => setHistory(d.versions))
      .catch((e) => setError(errorMessage(e)));
  }, [showHistory, p.key, note?.version]);

  function edit(next: Draft | null) {
    setDraft(next);
    setConflict(null);
    setError(null);
  }

  async function save() {
    if (!draft) return;
    try {
      await api(`/api/projects/${p.key}/handoff`, { method: "PUT", body: draft });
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
    try {
      await api(`/api/projects/${p.key}/handoff/restore`, {
        method: "POST",
        body: { version: v.version, base: note?.version ?? null },
      });
      setError(null);
      showToast(t("project.handoffRestored"));
    } catch (e) {
      setError(errorMessage(e, "errors.saveFailed"));
    }
    refresh();
  }

  return (
    <section className="rounded-2xl border border-ink-100 bg-surface p-4">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold text-ink-950">{t("project.handoff")}</h2>
        <span className="text-xs text-ink-500" title={note ? formatDateTime(note.created_at) : undefined}>
          {note ? `${timeAgo(note.created_at)}, ${note.author}` : t("project.handoffSubtitle")}
        </span>
        <div className="ml-auto flex gap-3 text-xs font-medium text-ink-500">
          <button onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory} className="hover:text-ink-900">
            {t("project.handoffHistory")}
          </button>
          {!draft && (
            <button
              onClick={() => edit({ text: note?.body ?? "", base: note?.version ?? null })}
              className="hover:text-ink-900"
            >
              {t("common.edit")}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-2 text-sm text-danger-text">
          {error}
        </p>
      )}

      {draft ? (
        <div>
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
            rows={5}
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
      ) : note ? (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-900">{note.body}</p>
      ) : (
        <p className="text-sm text-ink-500">{t("project.handoffEmpty")}</p>
      )}

      {showHistory && history && (
        <div className="mt-4 border-t border-ink-100 pt-3">
          {history.length === 0 && <p className="text-sm text-ink-500">{t("overview.emptyLog")}</p>}
          <ul className="max-h-[28rem] space-y-1 overflow-y-auto">
            {history.map((v) => {
              const isCurrent = v.version === note?.version;
              return (
                <li key={v.version}>
                  <details className="rounded-lg px-2 py-1 open:bg-ink-50">
                    <summary className="cursor-pointer text-xs text-ink-500">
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
