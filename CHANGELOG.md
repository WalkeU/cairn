# Changelog

[Unreleased]

- 2026-12-28 - Added reminders and deadlines to tickets (one-time or repeating, by a day or before the next release): what is due pops up in the UI and is brought up by the agents
- 2026-12-28 release v1.2.0
- 2026-12-24 - Added a statistics page: activity over the year, tickets by status, and tickets and text length per project
- 2026-12-24 - Where you left off is now a comment on the ticket, shown on top of it and on the project page, so parallel sessions no longer overwrite each other; agents are warned about a ticket already in use; the project note refuses conflicting saves and keeps every earlier version
- 2026-12-15 - Fixed the board freezing (and cards vanishing) when a card was dragged into a column that needed horizontal scrolling
- 2026-12-27 release v1.1.0
- 2026-12-08 - Fixed the floating board scrollbar, the misplaced empty column label and the mobile header, and made the board the default view (the overview moved to /overview)
- 2026-12-08 release v1.0.1
- 2026-12-04 - First public release: per-project keyed tickets, a Kanban board across all projects with URL filters and a git-release flow (Todo, Working, Blocked, Test, Ready, Done), Backlog and Archive tabs, handoff notes and an activity log per project, a general project for cross-repo work, moving tickets between projects, P1-P4 priorities, optional tags
- 2026-12-04 - MCP endpoint with 14 tools; agents identify the project by its git remote
- 2026-12-04 - Built-in optional auth (sessions with CSRF, revocable API tokens, admin CLI), no third-party auth packages
- 2026-12-04 - English and Hungarian UI, light and dark theme, keyboard shortcuts and a Ctrl+K palette
- 2026-12-04 - Single Docker container running as an unprivileged user, SQLite storage, /healthz, graceful shutdown; demo data script; docs
- 2026-12-04 release v1.0.0
