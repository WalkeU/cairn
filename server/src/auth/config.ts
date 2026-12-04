// Auth settings, read once from the environment. Mutable on purpose so the
// tests can flip modes without restarting the process.

function days(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return (Number.isFinite(n) && n > 0 ? n : fallback) * 24 * 60 * 60 * 1000;
}

const OFF = new Set(["off", "false", "0", "no"]);

export const authConfig = {
  /** CAIRN_AUTH=off turns the whole layer off (local, single-machine use). Default: on. */
  enabled: !OFF.has((process.env.CAIRN_AUTH || "on").trim().toLowerCase()),
  /** "auto" sets Secure (and the __Host- prefix) only when the request arrived over HTTPS. */
  cookieSecure: ((process.env.COOKIE_SECURE || "auto").trim().toLowerCase()) as "auto" | "true" | "false",
  /** Hard upper bound for a session, counted from login. */
  sessionMaxAgeMs: days(process.env.SESSION_MAX_AGE_DAYS, 30),
  /** A session unused for this long is dropped even before its max age. */
  sessionIdleMs: days(process.env.SESSION_IDLE_DAYS, 7),
  /** Optional fixed first-run setup code (otherwise a random one is printed on startup). */
  setupCode: process.env.CAIRN_SETUP_CODE?.trim() || null,
};
