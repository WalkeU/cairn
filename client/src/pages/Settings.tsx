import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { refresh, store, useStore } from "../store";
import { BOARD_STATUSES, STATUS_BY_KEY, type BoardColumns, type Settings as AppSettings } from "../types";
import { StatusDot } from "../components/Badges";
import { authErrorMessage, useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { formatDateTime, timeAgo } from "../utils/format";
import { copyText } from "../utils/clipboard";
import { PasswordField } from "./AuthScreens";
import { LANGUAGES, t, useLang } from "../i18n";

interface SessionInfo {
  id: number;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  user_agent: string | null;
  ip: string | null;
  current: boolean;
}

interface TokenInfo {
  id: number;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

const label = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-500";
const input =
  "w-full rounded-lg border border-ink-100 bg-ink-50/60 px-3.5 py-2.5 text-sm text-ink-900 outline-none transition focus:border-brand-400 focus:bg-surface focus:ring-2 focus:ring-brand-100";
const primary =
  "rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-on transition hover:bg-primary-hover disabled:opacity-60";
const ghost = "rounded-lg border border-ink-100 px-3 py-1.5 text-xs text-ink-700 transition hover:border-ink-300 hover:text-ink-950";
const danger = "rounded-lg px-2.5 py-1 text-xs text-danger-text transition hover:bg-danger/10";

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-ink-100 bg-surface p-5 shadow-card sm:p-6">
      <h2 className="font-display text-xl font-medium text-ink-950">{title}</h2>
      {hint && <p className="mt-1 text-sm text-ink-500">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** "Chrome · Windows" from a user agent, good enough to tell devices apart. */
function device(ua: string | null): string {
  if (!ua) return t("settings.unknownDevice");
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : ua.split(/[ /]/)[0];
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

const mcpUrl = () => `${window.location.origin}/mcp`;

/** Ready-to-paste MCP setup for each agent the owner uses. */
function mcpSnippets(token: string) {
  const url = mcpUrl();
  return [
    {
      label: t("settings.snippetClaudeCode"),
      text: `claude mcp add --transport http --scope user cairn "${url}" --header "Authorization: Bearer ${token}"`,
    },
    {
      label: "Codex (~/.codex/config.toml)",
      text: `[mcp_servers.cairn]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${token}" }`,
    },
    {
      label: t("settings.snippetHermes"),
      text: `  cairn:\n    url: "${url}"\n    headers:\n      Authorization: "Bearer ${token}"`,
    },
  ];
}

function CopyBox({ text }: { text: string }) {
  const { showToast } = useToast();
  return (
    <div className="flex items-start gap-2 rounded-lg border border-ink-100 bg-ink-50/60 p-2.5">
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-xs text-ink-900">{text}</code>
      <button
        type="button"
        className={ghost}
        onClick={() =>
          copyText(text).then((ok) =>
            ok ? showToast(t("settings.copied")) : showToast(t("settings.copyFailed"), "error")
          )
        }
      >
        {t("common.copy")}
      </button>
    </div>
  );
}

function PasswordSection() {
  const { showToast } = useToast();
  const { user } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (next.length < 12) return setError(t("settings.passwordTooShort"));
    if (next !== confirm) return setError(t("settings.passwordMismatch"));
    setBusy(true);
    try {
      const r = await api<{ revoked: number }>("/api/auth/password", {
        method: "POST",
        body: { current_password: current, new_password: next },
      });
      setCurrent("");
      setNext("");
      setConfirm("");
      showToast(
        r.revoked ? t("settings.passwordChangedRevoked", { count: r.revoked }) : t("settings.passwordChanged")
      );
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t("settings.passwordTitle")} hint={t("settings.passwordHint")}>
      <form onSubmit={submit} className="grid gap-3.5 sm:max-w-sm">
        <input type="text" autoComplete="username" className="hidden" readOnly value={user?.username ?? ""} />
        <div>
          <label className={label}>{t("settings.currentPassword")}</label>
          <PasswordField value={current} onChange={setCurrent} autoComplete="current-password" />
        </div>
        <div>
          <label className={label}>{t("settings.newPassword")}</label>
          <PasswordField value={next} onChange={setNext} autoComplete="new-password" placeholder={t("settings.newPasswordPlaceholder")} />
        </div>
        <div>
          <label className={label}>{t("settings.newPasswordAgain")}</label>
          <PasswordField value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </div>
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <div>
          <button type="submit" disabled={busy} className={primary}>
            {busy ? t("common.saving") : t("settings.changePassword")}
          </button>
        </div>
      </form>
    </Section>
  );
}

function SessionsSection() {
  const { showToast } = useToast();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const load = useCallback(() => {
    api<{ sessions: SessionInfo[] }>("/api/auth/sessions").then((d) => setSessions(d.sessions), () => setSessions([]));
  }, []);
  useEffect(load, [load]);

  async function revoke(s: SessionInfo) {
    const r = await api<{ current: boolean }>(`/api/auth/sessions/${s.id}`, { method: "DELETE" });
    if (r.current) return window.location.assign("/");
    showToast(t("settings.deviceSignedOut"));
    load();
  }

  async function revokeOthers() {
    const r = await api<{ revoked: number }>("/api/auth/sessions/revoke-others", { method: "POST" });
    showToast(t("settings.devicesSignedOut", { count: r.revoked }));
    load();
  }

  const others = sessions?.filter((s) => !s.current).length ?? 0;

  return (
    <Section title={t("settings.devicesTitle")} hint={t("settings.devicesHint")}>
      {!sessions ? (
        <p className="text-sm text-ink-500">{t("common.loading")}</p>
      ) : (
        <>
          <ul className="divide-y divide-ink-100">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink-900">
                    {device(s.user_agent)}
                    {s.current && (
                      <span className="ml-2 rounded bg-brand-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-600">
                        {t("settings.thisDevice")}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-ink-500">
                    {t("settings.lastSeen", { ago: timeAgo(s.last_seen_at), date: formatDateTime(s.created_at) })}
                    {s.ip ? ` · ${s.ip}` : ""}
                  </p>
                </div>
                <button type="button" className={danger} onClick={() => revoke(s)}>
                  {s.current ? t("settings.signOut") : t("settings.signOutDevice")}
                </button>
              </li>
            ))}
          </ul>
          {others > 0 && (
            <button type="button" className={`${ghost} mt-3`} onClick={revokeOthers}>
              {t("settings.signOutOthers", { count: others })}
            </button>
          )}
        </>
      )}
    </Section>
  );
}

const expiryOptions = () => [
  { label: t("settings.expiryNever"), days: null },
  { label: t("settings.expiry30"), days: 30 },
  { label: t("settings.expiry90"), days: 90 },
  { label: t("settings.expiry365"), days: 365 },
];

function TokensSection() {
  const { showToast } = useToast();
  const [tokens, setTokens] = useState<TokenInfo[] | null>(null);
  const [name, setName] = useState("claude-laptop");
  const [expiry, setExpiry] = useState<number | null>(null);
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [revoking, setRevoking] = useState<TokenInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ tokens: TokenInfo[] }>("/api/auth/tokens").then((d) => setTokens(d.tokens), () => setTokens([]));
  }, []);
  useEffect(load, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const r = await api<{ token: string; api_token: TokenInfo }>("/api/auth/tokens", {
        method: "POST",
        body: { name: name.trim(), expires_in_days: expiry },
      });
      setFresh({ name: r.api_token.name, token: r.token });
      load();
    } catch (err) {
      setError(authErrorMessage(err));
    }
  }

  async function revoke(tok: TokenInfo) {
    await api(`/api/auth/tokens/${tok.id}`, { method: "DELETE" });
    setRevoking(null);
    if (fresh && tok.name === fresh.name) setFresh(null);
    showToast(t("settings.revoked", { name: tok.name }));
    load();
  }

  return (
    <Section
      title={t("settings.tokensTitle")}
      hint={t("settings.tokensHint")}
    >
      {fresh && (
        <div className="mb-5 rounded-xl border border-brand-400/50 bg-brand-500/5 p-4 animate-fade-in">
          <p className="mb-2 text-sm font-medium text-ink-950">
            {t("settings.freshToken", { name: fresh.name })}
          </p>
          <CopyBox text={fresh.token} />
          {mcpSnippets(fresh.token).map((s) => (
            <div key={s.label}>
              <p className="mb-1.5 mt-3 text-xs text-ink-500">{s.label}:</p>
              <CopyBox text={s.text} />
            </div>
          ))}
          <p className="mt-3 text-[11px] text-ink-500">
            {t("settings.tokenTip")}
          </p>
          <button type="button" className={`${ghost} mt-3`} onClick={() => setFresh(null)}>
            {t("settings.copiedIt")}
          </button>
        </div>
      )}

      <form onSubmit={create} className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1">
          <label className={label}>{t("settings.tokenName")}</label>
          <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className={input} />
        </div>
        <div>
          <label className={label}>{t("settings.expiry")}</label>
          <select
            value={expiry ?? ""}
            onChange={(e) => setExpiry(e.target.value ? Number(e.target.value) : null)}
            className={`${input} w-auto`}
          >
            {expiryOptions().map((x) => (
              <option key={x.label} value={x.days ?? ""}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={primary}>
          {t("settings.newToken")}
        </button>
      </form>
      {error && <p role="alert" className="-mt-3 mb-4 text-sm text-danger-text">{error}</p>}

      {!tokens ? (
        <p className="text-sm text-ink-500">{t("common.loading")}</p>
      ) : tokens.length === 0 ? (
        <p className="text-sm text-ink-500">{t("settings.noTokens")}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {tokens.map((tok) => {
            const expired = tok.expires_at !== null && new Date(tok.expires_at).getTime() < Date.now();
            return (
              <li key={tok.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink-900">
                    {tok.name} <span className="font-mono text-xs text-ink-500">{tok.prefix}…</span>
                    {expired && <span className="ml-2 text-xs text-danger-text">{t("settings.expired")}</span>}
                  </p>
                  <p className="text-xs text-ink-500">
                    {tok.last_used_at ? t("settings.usedAgo", { ago: timeAgo(tok.last_used_at) }) : t("settings.neverUsed")}
                    {" · "}
                    {t("settings.tokenCreated", { date: formatDateTime(tok.created_at) })}
                    {tok.expires_at && !expired
                      ? ` · ${t("settings.tokenExpires", { date: formatDateTime(tok.expires_at) })}`
                      : ""}
                  </p>
                </div>
                <button type="button" className={danger} onClick={() => setRevoking(tok)}>
                  {t("settings.revoke")}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {revoking && (
        <ConfirmDialog
          title={t("settings.revokeTitle", { name: revoking.name })}
          message={t("settings.revokeMessage")}
          confirmLabel={t("settings.revoke")}
          danger
          onConfirm={() => revoke(revoking)}
          onCancel={() => setRevoking(null)}
        />
      )}
    </Section>
  );
}

function TagsToggle() {
  const { showToast } = useToast();
  const { settings } = useStore();
  const [busy, setBusy] = useState(false);
  const on = settings.tags_enabled;

  async function flip() {
    setBusy(true);
    try {
      const r = await api<{ settings: AppSettings }>("/api/settings", { method: "PUT", body: { tags_enabled: !on } });
      store.setSettings(r.settings);
      showToast(r.settings.tags_enabled ? t("settings.tagsOn") : t("settings.tagsOff"));
    } catch {
      showToast(t("errors.saveFailed"), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title={t("settings.tagsTitle")}
      hint={t("settings.tagsHint")}
    >
      <label className="flex cursor-pointer items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          disabled={busy}
          onClick={flip}
          className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-60 ${on ? "bg-brand-500" : "bg-ink-300"}`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-card transition-all ${on ? "left-[22px]" : "left-0.5"}`}
          />
        </button>
        <span className="text-sm text-ink-900">{on ? t("settings.tagsOn") : t("settings.tagsOff")}</span>
      </label>
    </Section>
  );
}

const columnOptions = (): { value: BoardColumns; label: string }[] => [
  { value: "fit", label: t("settings.columnsFit") },
  { value: "auto", label: t("settings.columnsAuto") },
  { value: 2, label: "2" },
  { value: 3, label: "3" },
  { value: 4, label: "4" },
  { value: 5, label: "5" },
  { value: 6, label: t("settings.columnsSix") },
];

function ColumnWidthChoice() {
  const { showToast } = useToast();
  const { settings } = useStore();
  const [busy, setBusy] = useState(false);
  const current = settings.board_columns;

  async function choose(value: BoardColumns) {
    if (value === current) return;
    setBusy(true);
    try {
      const r = await api<{ settings: AppSettings }>("/api/settings", { method: "PUT", body: { board_columns: value } });
      store.setSettings(r.settings);
      showToast(t("settings.saved"));
    } catch {
      showToast(t("errors.saveFailed"), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t("settings.columnWidth")} hint={t("settings.columnWidthHint")}>
      <div role="radiogroup" aria-label={t("settings.columnWidth")} className="flex flex-wrap gap-1 rounded-xl border border-ink-100 bg-ink-50/60 p-1">
        {columnOptions().map((o) => {
          const on = o.value === current;
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy}
              onClick={() => choose(o.value)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-60 ${
                on ? "bg-primary text-primary-on shadow-card" : "text-ink-500 hover:bg-surface hover:text-ink-900"
              } ${typeof o.value === "number" && o.value < 6 ? "min-w-[2.25rem]" : ""}`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </Section>
  );
}

function BoardSection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { showToast } = useToast();
  const { settings } = useStore();
  const [days, setDays] = useState(String(settings.done_archive_days));
  const [saved, setSaved] = useState(String(settings.done_archive_days));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Follow the store until the user starts editing (it may load after the first render).
  useEffect(() => {
    if (days === saved) {
      setDays(String(settings.done_archive_days));
      setSaved(String(settings.done_archive_days));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.done_archive_days]);

  useEffect(() => {
    onDirtyChange(days !== saved);
  }, [days, saved, onDirtyChange]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 365) return setError(t("settings.daysOutOfRange"));
    setBusy(true);
    try {
      const r = await api<{ settings: AppSettings }>("/api/settings", {
        method: "PUT",
        body: { done_archive_days: n },
      });
      store.setSettings(r.settings);
      setDays(String(r.settings.done_archive_days));
      setSaved(String(r.settings.done_archive_days));
      showToast(t("settings.saved"));
    } catch {
      setError(t("errors.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5">
      <Section
        title={t("settings.autoArchiveTitle")}
        hint={t("settings.autoArchiveHint")}
      >
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <div>
            <label className={label} htmlFor="done-days">
              {t("settings.days")}
            </label>
            <input
              id="done-days"
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className={`${input} w-28`}
            />
          </div>
          <button type="submit" disabled={busy || days === saved} className={primary}>
            {busy ? t("common.saving") : t("common.save")}
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger-text">
            {error}
          </p>
        )}
      </Section>

      <ColumnWidthChoice />

      <TagsToggle />

      <Section
        title={t("settings.columnsTitle")}
        hint={t("settings.columnsHint")}
      >
        <ul className="divide-y divide-ink-100">
          {["backlog" as const, ...BOARD_STATUSES, "dropped" as const].map((k) => (
            <li key={k} className="flex items-center gap-3 py-2">
              <StatusDot status={k} />
              <span className="w-20 text-sm font-medium text-ink-900">{STATUS_BY_KEY[k].label}</span>
              <span className="text-sm text-ink-500">
                {STATUS_BY_KEY[k].hint}
                {k === "dropped"
                  ? ` ${t("settings.archiveTabNote")}`
                  : k === "backlog"
                    ? ` ${t("settings.backlogTabNote")}`
                    : ""}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function GeneralSection() {
  const { lang, setLang } = useLang();
  return (
    <Section title={t("settings.language")} hint={t("settings.languageHint")}>
      <div
        role="radiogroup"
        aria-label={t("settings.language")}
        className="inline-flex flex-wrap gap-1 rounded-xl border border-ink-100 bg-ink-50/60 p-1"
      >
        {LANGUAGES.map((l) => {
          const on = l.key === lang;
          return (
            <button
              key={l.key}
              type="button"
              role="radio"
              aria-checked={on}
              lang={l.key}
              onClick={() => setLang(l.key)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                on ? "bg-primary text-primary-on shadow-card" : "text-ink-500 hover:bg-surface hover:text-ink-900"
              }`}
            >
              {l.label}
            </button>
          );
        })}
      </div>
    </Section>
  );
}

function ReminderSection() {
  const { settings } = useStore();
  const { showToast } = useToast();
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  async function save(body: Partial<Pick<AppSettings, "reminder_hour" | "time_zone">>) {
    try {
      const d = await api<{ settings: AppSettings }>("/api/settings", { method: "PUT", body });
      store.setSettings(d.settings);
      showToast(t("settings.saved"));
      refresh();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t("errors.saveFailed"), "error");
    }
  }
  return (
    <Section title={t("settings.remindersTitle")} hint={t("settings.remindersHint")}>
      <label className="flex flex-wrap items-center gap-2 text-sm text-ink-700">
        {t("settings.reminderHour")}
        <select
          value={settings.reminder_hour}
          onChange={(e) => save({ reminder_hour: Number(e.target.value) })}
          className="rounded-lg border border-ink-100 bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-brand-400"
        >
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {`${String(h).padStart(2, "0")}:00`}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
        {t("settings.timeZone", { zone: settings.time_zone || own })}
        {settings.time_zone && settings.time_zone !== own && (
          <button type="button" onClick={() => save({ time_zone: own })} className="font-medium text-brand-600 hover:underline">
            {t("settings.useOwnZone", { zone: own })}
          </button>
        )}
      </p>
    </Section>
  );
}

/** "Cairn v0.4.0" from the public /healthz, fetched once per visit. Silent if it fails. */
function VersionFooter() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/healthz", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { version?: unknown } | null) => {
        if (alive && typeof d?.version === "string") setVersion(d.version);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!version) return null;
  return <p className="mt-8 text-center text-xs text-ink-500">Cairn v{version}</p>;
}

type TabKey = "general" | "board" | "tokens" | "devices" | "password" | "mcp";

/** The tab keys used to be Hungarian: keep old links working. */
const LEGACY_TABS: Record<string, TabKey> = {
  tabla: "board",
  tokenek: "tokens",
  eszkozok: "devices",
  jelszo: "password",
};

export default function Settings() {
  const { enabled, user, logout } = useAuth();
  const [params, setParams] = useSearchParams();
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<TabKey | null>(null);

  const tabs: { key: TabKey; label: string }[] = enabled
    ? [
        { key: "general", label: t("settings.tabGeneral") },
        { key: "board", label: t("settings.tabBoard") },
        { key: "tokens", label: t("settings.tabTokens") },
        { key: "devices", label: t("settings.tabDevices") },
        { key: "password", label: t("settings.tabPassword") },
      ]
    : [
        { key: "general", label: t("settings.tabGeneral") },
        { key: "board", label: t("settings.tabBoard") },
        { key: "mcp", label: t("settings.tabMcp") },
      ];
  const raw = params.get("tab");
  const requested = raw && raw in LEGACY_TABS ? LEGACY_TABS[raw] : raw;
  const tab: TabKey = tabs.find((x) => x.key === requested)?.key ?? "general";

  const go = (key: TabKey) => {
    setDirty(false);
    setPendingTab(null);
    setParams(key === "general" ? {} : { tab: key }, { replace: true });
  };
  const choose = (key: TabKey) => {
    if (key === tab) return;
    if (dirty) setPendingTab(key);
    else go(key);
  };

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-3 py-6 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-medium text-ink-950">{t("settings.title")}</h1>
          <p className="mt-1 text-sm text-ink-500">
            {enabled ? (
              <>
                {t("settings.signedInAs")} <span className="text-ink-900">{user?.username}</span>
              </>
            ) : (
              t("settings.authOff")
            )}
          </p>
        </div>
        {enabled && (
          <button type="button" className={ghost} onClick={logout}>
            {t("settings.signOut")}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <nav
          aria-label={t("settings.title")}
          className="-mx-3 flex gap-1 overflow-x-auto px-3 sm:sticky sm:top-4 sm:mx-0 sm:w-48 sm:shrink-0 sm:flex-col sm:overflow-visible sm:px-0"
        >
          {tabs.map((x) => (
            <button
              key={x.key}
              type="button"
              onClick={() => choose(x.key)}
              aria-current={tab === x.key ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                tab === x.key ? "bg-surface text-ink-950 shadow-card" : "text-ink-500 hover:bg-ink-50 hover:text-ink-900"
              }`}
            >
              {x.label}
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1">
          {tab === "general" && (
            <div className="space-y-5">
              <GeneralSection />
              <ReminderSection />
            </div>
          )}
          {tab === "board" && <BoardSection onDirtyChange={setDirty} />}
          {tab === "tokens" && <TokensSection />}
          {tab === "devices" && <SessionsSection />}
          {tab === "password" && <PasswordSection />}
          {tab === "mcp" && (
            <Section
              title={t("settings.authOffTitle")}
              hint={t("settings.authOffHint")}
            >
              <p className="mb-1.5 text-xs text-ink-500">{t("settings.mcpWithoutToken")}</p>
              <CopyBox text={`claude mcp add --transport http --scope user cairn "${mcpUrl()}?client=claude-laptop"`} />
            </Section>
          )}
        </div>
      </div>

      <VersionFooter />

      {pendingTab && (
        <ConfirmDialog
          title={t("settings.unsavedTitle")}
          message={t("settings.unsavedMessage")}
          confirmLabel={t("settings.discard")}
          danger
          onConfirm={() => go(pendingTab)}
          onCancel={() => setPendingTab(null)}
        />
      )}
    </main>
  );
}
