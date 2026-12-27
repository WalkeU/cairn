# REST API

The web UI talks to a JSON REST API under `/api`. You can use it for scripts and integrations too. For AI agents, prefer the [MCP endpoint](mcp.md): its output is written for models and it carries the workflow rules.

## Authentication

With auth on (the default), every `/api/*` request needs one of:

- **An API token:** `Authorization: Bearer cairn_...`. This is what scripts should use. Create one in **Settings > API tokens**.
- **A browser session cookie.** Writes (`POST`, `PUT`, `PATCH`, `DELETE`) also need the session's CSRF token in the `X-CSRF-Token` header.

Unauthenticated requests get `401`. See [Authentication](auth.md) for details.

```bash
export CAIRN_TOKEN=cairn_...
curl -H "Authorization: Bearer $CAIRN_TOKEN" http://localhost:3000/api/projects
```

## Conventions

- Request and response bodies are JSON. Responses wrap the payload in a named field: `{ "project": ... }`, `{ "tickets": [...] }`.
- Errors look like `{ "error": "code", "message": "..." }`. Invalid input returns `400` with `"error": "invalid_input"` and the validation details.
- A ticket `:key` can be the current key (`SHOP-0012`), a short form (`shop-12`) or an old key from before a move.
- A project `:key` (and the `project` field in bodies) accepts a project key, a git remote in any form, or `*` for the general project. See [project identification](mcp.md#which-project-the-git-remote-decides).
- Statuses: `backlog`, `todo`, `working`, `blocked`, `test`, `ready`, `done`, `dropped`. Types: `feature`, `bug`, `chore`, `idea`, `research`. Priority: `1` (most urgent) to `4`, default `3`.
- Changes made through the API are logged with the author `ui`.

## Endpoints

### Health

| Method | Path | Description |
|---|---|---|
| `GET` | `/healthz` | Public, no auth. Returns `{"ok":true,"name":"cairn","version":"x.y.z"}`. `/api/health` is an alias. |

### Projects

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/projects` | List projects with stats. `?archived=1` includes archived ones. |
| `POST` | `/api/projects` | Create a project: `key`, `name`, optional `description`, `remotes`, `color`. |
| `GET` | `/api/projects/resolve?ref=...` | Find a project by key, remote or `*`. |
| `GET` | `/api/projects/:key` | One project. |
| `GET` | `/api/projects/:key/status` | The project note (`handoff`), the latest session comment of every unfinished ticket (`left_off`), tickets grouped by status, recent activity (the data behind `project_status`). |
| `PATCH` | `/api/projects/:key` | Update `name`, `description`, `remotes`, `color` or `archived`. Project keys cannot change. |
| `PUT` | `/api/projects/:key/handoff` | Save the project note: `{ "text": "...", "base": 41 }`. `text: null` clears it. If the note has text, `base` must be its current version, otherwise the answer is `409 handoff_conflict` with the current text in `current`. |
| `GET` | `/api/projects/:key/handoff/history` | Every saved version of the project note, newest first (up to 200). |
| `POST` | `/api/projects/:key/handoff/restore` | Make an earlier version current again: `{ "version": 38, "base": 41 }`. Same conflict rule. |
| `POST` | `/api/projects/:key/activity` | Add a log entry to the project: `{ "body": "...", "kind": "note" }`. |
| `DELETE` | `/api/projects/:key?confirm=KEY` | Delete a project and its tickets. `confirm` must repeat the key. The general project cannot be deleted. |

### Tickets

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/tickets` | List tickets. Filters (comma-separated): `project`, `status`, `type`, `priority`, `tag` (ids), plus `dated=1` (only with a reminder or deadline), `q` (free text) and `limit`. |
| `POST` | `/api/tickets` | Create: `project`, `title`, optional `description`, `status`, `priority`, `type`, `parent`, `tags`, `remind_on`, `remind_repeat` (`daily`, `weekly`, `monthly`), `due_on`, `due_release`. Days are `YYYY-MM-DD`. |
| `GET` | `/api/tickets/:key` | One ticket with its latest session comment (`left_off`), activity log and subtasks. |
| `PATCH` | `/api/tickets/:key` | Update any of `title`, `description`, `status`, `priority`, `type`, `parent`, `tags` and the date fields (`null` removes a day). |
| `DELETE` | `/api/tickets/:key` | Delete a ticket. |
| `POST` | `/api/tickets/:key/reminder` | Answer what is due: `{ "action": "done" }` or `{ "action": "snooze", "until": "2027-01-10" }` (default tomorrow). |
| `POST` | `/api/tickets/:key/move` | Move to another project: `{ "project": "BLOG" }`. The old key keeps working. |
| `POST` | `/api/tickets/:key/activity` | Add a log entry: `{ "body": "...", "kind": "note" \| "session" \| "decision" \| "commit", "commit": "sha" }`. |
| `PATCH` | `/api/tickets/reorder` | Set the order within a column: `{ "status": "todo", "orderedIds": [3, 1, 2] }`. Used by drag and drop. |

### Activity

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/activity` | Latest log entries. `?project=SHOP,BLOG` filters, `?limit=` (default 50). |
| `DELETE` | `/api/activity/:id` | Delete a log entry. |

### Statistics

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/stats` | The numbers behind the Statistics page: tickets by status, type and priority, tickets and text length per project, the last year's log entry times (Unix seconds) and a few facts. |

### Settings and tags

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/settings` | Board settings. |
| `PUT` | `/api/settings` | Update `done_archive_days` (1-365), `tags_enabled`, `board_columns` (`"fit"`, `"auto"` or 2-6), `reminder_hour` (0-23), `time_zone` (IANA name). |
| `GET` | `/api/tags` | List tags. |
| `POST` | `/api/tags` | Create a tag: `{ "name": "...", "color": "#rrggbb" }`. Only while tags are enabled. |
| `DELETE` | `/api/tags/:id` | Delete a tag. |

### Account (`/api/auth`)

These are used by the UI. Everything except `state`, `setup`, `login` and `logout` needs a browser session; API tokens are refused.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/auth/state` | Whether auth is on, whether setup is needed, the current user and CSRF token. |
| `POST` | `/api/auth/setup` | First-run account creation with the setup code. |
| `POST` | `/api/auth/login` / `/api/auth/logout` | Sign in and out. |
| `GET` / `DELETE` | `/api/auth/sessions`, `/api/auth/sessions/:id` | List or sign out browser sessions. |
| `POST` | `/api/auth/sessions/revoke-others` | Sign out every other session. |
| `POST` | `/api/auth/password` | Change the password. |
| `GET` / `POST` / `DELETE` | `/api/auth/tokens`, `/api/auth/tokens/:id` | List, create or revoke API tokens. |

## Example: create a ticket

```bash
curl -X POST http://localhost:3000/api/tickets \
  -H "Authorization: Bearer $CAIRN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"project": "SHOP", "title": "Login timeout", "type": "bug", "priority": 1}'
```

## Importing a TODO.md

`scripts/import-todo.mjs` turns a markdown checklist into tickets through the REST API. It needs only Node.js, no install.

```bash
# preview, nothing is written
node scripts/import-todo.mjs SHOP ../shop/TODO.md --dry-run

# import
CAIRN_URL=http://localhost:3000 CAIRN_TOKEN=cairn_... node scripts/import-todo.mjs SHOP ../shop/TODO.md
```

- `CAIRN_URL` defaults to `http://localhost:3000`. `CAIRN_TOKEN` is needed when auth is on.
- `- [ ] ...` becomes a Backlog ticket, `- [x] ...` a Done ticket. Other lines are ignored.
- `P1` to `P4` in the line (or in the nearest heading) sets the priority; without it, P3. An old `P0` is read as P1.
- A leading date like `2026-10-18 - ` is dropped from the title.
- Long items: the first sentence becomes the title and the full text goes into the description, together with the nearest `##` heading for context.
- Nothing is deleted or deduplicated, so run it once per file.

## Demo data

`scripts/seed-demo.mjs` fills an empty instance (no projects besides the general one) with four demo projects, tickets, handoff notes and log entries, through the same REST and MCP endpoints agents use.

```bash
CAIRN_URL=http://localhost:3000 CAIRN_TOKEN=cairn_... node scripts/seed-demo.mjs
```

`CAIRN_TOKEN` is only needed when auth is on.
