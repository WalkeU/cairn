// Tiny dependency-free i18n. English is the source language: every key lives
// in ./en, and ./hu must have the same keys (the compiler checks it).
//
//   import { t } from "../i18n";
//   t("board.emptyBacklog")
//   t("overview.daysIdle", { count: 3 })     // {count} picks one/other in English
//
// `t` is a plain function, usable outside components. Changing the language
// remounts the app (see I18nProvider), so every `t` call re-runs.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { en } from "./en";
import { hu } from "./hu";

export type Lang = "en" | "hu";
export const LANGUAGES: { key: Lang; label: string }[] = [
  { key: "en", label: "English" },
  { key: "hu", label: "Magyar" },
];

/** A message: a string with {placeholders}, or one/other plural forms chosen by {count}. */
export type Msg = string | { one: string; other: string };
type Vars = Record<string, string | number>;

type En = typeof en;
/** Every translation must have exactly the English keys. */
export type Dict = { [N in keyof En]: { [K in keyof En[N]]: Msg } };
export type TKey = { [N in keyof En]: `${N & string}.${keyof En[N] & string}` }[keyof En];

const DICTS: Record<Lang, Dict> = { en, hu };
const STORAGE_KEY = "cairn-lang";

function detect(): Lang {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "hu") return stored;
  } catch {
    /* storage blocked */
  }
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const p of prefs) {
    const base = p?.toLowerCase().split("-")[0];
    if (base === "hu" || base === "en") return base;
  }
  return "en";
}

let current: Lang = typeof window === "undefined" ? "en" : detect();
const listeners = new Set<(l: Lang) => void>();

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang) {
  if (lang === current) return;
  current = lang;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage blocked: the choice lasts until reload */
  }
  document.documentElement.lang = lang;
  for (const l of listeners) l(lang);
}

/** BCP 47 locale for dates and numbers. English follows the browser's English variant (en-GB, en-US...). */
export function locale(): string {
  if (current === "hu") return "hu-HU";
  const nav = navigator.language || "en-US";
  return nav.toLowerCase().startsWith("en") ? nav : "en-US";
}

function lookup(lang: Lang, key: string): Msg | undefined {
  const dot = key.indexOf(".");
  const ns = (DICTS[lang] as Record<string, Record<string, Msg>>)[key.slice(0, dot)];
  return ns?.[key.slice(dot + 1)];
}

function render(msg: Msg, vars?: Vars): string {
  const s = typeof msg === "string" ? msg : vars?.count === 1 ? msg.one : msg.other;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function t(key: TKey, vars?: Vars): string {
  const msg = lookup(current, key) ?? lookup("en", key);
  return msg === undefined ? key : render(msg, vars);
}

/** True when the key exists (for dynamic keys such as server error codes). */
export function hasKey(key: string): key is TKey {
  return lookup("en", key) !== undefined;
}

/**
 * A readable message for an API error. English shows the server's own message
 * (it carries details); other languages use the translated error code.
 */
export function errorMessage(err: unknown, fallback: TKey = "errors.unexpected"): string {
  const body = (err as { body?: { error?: string; message?: string; retry_after?: number } })?.body;
  const code = body?.error;
  if (code === "too_many_attempts") {
    const s = body?.retry_after ?? 60;
    return s >= 90
      ? t("errors.too_many_attempts_minutes", { count: Math.ceil(s / 60) })
      : t("errors.too_many_attempts_seconds", { count: s });
  }
  if (current === "en" && body?.message) return body.message;
  if (code && hasKey(`errors.${code}`)) return t(`errors.${code}` as TKey);
  if (body?.message) return body.message;
  return t(fallback);
}

const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: current, setLang });

/** Re-renders (remounts) the app when the language changes; exposes the current language. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setState] = useState<Lang>(current);
  useEffect(() => {
    document.documentElement.lang = current;
    listeners.add(setState);
    return () => void listeners.delete(setState);
  }, []);
  return (
    <LangContext.Provider value={{ lang, setLang }}>
      <div key={lang} className="contents">
        {children}
      </div>
    </LangContext.Provider>
  );
}

export function useLang() {
  return useContext(LangContext);
}
