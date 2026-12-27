import { useEffect, useMemo, useState } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { TopBar } from "./components/TopBar";
import { TicketPanel } from "./components/TicketPanel";
import { NewTicketModal } from "./components/NewTicketModal";
import { ProjectModal } from "./components/ProjectModal";
import { CommandPalette } from "./components/CommandPalette";
import { UiContext, isTyping, type NewTicketDefaults } from "./context/UiContext";
import { ReminderPopup, useAlerts } from "./components/ReminderPopup";
import { useTicketParam } from "./hooks/useTicketParam";
import Overview from "./pages/Overview";
import Board from "./pages/Board";
import ProjectPage from "./pages/ProjectPage";
import Log from "./pages/Log";
import Stats from "./pages/Stats";
import Settings from "./pages/Settings";
import { LoginScreen, SetupScreen } from "./pages/AuthScreens";
import { useAuth } from "./context/AuthContext";
import { api } from "./api/client";
import { store, useStore } from "./store";
import type { Settings as SettingsData } from "./types";
import { t } from "./i18n";

function Layout() {
  const navigate = useNavigate();
  const { ticketKey, openTicket } = useTicketParam();
  const [creating, setCreating] = useState<NewTicketDefaults | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [palette, setPalette] = useState(false);
  const { alerts, open: alertsOpen, show: showAlerts, close: closeAlerts } = useAlerts();
  const { loaded, settings } = useStore();

  // The server counts days in the user's time zone; the first browser tells it which one that is.
  const zoneMissing = loaded && !settings.time_zone;
  useEffect(() => {
    if (!zoneMissing) return;
    const time_zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api<{ settings: SettingsData }>("/api/settings", { method: "PUT", body: { time_zone } })
      .then((d) => store.setSettings(d.settings))
      .catch(() => undefined);
  }, [zoneMissing]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "c" && !creating && !creatingProject && !palette) {
        e.preventDefault();
        setCreating({});
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [creating, creatingProject, palette]);

  const ui = useMemo(
    () => ({
      openTicket,
      newTicket: (d: NewTicketDefaults = {}) => setCreating(d),
      newProject: () => setCreatingProject(true),
    }),
    [openTicket]
  );

  return (
    <UiContext.Provider value={ui}>
      <div className="flex min-h-screen flex-col">
        <TopBar
          onNew={() => setCreating({})}
          onPalette={() => setPalette(true)}
          alertCount={alerts.length}
          onAlerts={alertsOpen ? closeAlerts : showAlerts}
        />
        <Outlet />
      </div>

      {alertsOpen && <ReminderPopup alerts={alerts} onClose={closeAlerts} onOpen={openTicket} />}
      {ticketKey && (
        <TicketPanel ticketKey={ticketKey} onClose={() => openTicket(null)} onOpenTicket={openTicket} />
      )}
      {creating && (
        <NewTicketModal
          defaultProject={creating.project}
          defaultStatus={creating.status}
          onClose={() => setCreating(null)}
          onCreated={(t) => {
            setCreating(null);
            openTicket(t.key);
          }}
        />
      )}
      {creatingProject && (
        <ProjectModal
          onClose={() => setCreatingProject(false)}
          onSaved={(p) => {
            setCreatingProject(false);
            navigate(`/p/${p.key}`);
          }}
        />
      )}
      {palette && (
        <CommandPalette
          onClose={() => setPalette(false)}
          onOpenTicket={openTicket}
          onOpenProject={(k) => navigate(`/p/${k}`)}
        />
      )}
    </UiContext.Provider>
  );
}

/** Default view: the board, or the overview (get started screen) until there is a project. */
function Home() {
  const { loaded, projects } = useStore();
  const { search, hash } = useLocation();
  if (!loaded) return <div className="py-20 text-center text-sm text-ink-500">{t("common.loading")}</div>;
  const hasProject = projects.some((p) => !p.is_general && !p.archived);
  return <Navigate to={`${hasProject ? "/board" : "/overview"}${search}${hash}`} replace />;
}

/** Old Hungarian paths (before the English release) keep working as redirects. */
function LegacyRedirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={`${to}${search}${hash}`} replace />;
}

export default function App() {
  const { auth } = useAuth();
  if (auth.status === "loading") return <div className="min-h-screen" />;
  if (auth.status === "setup") return <SetupScreen />;
  if (auth.status === "anon") return <LoginScreen expired={auth.expired} />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/overview" element={<Overview />} />
        <Route path="/board" element={<Board />} />
        <Route path="/p/:key" element={<ProjectPage />} />
        <Route path="/log" element={<Log />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/tabla" element={<LegacyRedirect to="/board" />} />
        <Route path="/naplo" element={<LegacyRedirect to="/log" />} />
        <Route path="/beallitasok" element={<LegacyRedirect to="/settings" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
