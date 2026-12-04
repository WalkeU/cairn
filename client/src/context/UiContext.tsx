import { createContext, useContext } from "react";
import type { Status } from "../types";

export interface NewTicketDefaults {
  project?: string;
  status?: Status;
}

interface UiContextValue {
  openTicket: (key: string | null) => void;
  newTicket: (defaults?: NewTicketDefaults) => void;
  newProject: () => void;
}

export const UiContext = createContext<UiContextValue | null>(null);

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi must be used within Layout");
  return ctx;
}

/** True when a keystroke belongs to a text field, not to a global shortcut. */
export function isTyping(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}
