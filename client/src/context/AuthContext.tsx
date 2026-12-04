import { errorMessage } from "../i18n";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, setCsrfToken, UNAUTHORIZED_EVENT } from "../api/client";

export interface AuthUser {
  id: number;
  username: string;
}

interface StateResponse {
  auth_enabled: boolean;
  setup_required: boolean;
  user: AuthUser | null;
  csrf_token: string | null;
}

export type AuthStatus =
  | { status: "loading" }
  | { status: "disabled" }
  | { status: "setup" }
  | { status: "anon"; expired?: boolean }
  | { status: "authed"; user: AuthUser };

interface AuthValue {
  auth: AuthStatus;
  enabled: boolean;
  user: AuthUser | null;
  login: (username: string, password: string) => Promise<void>;
  setup: (code: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

function fromState(s: StateResponse, expired = false): AuthStatus {
  setCsrfToken(s.csrf_token);
  if (!s.auth_enabled) return { status: "disabled" };
  if (s.setup_required) return { status: "setup" };
  if (s.user) return { status: "authed", user: s.user };
  return { status: "anon", expired };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthStatus>({ status: "loading" });

  const load = useCallback(async (expired = false) => {
    try {
      setAuth(fromState(await api<StateResponse>("/api/auth/state"), expired));
    } catch {
      setAuth({ status: "anon" });
    }
  }, []);

  useEffect(() => {
    load();
    const onUnauthorized = () => load(true);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [load]);

  const value = useMemo<AuthValue>(() => {
    const signedIn = (r: { user: AuthUser; csrf_token: string }) => {
      setCsrfToken(r.csrf_token);
      setAuth({ status: "authed", user: r.user });
    };
    return {
      auth,
      enabled: auth.status !== "disabled",
      user: auth.status === "authed" ? auth.user : null,
      login: async (username, password) =>
        signedIn(await api("/api/auth/login", { method: "POST", body: { username, password } })),
      setup: async (setup_code, username, password) =>
        signedIn(await api("/api/auth/setup", { method: "POST", body: { setup_code, username, password } })),
      logout: async () => {
        await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
        setCsrfToken(null);
        // Full reload: drops every cached list from the module store.
        window.location.assign("/");
      },
    };
  }, [auth]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}

/** Message for an auth API error code, in the current language. */
export function authErrorMessage(err: unknown): string {
  return errorMessage(err);
}
