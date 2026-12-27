// Overview page, Log page and the activity list.
export const overview = {
  // ProjectCard
  noActivity: "No activity yet",
  daysIdle: { one: "Untouched for {count} day", other: "Untouched for {count} days" },
  openCount: "{count} open",
  inProgressCount: "{count} in progress",
  blockedCount: "{count} blocked",
  urgentCount: "{count} urgent",
  handoff: "Project note",
  noHandoff: "No project note yet.",

  // Empty state (no projects)
  getStarted: "Let's get started",
  getStartedText:
    "Add a project with its repo path. Its tickets get keys like {example}, and Claude, through MCP, recognizes from the folder which project it is working on.",
  exampleKey: "KEY-0001",
  firstProject: "+ First project",

  // Overview header and sidebar
  title: "Where things stand",
  projectCount: { one: "{count} project", other: "{count} projects" },
  sortRecent: "Recent",
  sortStale: "Neglected",
  addProject: "+ Project",
  needsAttention: "Needs attention",
  log: "Log",
  viewAll: "View all →",

  // Log page
  logIntro: "Everything that happened: notes, decisions, summaries, commits, project notes.",
  includeStatus: "Include status changes",

  // ActivityList
  emptyLog: "The log is empty.",
} as const;
