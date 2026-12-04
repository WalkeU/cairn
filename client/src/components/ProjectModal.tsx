import { FormEvent, useState } from "react";
import { api, ApiError } from "../api/client";
import { store } from "../store";
import { PROJECT_COLORS, type Project } from "../types";
import { useEscapeToClose } from "../hooks/useEscapeToClose";
import { t } from "../i18n";

export function ProjectModal({
  project,
  onClose,
  onSaved,
}: {
  project?: Project;
  onClose: () => void;
  onSaved: (p: Project) => void;
}) {
  useEscapeToClose(onClose);
  const editing = !!project;
  const [key, setKey] = useState(project?.key ?? "");
  const [name, setName] = useState(project?.name ?? "");
  const [remotes, setRemotes] = useState((project?.remotes ?? []).join("\n"));
  const [description, setDescription] = useState(project?.description ?? "");
  const [color, setColor] = useState(project?.color ?? PROJECT_COLORS[0]);
  const general = !!project?.is_general;
  // Keep a color that is not in the palette (the general project's grey) selectable.
  const colors: readonly string[] =
    project && !(PROJECT_COLORS as readonly string[]).includes(project.color)
      ? [...PROJECT_COLORS, project.color]
      : PROJECT_COLORS;
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const body = {
        name: name.trim(),
        // The general project has no git remote.
        remotes: general
          ? undefined
          : remotes
              .split(/[\n,]+/)
              .map((r) => r.trim())
              .filter(Boolean),
        description: description.trim() || null,
        color,
      };
      const d = editing
        ? await api<{ project: Project }>(`/api/projects/${project!.key}`, { method: "PATCH", body })
        : await api<{ project: Project }>("/api/projects", { method: "POST", body: { ...body, key: key.trim() } });
      store.upsertProject(d.project);
      onSaved(d.project);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.body?.details
            ? t("project.checkFields")
            : err.message
          : t("errors.saveFailed")
      );
    }
  }

  const label = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-500";
  const input =
    "w-full rounded-lg border border-ink-100 bg-ink-50/60 px-3.5 py-2.5 text-sm outline-none transition focus:border-brand-400 focus:bg-surface focus:ring-2 focus:ring-brand-100";

  return (
    <>
      <div className="fixed inset-0 z-50 bg-night/25 animate-fade-in" onClick={onClose} />
      <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center px-4">
        <form
          onSubmit={submit}
          className="pointer-events-auto w-full max-w-md animate-rise-in rounded-2xl border border-ink-100 bg-surface p-6 shadow-panel"
        >
          <h2 className="mb-4 font-display text-xl font-medium text-ink-950">
            {editing ? t("project.settingsTitle", { key: project!.key }) : t("project.newProject")}
          </h2>

          {!editing && (
            <div className="mb-3.5">
              <label className={label}>{t("project.key")}</label>
              <input
                autoFocus
                value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                placeholder="SHOP"
                maxLength={16}
                className={`${input} font-mono`}
              />
              <p className="mt-1 text-[11px] text-ink-500">
                {t("project.keyHint", { key: key || t("project.keyFallback") })}
              </p>
            </div>
          )}

          <div className="mb-3.5">
            <label className={label}>{t("project.name")}</label>
            <input autoFocus={editing} value={name} onChange={(e) => setName(e.target.value)} className={input} />
          </div>

          {!general && (
          <div className="mb-3.5">
            <label className={label}>{t("project.remotes")}</label>
            <textarea
              value={remotes}
              onChange={(e) => setRemotes(e.target.value)}
              rows={2}
              placeholder={"acme/shop\nhttps://git.example.com/acme/shop"}
              className={`${input} font-mono text-xs`}
            />
            <p className="mt-1 text-[11px] text-ink-500">
              {t("project.remotesHint")}
            </p>
          </div>
          )}

          <div className="mb-3.5">
            <label className={label}>{t("project.description")}</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={input} />
          </div>

          <div className="mb-5">
            <label className={label}>{t("project.color")}</label>
            <div className="flex gap-2">
              {colors.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setColor(c)}
                  aria-label={c}
                  className="h-7 w-7 rounded-full transition"
                  style={{
                    backgroundColor: c,
                    boxShadow: color === c ? `0 0 0 2px rgb(var(--surface)), 0 0 0 4px ${c}` : undefined,
                  }}
                />
              ))}
            </div>
          </div>

          {error && <div className="mb-3 rounded-lg bg-urgent/10 px-3 py-2 text-sm text-urgent">{error}</div>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3.5 py-2 text-sm font-medium text-ink-500 hover:text-ink-900">
              {t("common.cancel")}
            </button>
            <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-on transition hover:bg-primary-hover">
              {editing ? t("common.save") : t("common.create")}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
