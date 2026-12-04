import { useState, type FormEvent, type ReactNode } from "react";
import { authErrorMessage, useAuth } from "../context/AuthContext";
import { refresh } from "../store";
import { LANGUAGES, t, useLang } from "../i18n";

const label = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-500";
const input =
  "w-full rounded-lg border border-ink-100 bg-ink-50/60 px-3.5 py-2.5 text-sm text-ink-900 outline-none transition focus:border-brand-400 focus:bg-surface focus:ring-2 focus:ring-brand-100";

export function CairnMark({ className = "h-6 w-6" }: { className?: string }) {
  // Trail signpost: two identical boards, mirrored. The light board follows the
  // ink color, so it is light in the dark top bar and dark on light pages.
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect x="28" y="8" width="8" height="48" rx="2" className="fill-ink-500" />
      <path d="M12 12h32l8 6-8 6H12Z" className="fill-brand-500" />
      <path d="M52 28H20l-8 6 8 6h32Z" className="fill-ink-950" />
    </svg>
  );
}

function Shell({ subtitle, children }: { subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm animate-rise-in">
        <div className="mb-8 flex flex-col items-center gap-2 text-center">
          <CairnMark className="h-10 w-10" />
          <h1 className="font-display text-3xl font-medium text-ink-950">Cairn</h1>
          <p className="text-sm text-ink-500">{subtitle}</p>
        </div>
        {children}
        <LanguageSwitcher />
      </div>
    </div>
  );
}

/** Small English / Magyar toggle under the auth card. */
function LanguageSwitcher() {
  const { lang, setLang } = useLang();
  return (
    <div role="group" aria-label={t("auth.language")} className="mt-6 flex items-center justify-center gap-1 text-xs">
      {LANGUAGES.map((l, i) => (
        <span key={l.key} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden className="text-ink-300">·</span>}
          <button
            type="button"
            lang={l.key}
            onClick={() => setLang(l.key)}
            aria-pressed={lang === l.key}
            className={`rounded px-1.5 py-0.5 transition ${
              lang === l.key ? "font-medium text-ink-900" : "text-ink-500 hover:text-brand-600"
            }`}
          >
            {l.label}
          </button>
        </span>
      ))}
    </div>
  );
}

export function PasswordField({
  value,
  onChange,
  autoComplete,
  autoFocus,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        type={show ? "text" : "password"}
        required
        value={value}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${input} pr-16`}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-2 my-auto h-7 rounded px-2 text-xs text-ink-500 hover:bg-ink-100 hover:text-ink-900"
      >
        {show ? t("auth.hide") : t("auth.show")}
      </button>
    </div>
  );
}

function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div role="alert" className="mb-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger-text animate-fade-in">
      {error}
    </div>
  );
}

const submitCls =
  "w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-on transition hover:bg-primary-hover disabled:opacity-60";
const card = "rounded-2xl border border-ink-100 bg-surface p-7 shadow-card";

export function LoginScreen({ expired }: { expired?: boolean }) {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(username, password);
      refresh().catch(() => undefined);
    } catch (err) {
      setError(authErrorMessage(err));
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell subtitle={t("auth.tagline")}>
      <form onSubmit={submit} className={card}>
        {expired && !error && (
          <p className="mb-4 rounded-lg bg-ink-100/70 px-3 py-2 text-sm text-ink-700">{t("auth.sessionExpired")}</p>
        )}
        <div className="mb-4">
          <label htmlFor="login-user" className={label}>{t("auth.username")}</label>
          <input
            id="login-user"
            required
            autoFocus
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={input}
          />
        </div>
        <div className="mb-5">
          <label className={label}>{t("auth.password")}</label>
          <PasswordField value={password} onChange={setPassword} autoComplete="current-password" />
        </div>
        <ErrorBox error={error} />
        <button type="submit" disabled={busy} className={submitCls}>
          {busy ? t("auth.signingIn") : t("auth.signIn")}
        </button>
      </form>
    </Shell>
  );
}

export function SetupScreen() {
  const { setup } = useAuth();
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 12) return setError(t("auth.passwordTooShort"));
    if (password !== confirm) return setError(t("auth.passwordMismatch"));
    setBusy(true);
    try {
      await setup(code, username, password);
      refresh().catch(() => undefined);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const [hintBefore, hintAfter = ""] = t("auth.setupCodeHint").split("{command}");

  return (
    <Shell subtitle={t("auth.setupSubtitle")}>
      <form onSubmit={submit} className={card}>
        <div className="mb-4">
          <label htmlFor="setup-code" className={label}>{t("auth.setupCode")}</label>
          <input
            id="setup-code"
            required
            autoFocus
            autoComplete="one-time-code"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ABCD-EFGH-JKLM-NPQR"
            className={`${input} font-mono uppercase`}
          />
          <p className="mt-1 text-[11px] text-ink-500">
            {hintBefore}
            <span className="font-mono">docker compose logs cairn</span>
            {hintAfter}
          </p>
        </div>
        <div className="mb-4">
          <label htmlFor="setup-user" className={label}>{t("auth.username")}</label>
          <input
            id="setup-user"
            required
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={input}
          />
        </div>
        <div className="mb-4">
          <label className={label}>{t("auth.password")}</label>
          <PasswordField value={password} onChange={setPassword} autoComplete="new-password" placeholder={t("auth.passwordPlaceholder")} />
        </div>
        <div className="mb-5">
          <label className={label}>{t("auth.passwordAgain")}</label>
          <PasswordField value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </div>
        <ErrorBox error={error} />
        <button type="submit" disabled={busy} className={submitCls}>
          {busy ? t("auth.creatingAccount") : t("auth.createAccount")}
        </button>
      </form>
    </Shell>
  );
}
