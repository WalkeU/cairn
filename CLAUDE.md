# CLAUDE.md

## What this is

"Cairn" ("trail markers for all your repos") is a self-hosted, single-container ticket tracker across many repos. Core idea: tickets with keys like `SHOP-0012`, "where I left off" comments on them, a short per-project note and an activity log, exposed both to a React UI and to AI agents via an MCP endpoint. The UI is translated (English source, Hungarian; `client/src/i18n`); server text (API errors, MCP output, logs, CLI) is English. The board uses Backlog (own tab, the Kanban "some day" list), Todo (commitment point), Working, Blocked, Test, Ready, Done (+ Dropped), the same keys the API and MCP speak (`todo`, `working`, ...). They follow a git-release flow: Ready = verified and on `dev`, Done = released (`release_tickets`). Legacy keys (`next`, `in_progress`, `review`) are accepted via `normalizeStatus` in `domain.ts`; `db.ts` migrates old rows once.

## Commands

No linter. `server` has a test suite (`npm test`, node:test + tsx, temp DB). `npm run check` in the repo root runs the server typecheck, the tests and the client build. There is no CI on purpose: run the check locally.

```bash
cd server && npm run dev        # tsx watch, :3000 (DATA_DIR overrides ./data)
cd server && npm run typecheck  # tsc --noEmit
cd server && npm test           # integration tests on a temp DB
npm run check                   # repo root: typecheck + tests + client build
cd client && npm run dev        # vite :5173, proxies /api and /mcp to :3000
cd client && npm run build      # tsc -b && vite build -> ../client-dist
docker compose up --build -d
```

Run `npm run check` before calling a change done. `scripts/seed-demo.mjs` fills an empty instance with demo data.

## Architecture

