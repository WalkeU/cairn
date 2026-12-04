import { errorMessage } from "../i18n";

export class ApiError extends Error {
  status: number;
  body: any;
  constructor(status: number, body: any) {
    // A readable message in the current language (translated error code or the server's message).
    super(errorMessage({ body }));
    this.status = status;
    this.body = body;
  }
}

// The per-session CSRF token comes from /api/auth/state or the login answer and
// rides along on every write. With auth off it simply stays null.
let csrfToken: string | null = null;
export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export const UNAUTHORIZED_EVENT = "cairn:unauthorized";

export async function api<T = any>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const method = options.method || "GET";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  const res = await fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Session expired or revoked elsewhere: let the auth gate show the login screen.
    if (res.status === 401 && !path.startsWith("/api/auth/")) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(res.status, data);
  }
  return data as T;
}
