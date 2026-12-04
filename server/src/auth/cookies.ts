import type { Request, Response } from "express";
import { authConfig } from "./config";

// Hand-rolled cookie handling (no cookie-parser): one cookie, a few attributes.

const PLAIN = "cairn_session";
/** Over HTTPS the __Host- prefix pins the cookie to this exact host, path / and Secure. */
const HOST = "__Host-cairn_session";

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* malformed value: ignore */
    }
  }
  return out;
}

export function isSecureRequest(req: Request): boolean {
  if (authConfig.cookieSecure === "true") return true;
  if (authConfig.cookieSecure === "false") return false;
  return req.secure;
}

export function readSessionCookie(req: Request): string | null {
  const c = parseCookies(req.headers.cookie);
  return c[HOST] || c[PLAIN] || null;
}

export function setSessionCookie(req: Request, res: Response, token: string, maxAgeMs: number) {
  const secure = isSecureRequest(req);
  const attrs = [
    `${secure ? HOST : PLAIN}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (secure) attrs.push("Secure");
  res.append("Set-Cookie", attrs.join("; "));
}

export function clearSessionCookie(req: Request, res: Response) {
  res.append("Set-Cookie", `${PLAIN}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  if (isSecureRequest(req)) res.append("Set-Cookie", `${HOST}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`);
}
