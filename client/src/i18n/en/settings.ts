// Settings page.
export const settings = {
  title: "Settings",
  signedInAs: "Signed in as",
  authOff: "Authentication is switched off (CAIRN_AUTH=off).",
  signOut: "Sign out",

  // Tabs
  tabGeneral: "General",
  tabBoard: "Board",
  tabTokens: "API tokens",
  tabDevices: "Devices",
  tabPassword: "Password",
  tabMcp: "MCP",

  // General
  language: "Language",
  languageHint: "Applies immediately and is remembered in this browser.",

  // Reminders
  remindersTitle: "Reminders and deadlines",
  remindersHint: "A popup in Cairn and your agents bring up what is due. A deadline comes up from the day before.",
  reminderHour: "From what time of the day",
  timeZone: "Time zone: {zone}",
  useOwnZone: "Use {zone}",

  // Copy box
  copied: "Copied to clipboard",
  copyFailed: "Could not copy, select it by hand",

  // Password
  passwordTitle: "Password",
  passwordHint: "After changing it, you have to sign in again on every other device.",
  passwordTooShort: "The new password must be at least 12 characters.",
  passwordMismatch: "The two new passwords do not match.",
  passwordChanged: "Password changed",
  passwordChangedRevoked: {
    one: "Password changed, {count} other device signed out",
    other: "Password changed, {count} other devices signed out",
  },
  currentPassword: "Current password",
  newPassword: "New password",
  newPasswordPlaceholder: "at least 12 characters",
  newPasswordAgain: "New password again",
  changePassword: "Change password",

  // Devices
  devicesTitle: "Signed-in devices",
  devicesHint: "A session lasts 30 days and expires on its own after 7 days of inactivity.",
  unknownDevice: "Unknown device",
  thisDevice: "this device",
  lastSeen: "Last seen {ago} · signed in {date}",
  signOutDevice: "Sign out",
  deviceSignedOut: "Device signed out",
  devicesSignedOut: { one: "{count} device signed out", other: "{count} devices signed out" },
  signOutOthers: "Sign out all other devices ({count})",

  // Tokens
  tokensTitle: "API tokens (MCP)",
  tokensHint:
    "Claude and scripts use these to reach Cairn. Signing in with the browser is not enough for MCP. The token's name becomes the author in the log.",
  freshToken: "{name}: copy it now, it will not be shown again.",
  snippetClaudeCode: "Claude Code (terminal, on your own machine)",
  snippetHermes: "Hermes (~/.hermes/config.yaml, under mcp_servers:)",
  tokenTip:
    "Tip: create a separate token per agent (e.g. claude-laptop, codex-mac, hermes). The token's name becomes the author in the log, and each one can be revoked on its own.",
  copiedIt: "I copied it",
  tokenName: "Name",
  expiry: "Expires",
  expiryNever: "Never",
  expiry30: "30 days",
  expiry90: "90 days",
  expiry365: "1 year",
  newToken: "New token",
  noTokens: "No tokens yet.",
  expired: "expired",
  usedAgo: "Used {ago}",
  neverUsed: "Never used",
  tokenCreated: "created {date}",
  tokenExpires: "expires {date}",
  revoke: "Revoke",
  revoked: "{name} revoked",
  revokeTitle: "Revoke {name}?",
  revokeMessage: "Anything using this token (for example the Claude MCP) loses access immediately.",

  // Board
  tagsTitle: "Tags",
  tagsHint:
    "When off, tags are hidden on the board, on tickets and in the filters, and agents cannot add tags either. Existing tags are not deleted.",
  tagsOn: "Tags on",
  tagsOff: "Tags off",
  saved: "Saved",
  columnWidth: "Column width",
  columnWidthHint:
    "Fit all: every column on one screen, narrower. Automatic: comfortably wide columns, whatever does not fit scrolls sideways. A number: that many columns are visible at once, the rest can be paged sideways (Shift+wheel, touchpad or the arrows). On mobile one column is always shown.",
  columnsFit: "Fit all",
  columnsAuto: "Automatic (scrolls)",
  columnsSix: "6 columns on one screen",
  daysOutOfRange: "The number of days must be between 1 and 365.",
  autoArchiveTitle: "Auto-archive Done",
  autoArchiveHint:
    "Tickets that have been in the Done column for this many days move to the Archive tab on their own. They can be brought back any time, nothing is deleted.",
  days: "Number of days",
  columnsTitle: "Columns",
  columnsHint:
    "Kanban: Backlog is the some-day list, Todo is what you will actually do. The columns follow the git-release workflow: feature branch, dev, release branch, main. Agents use the same names.",
  archiveTabNote: "(Archive tab)",
  backlogTabNote: "(Backlog tab, not a column)",

  // Auth off
  authOffTitle: "Authentication off",
  authOffHint:
    "Anyone who can reach the server can read and write tickets. Run it like this only on localhost or a private network. To turn it on: CAIRN_AUTH=on, then restart.",
  mcpWithoutToken: "Connect MCP without a token:",

  // Unsaved changes
  unsavedTitle: "Unsaved changes",
  unsavedMessage: "You have not saved the board settings. Discard the changes?",
  discard: "Discard",
} as const;
