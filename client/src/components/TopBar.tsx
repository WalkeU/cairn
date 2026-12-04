import { Link, useLocation } from "react-router-dom";
import { useTheme } from "../context/ThemeContext";
import { CairnMark } from "../pages/AuthScreens";
import { t } from "../i18n";

function NavLink({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition"
      style={{
        color: active ? "rgb(var(--nav-active-text))" : "rgb(var(--ink-500))",
        backgroundColor: active ? "rgb(var(--nav-active-bg))" : "transparent",
      }}
    >
      {label}
    </Link>
  );
}

export function TopBar({ onNew, onPalette }: { onNew: () => void; onPalette: () => void }) {
  const location = useLocation();
  const { theme, setTheme } = useTheme();
  const path = location.pathname;

  return (
    <header className="app-header sticky top-0 z-20 border-b border-ink-100 bg-header/85 backdrop-blur">
      <div className="mx-auto flex max-w-[1500px] items-center gap-3 px-3 py-2.5 sm:gap-5 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2">
          <CairnMark />
          <span className="font-display text-xl font-medium text-ink-950">Cairn</span>
        </Link>

        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto">
          <NavLink to="/" label={t("layout.navOverview")} active={path === "/"} />
          <NavLink to="/board" label={t("layout.navBoard")} active={path === "/board"} />
          <NavLink to="/log" label={t("layout.navLog")} active={path === "/log"} />
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            onClick={onPalette}
            className="hidden items-center gap-2 rounded-lg border border-ink-100 bg-surface px-3 py-1.5 text-sm text-ink-500 transition hover:border-ink-300 md:flex"
          >
            {t("layout.jumpToTicket")}
            <kbd className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[10px] text-ink-700">Ctrl K</kbd>
          </button>
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={t("layout.toggleTheme")}
            title={t("layout.themeTitle")}
            className="rounded-lg p-2 text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
          <Link
            to="/settings"
            aria-label={t("layout.settings")}
            title={t("layout.settings")}
            className={`rounded-lg p-2 transition hover:bg-ink-100 hover:text-ink-900 ${
              path === "/settings" ? "bg-ink-100 text-ink-900" : "text-ink-500"
            }`}
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="10" cy="7" r="3.2" />
              <path d="M3.5 17c.8-3 3.4-4.6 6.5-4.6s5.7 1.6 6.5 4.6" strokeLinecap="round" />
            </svg>
          </Link>
          <button
            onClick={onNew}
            title={t("layout.newTicketTitle")}
            className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-on transition hover:bg-primary-hover"
          >
            {t("layout.newTicketButton")}
          </button>
        </div>
      </div>
    </header>
  );
}
