// App shell: top bar, command palette, dialogs, unsaved-changes guard.
export const layout = {
  // TopBar
  navOverview: "Overview",
  navBoard: "Board",
  navLog: "Log",
  navStats: "Statistics",
  jumpToTicket: "Jump to ticket…",
  toggleTheme: "Toggle theme",
  themeTitle: "Light / dark",
  settings: "Settings",
  newTicketTitle: "New ticket (C)",
  newTicketButton: "+ Ticket",

  // CommandPalette
  palettePlaceholder: "shop-12, project or title…",
  paletteNoResults: "No results",
  paletteOpenCount: "{count} open",

  // useUnsavedGuard
  unsavedTitle: "Unsaved changes",
  unsavedMessage: "You have changes that are not saved yet. If you continue, they will be lost.",
  unsavedDiscard: "Discard",
} as const;
