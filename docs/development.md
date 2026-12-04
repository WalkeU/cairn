# Development

## Setup

You need Node.js 22. Run the server and the client in two terminals:

```bash
cd server && npm install && npm run dev   # tsx watch on :3000 (DATA_DIR overrides ./data)
cd client && npm install && npm run dev   # Vite on :5173, proxies /api, /mcp and /healthz to :3000
```

Open <http://localhost:5173>. On the first start the server prints a setup code to the terminal. For quick local hacking you can also start the server with `CAIRN_AUTH=off`.

## Commands

| Where | Command | What it does |
|---|---|---|
| repo root | `npm run check` | Server typecheck, server tests and client build. Run it before every pull request. |
| `server/` | `npm run dev` | Dev server with reload. |
| `server/` | `npm run typecheck` | `tsc --noEmit`. |
| `server/` | `npm test` | Integration tests (`node:test` + `tsx`): a real server on a temporary database. |
| `server/` | `npm run build` | Compile to `server/dist`. |
| `client/` | `npm run dev` | Vite dev server. |
| `client/` | `npm run build` | Type-check and build the UI into `client-dist/` at the repo root. |
| repo root | `docker compose up -d --build` | Build and run the production image. |

There is no linter and no hosted CI. `npm run check` is the gate: run it locally.

## Repo layout

```
client/                 React UI (Vite, Tailwind, dnd-kit)
  public/               logo, favicons, theme bootstrap script
  src/
    api/                fetch client (adds the CSRF header)
    components/         board, ticket panel, modals, badges...
    context/            auth and UI context (modals, palette, shortcuts)
    hooks/              URL filters, ticket panel param, escape handling
    i18n/               translations (en, hu)
    pages/              Overview, Board, ProjectPage, Log, Settings, auth screens
    store.ts            module-level data store
    types.ts            shared types and vocabularies (mirrors server/src/domain.ts)
server/
  src/
    index.ts            entry: listen, setup announcement, graceful shutdown
    app.ts              Express app: headers, health, routers, MCP, static UI
    routes/api.ts       REST API (Zod-validated)
    routes/auth.ts      setup, login, sessions, password, tokens
    mcp.ts              MCP server and tools
    service.ts          business rules, writes the activity log
    repositories/       better-sqlite3 prepared statements
    auth/               sessions, tokens, scrypt, cookies, rate limits
    db.ts               schema and migrations
    domain.ts           vocabularies, key format
    remotes.ts          git remote normalization
    cli.ts              admin CLI
  test/                 integration tests
scripts/import-todo.mjs TODO.md importer
docs/                   documentation
```

## Architecture

- **Single container.** One Express process serves the built UI from `client-dist/`, the REST API under `/api`, and `POST /mcp`.
- **Two doors, one service.** `routes/api.ts` (REST) and `mcp.ts` (MCP tools) both call `service.ts`, which owns the business rules and writes the activity log. Any new mutation must go through `service.ts`, so the log stays complete no matter which door the change came through.
- **Repositories** in `server/src/repositories/` wrap better-sqlite3 prepared statements. They do not log.
- **Schema and migrations** live in `db.ts` and run on every startup. Migrations must be idempotent (check before altering) because there is no migration table.
- **Ticket keys.** Each project has a counter (`projects.next_number`) taken atomically; numbers are never reused. `formatKey`/`parseKey` in `domain.ts`. Project keys are immutable. When a ticket moves, its old key is kept as an alias.
- **Project resolution.** `projectsRepo.resolve(ref)` accepts `*`/`general`, a key, a git remote (normalized by `remotes.ts`), the remote's `owner/repo` tail, or a path inside a registered repo path. MCP tools rely on it.
- **Status timestamps.** `started_at` is set the first time a ticket enters `working`; `done_at` is set while a ticket is `done` or `dropped` and cleared otherwise. Drag and drop goes through `service.reorder()` (which logs status changes), never through a plain update.
- **MCP.** Stateless Streamable HTTP, a new `McpServer` per request. Register tools with the local `tool()` helper in `mcp.ts`, not with `server.registerTool` directly: the SDK's generics combined with Zod push `tsc` out of memory. Tool output is plain text or markdown meant for the model. The author comes from the token name, `?client=` or `X-Cairn-Client`.
- **Vocabularies** (statuses, types, priorities, activity kinds) live in `server/src/domain.ts` and are mirrored in `client/src/types.ts`. Keep them in sync.
- **Client state.** `store.ts` is a module-level store (projects, tickets, tags) refetched on window focus and every 30 seconds, because MCP changes happen behind the UI's back. Board filters live in the URL (`hooks/useFilters.ts`), the open ticket panel in `?ticket=`. Global modals, the Ctrl/Cmd+K palette and keyboard shortcuts live in the layout in `App.tsx`, exposed through `context/UiContext.tsx`.
- **Theming.** CSS variables on `:root` and `.dark`, used from Tailwind as `rgb(var(--x) / <alpha-value>)`. `brand-*` colors mean "interactive".
- **Auth** is described in [Authentication](auth.md). Request identity lives on `req.identity` (not `req.auth`, which the MCP SDK uses).

## Translations (i18n)

The UI uses a small, dependency-free i18n module in `client/src/i18n/`.

- **English is the source.** Every key lives in `client/src/i18n/en/`, split into namespaces (`board.ts`, `ticket.ts`, `settings.ts`...).
- Other languages (currently `hu`) must have exactly the same keys. The TypeScript compiler checks this, so a missing or extra key fails `npm run build`.
- In code: `t("board.tabBacklog")`, or with variables `t("overview.daysIdle", { count: 3 })`. A message can be a string with `{placeholders}` or a `{ one, other }` pair chosen by `{count}`.
- When you add or change a string, update every language in the same change.

**Adding a language:**

1. Copy `client/src/i18n/en/` to a new folder, for example `client/src/i18n/de/`, and translate the values (keep the keys).
2. In `client/src/i18n/index.tsx`: import the dictionary, add the code to the `Lang` type, add it to `DICTS`, register it in `LANGUAGES` (with its name in that language), and let the browser detection accept it.
3. Run `npm run check`.

Server text (MCP output, API errors, logs, CLI) is English only.

## Conventions

- English in code, comments, commit messages and docs.
- TypeScript everywhere; validate all input with Zod at the edges (REST bodies, MCP tool arguments).
- Keep changes small and focused. Match the surrounding style.
- New behavior that touches auth, keys or the workflow deserves a test in `server/test/`.
- User-facing writing style: plain words, short sentences, no em dashes.
