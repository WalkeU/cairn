import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useStore } from "../store";
import { useUi } from "../context/UiContext";
import type { Activity } from "../types";
import { ActivityList } from "../components/ActivityList";
import { Chip } from "../components/Badges";
import { t } from "../i18n";

export default function Log() {
  const { projects, version } = useStore();
  const { openTicket } = useUi();
  const [selected, setSelected] = useState<string[]>([]);
  const [quiet, setQuiet] = useState(false);
  const [items, setItems] = useState<Activity[]>([]);

  useEffect(() => {
    const p = selected.length ? `&project=${selected.join(",")}` : "";
    api<{ activity: Activity[] }>(`/api/activity?limit=300${p}`).then((d) => setItems(d.activity));
  }, [selected, version]);

  const shown = quiet ? items : items.filter((a) => a.kind !== "status" && a.kind !== "created");

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-3 py-6 sm:px-6">
      <h1 className="mb-1 font-display text-3xl font-medium text-ink-950">{t("overview.log")}</h1>
      <p className="mb-4 text-sm text-ink-500">{t("overview.logIntro")}</p>
      <div className="mb-6 flex flex-wrap items-center gap-1.5">
        {projects.map((p) => (
          <Chip
            key={p.id}
            active={selected.includes(p.key)}
            color={p.color}
            onClick={() =>
              setSelected((s) => (s.includes(p.key) ? s.filter((x) => x !== p.key) : [...s, p.key]))
            }
          >
            <span className="font-mono">{p.key}</span>
          </Chip>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-ink-700">
          <input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} className="accent-brand-600" />
          {t("overview.includeStatus")}
        </label>
      </div>
      <ActivityList items={shown} onOpenTicket={openTicket} />
    </main>
  );
}