- **Single container.** Express serves `client-dist/`, `/api/*` and `POST /mcp`.
- **Health and version:** `GET /healthz` (public, before auth and the SPA fallback; `/api/health` is an alias) returns `{"ok":true,"name":"cairn","version":"x.y.z"}` and nothing else. The version is read once from `server/package.json` in `server/src/version.ts` (`APP_VERSION`), also used by the MCP server info and shown in the Settings footer. The Dockerfile `HEALTHCHECK` probes it with node's `fetch` (no curl in the image).
- **Server layering:** `routes/api.ts` (REST, Zod) and `mcp.ts` (MCP tools) both call `service.ts`, which owns business rules and writes the activity log; `repositories/*.ts` wrap better-sqlite3 prepared statements; `db.ts` holds the schema. Any new mutation must go through `service.ts` so the log stays complete for both doors.
- **Keys:** `projects.next_number` is a per-project counter taken atomically by `projectsRepo.takeNumber()`; numbers are never reused. `formatKey`/`parseKey` in `domain.ts`. Project keys are immutable. A ticket's key can change: `service.moveTicket` (REST `POST /api/tickets/:key/move`, MCP `move_ticket`, 17 tools in total) gives it the target project's next number and stores the old key in `ticket_key_aliases`; `findTicket` falls back to that table, so every lookup by key (`requireTicket`) keeps old keys working. Subtasks move with their parent; a subtask moved alone is detached. Activity rows show the ticket's current key; the move is logged in both projects (the source copy has `meta.move_mirror` and is hidden from the ticket's own log).
- **General project:** `projects.is_general` marks the built-in `GENERAL` (grey) project for cross-project tickets, created (or an existing `GENERAL`/legacy `EGYEB` project flagged) by `ensureGeneralProject()` in `db.ts`. `"*"`, `general` and the legacy `egyeb` resolve to it (`isGeneralRef`). `service.guardGeneralProject` blocks archiving, deleting and remotes on it (409 `general_project`). `projectsRepo.list` orders it last; `projectStatus` of other projects includes a `general` section with its top open tickets.
- **Project resolution:** `projectsRepo.resolveDetailed(ref)` (and `resolve`) accepts, in order: the general project refs (`*`, `general`, `egyeb`), a key, a git remote in any form (exact match on the normalized `host/owner/repo` in `projects.remotes`, a JSON array), the remote's `owner/repo` tail if exactly one project has it (cloud git proxies), then a registered `repo_path` prefix. No folder-name guessing. Normalization lives in `server/src/remotes.ts`; `service.prepareRemotes` validates and enforces that a remote belongs to one project. Agents pass `git remote get-url origin` (see the MCP instructions in `mcp.ts`).
- **Where I left off:** the latest `session` log entry of a ticket (`activityRepo.leftOff`, `leftOffByProject`), no separate storage. `service.startTicket` reports `in_use` when an agent started the ticket and left no session entry since.
- **Project note:** `handoff_versions` is append-only (`repositories/handoffs.ts`): the newest row is the current text, `NULL` body = cleared, the row id is the version; `projects.handoff` is a copy for lists. Write only through `service.setHandoff`: replacing text needs `base` = its current version, otherwise 409 `handoff_conflict` with the current text.
- **Reminders and deadlines:** columns on `tickets` (`due_on`, `due_release`, `remind_on`, `remind_repeat`, `remind_anchor`, `snoozed_until`, `dates_by`); all date rules are pure functions in `server/src/schedule.ts`. The server computes `due_state` and `alerts` on every ticket (time zone and hour from the settings), the client and MCP only show them. Write through `service.createTicket`/`updateTicket` and `service.answerReminder`.
- **Statistics:** `GET /api/stats` (`repositories/stats.ts`); days are grouped in the browser (`client/src/utils/activity.ts`) because of the time zone.
- **Status timestamps:** `started_at` is set the first time a ticket enters `working`; `done_at` is set while `done`/`dropped` and cleared otherwise. Drag-and-drop goes through `ticketsRepo.reorder()` (via `service.reorder`, which logs status changes), never through `update()`.
- **MCP:** stateless Streamable HTTP, a new `McpServer` per request. Register tools with the local `tool()` helper in `mcp.ts`, not `server.registerTool` directly: the SDK's generics plus zod push `tsc` out of memory. Tool output is plain text/markdown meant for the model. Author comes from `?client=` or `X-Cairn-Client`.
- **Vocabularies** (`STATUSES`, `TYPES`, activity kinds) live in `server/src/domain.ts` and are mirrored in `client/src/types.ts`; keep them in sync.
- **Clipboard:** use `utils/clipboard.ts` `copyText`, never `navigator.clipboard` directly: it is undefined on plain HTTP (tailnet).
- **i18n:** `client/src/i18n/index.tsx` exposes a plain `t("ns.key", vars)`; `en/*.ts` is the source of truth, other languages are typed as `Dict` so missing keys fail the build. Changing the language remounts the app, so call `t()` at render time, never in module-level constants. `STATUSES`/`TYPES`/`PRIORITIES`/`ACTIVITY_LABELS` in `types.ts` are getters over `common.*`. Server errors carry a stable `error` code; `errorMessage()` translates it (English shows the server message).
- **Routes:** `/` (redirects to `/board`, or to `/overview` while there is no project), `/board`, `/overview`, `/p/:key`, `/log`, `/stats`, `/settings`, ticket panel in `?ticket=`. The old Hungarian paths (`/tabla`, `/naplo`, `/beallitasok`, `?jegy=`) redirect.
- **Client:** `store.ts` is a module-level store (projects, tickets, tags) refetched on window focus and every 30 s, because MCP changes happen behind the UI's back. Board filters live in the URL (`hooks/useFilters.ts`), the open ticket panel in `?ticket=`. Global modals, the Ctrl+K palette and shortcuts live in `App.tsx`'s `Layout`, exposed through `context/UiContext.tsx`.
- **Theming:** CSS variables on `:root`/`.dark` via Tailwind `rgb(var(--x) / <alpha-value>)`; `brand-*` means interactive.

## Auth

Optional, `CAIRN_AUTH=on|off` (default on), no third-party auth packages: everything is `node:crypto` + SQLite, in `server/src/auth/`.

- **Browser:** opaque session token in a cookie (`cairn_session`; `__Host-` prefixed + Secure over HTTPS via `COOKIE_SECURE=auto` and `trust proxy`), stored as SHA-256 in `sessions`, 30-day absolute / 7-day idle expiry, rotated on login. Writes need the per-session `X-CSRF-Token` (`client/src/api/client.ts` adds it); `Sec-Fetch-Site: cross-site` writes are rejected.
- **Tokens:** `Authorization: Bearer cairn_...` (`api_tokens`, hash only). `/mcp` accepts tokens only (`requireToken`), never cookies. `/api/auth/*` account management needs a browser session (`requireSession`), so a leaked token cannot mint tokens or change the password.
- **Request identity** lives on `req.identity` (not `req.auth`, which the MCP SDK claims).
- **First run:** no users -> a one-time setup code is printed to the log (`CAIRN_SETUP_CODE` overrides it); `server/src/cli.ts` handles users and password resets.
- Limiters are in-memory (`auth/rateLimit.ts`): fine for one process.

Recommended deployment: localhost, LAN or a VPN/tailnet. Exposed publicly only behind HTTPS with auth on.

## Docker

Multi-stage `Dockerfile`; the runtime starts as root only in `docker/entrypoint.sh` to chown `/app/data` to `node`, then drops privileges with `su-exec`. `server/src/index.ts` handles SIGTERM (closes the HTTP server and SQLite). `HOST` (default `0.0.0.0`) is the listen address.

## Git

Only commit or push when explicitly asked.
