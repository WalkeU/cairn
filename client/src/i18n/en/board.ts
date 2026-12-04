// Board page and its components.
export const board = {
  // Tabs and toolbar
  tabBoard: "Board",
  tabBacklog: "Backlog",
  tabArchive: "Archive",
  addBacklog: "+ Backlog",
  addTodo: "+ Todo",

  // Empty states
  noProjects: "No projects yet. You can create one on the Overview page.",
  emptyBacklog:
    "The backlog is empty. It holds the some-day items; move one to Todo by changing the ticket's status.",
  emptyArchive: {
    one: "Done tickets older than {count} day and dropped tickets end up here. You can change the number of days under Settings > Board.",
    other:
      "Done tickets older than {count} days and dropped tickets end up here. You can change the number of days under Settings > Board.",
  },

  // FilterBar
  filterByTag: "Filter by tag",
  tags: "Tags",
  searchPlaceholder: "Search or key ( / )",
  clearFilters: "Clear filters",

  // TicketColumn
  wipLimit: "WIP limit: {limit}",
  emptyColumn: "Empty",

  // TicketCard
  subtasks: "Subtasks",
  logEntries: "Log entries",
  lastChange: "Last change",

  // BoardScroller
  prevColumns: "Previous columns",
  nextColumns: "Next columns",
  columns: "Columns",
} as const;
