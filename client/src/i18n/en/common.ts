// Shared vocabulary: statuses, types, priorities, activity kinds, generic actions.
export const common = {
  // Statuses (the board column names stay English in every language)
  status_backlog: "Backlog",
  status_todo: "Todo",
  status_working: "Working",
  status_blocked: "Blocked",
  status_test: "Test",
  status_ready: "Ready",
  status_done: "Done",
  status_dropped: "Dropped",
  statusHint_backlog: "Some day, not important now",
  statusHint_todo: "To do next",
  statusHint_working: "Being worked on",
  statusHint_blocked: "Waiting on something",
  statusHint_test: "Waiting to be checked",
  statusHint_ready: "On dev, waiting for a release",
  statusHint_done: "Released",
  statusHint_dropped: "Won't be done",

  // Ticket types
  type_feature: "Feature",
  type_bug: "Bug",
  type_chore: "Chore",
  type_idea: "Idea",
  type_research: "Research",

  // Priorities
  priorityHint_1: "Urgent",
  priorityHint_2: "Important",
  priorityHint_3: "Normal",
  priorityHint_4: "Can wait",

  // Activity kinds
  activity_created: "Created",
  activity_status: "Status",
  activity_note: "Note",
  activity_session: "Summary",
  activity_decision: "Decision",
  activity_commit: "Commit",
  activity_handoff: "Project note",

  // Generic actions and words
  save: "Save",
  saving: "Saving…",
  cancel: "Cancel",
  close: "Close",
  delete: "Delete",
  edit: "Edit",
  create: "Create",
  add: "Add",
  remove: "Remove",
  copy: "Copy",
  copied: "Copied",
  confirm: "Confirm",
  back: "Back",
  search: "Search",
  loading: "Loading…",
  none: "None",
  all: "All",
  yes: "Yes",
  no: "No",
  ticket: "Ticket",
  tickets: "Tickets",
  project: "Project",
  projects: "Projects",

  // Time
  never: "never",
  justNow: "just now",

  characters: "{count} characters",
} as const;
