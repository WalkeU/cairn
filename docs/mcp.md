# MCP and agents

Cairn exposes its board to AI coding agents through the [Model Context Protocol](https://modelcontextprotocol.io). Claude Code, Codex and any other MCP client can look up where you left off, open tickets, log decisions and close work, and you see all of it in the UI.

<img alt="Settings, API tokens, with setup snippets" src="images/mcp-tokens.png" width="720">

## The endpoint

- **URL:** `POST /mcp`, for example `http://localhost:3000/mcp`.
- **Transport:** Streamable HTTP, stateless. Every request gets a fresh server, so there are no MCP sessions to keep alive. Other methods (such as `GET`) return `405`.
- **Auth:** an API token in the `Authorization: Bearer cairn_...` header. A browser session cookie is never accepted here. With `CAIRN_AUTH=off` no token is needed.
- **Author:** every change an agent makes is logged under the token's name. Override it per client with the `?client=` query parameter or the `X-Cairn-Client` header (at most 40 characters). Without a token or override, the author is `claude`.
- **Instructions:** the server sends its workflow rules (statuses, when to open tickets, how to finish them) as MCP instructions, so every client gets the same guidance.
- **Output:** tool results are plain text and markdown, written for the model.

## Create a token

1. Open **Settings > API tokens**.
2. Enter a name and optionally an expiry (1-3650 days). Use one token per agent and machine, such as `claude-laptop`, `codex-desktop` or `hermes`. The name becomes the author in the log, and you can revoke each one on its own.
3. Copy the token. It is shown only once (Cairn stores only its hash).

Right after creation, Cairn shows ready-to-paste setup snippets with your server's URL and the new token filled in.

## Client setup

Replace `http://localhost:3000` with your server's address and `cairn_...` with your token.

### Claude Code

```bash
claude mcp add --transport http --scope user cairn "http://localhost:3000/mcp" --header "Authorization: Bearer cairn_..."
```

`--scope user` makes Cairn available in every repo on this machine.

### Codex

In `~/.codex/config.toml`:

```toml
[mcp_servers.cairn]
url = "http://localhost:3000/mcp"
http_headers = { Authorization = "Bearer cairn_..." }
```

### Hermes Agent

In `~/.hermes/config.yaml`, under `mcp_servers:`:

```yaml
mcp_servers:
  cairn:
    url: "http://localhost:3000/mcp"
    headers:
      Authorization: "Bearer cairn_..."
```

### Other clients

Any client that supports remote MCP servers over Streamable HTTP works. Configure:

- URL: `http://<host>:<port>/mcp`
- Header: `Authorization: Bearer cairn_...`
- Optional header: `X-Cairn-Client: <name>` to set the author name.

### With auth switched off

With `CAIRN_AUTH=off`, leave out the header and name the client in the URL instead:

```bash
claude mcp add --transport http --scope user cairn "http://localhost:3000/mcp?client=claude-laptop"
```

## Which project? The git remote decides

A Cairn project is tied to its git repo, not to a folder. The same repo has the same remote on every machine, in every worktree and in a fresh cloud checkout. So at the start of work, the agent runs:

```bash
git remote get-url origin
```

and passes the output as the `project` argument. A project key (`SHOP`) works too.

**Accepted remote forms.** Any of these identify the same repo:

- `https://github.com/acme/shop.git`
- `git@github.com:acme/shop.git`
- `ssh://git@git.example.com:2222/acme/shop`
- `github.com/acme/shop`
- `acme/shop` (short form, assumed to be GitHub)

Cairn stores remotes normalized (lowercase, no scheme, credentials, port or `.git`), for example `github.com/acme/shop`.

**Resolution order:**

1. `*` or `general`: the general project.
2. A project key.
3. An exact remote match.
4. The remote's `owner/repo` part, if exactly one project has it. This covers cloud sessions that see a local git proxy instead of the real host.
5. A path inside a project's registered local repo path (older, machine-specific setups).

Cairn never guesses from folder names. The first lines of `project_status` say which project matched and how.

**Several remotes per project.** A project can have more than one remote (a mirror on another host, the old URL of a renamed repo). Each remote belongs to one project only.

**Unknown remote.** If no project matches, `project_status` returns `project_not_found`. The agent should then ask you whether to add the remote to an existing project (`update_project` with `add_remotes`) or to create a new project (`create_project` with `remotes`). It should never guess. If a directory is not a git repo, the agent asks you for the project key.

## The general project

Every install has a built-in general project with the key `GENERAL`. It is for tickets that are not about one repo, but about several apps or everything (for example "every app gets a /healthz endpoint").

- Agents reach it with `project: "*"` (or `"general"`) wherever a project is accepted.
- It is meant for genuinely cross-project work, never as a fallback when the agent does not know the project. Then it should ask.
- `project_status` of every other project ends with the general project's top open tickets, so shared work shows up in every repo.
- It has no git remote and cannot be archived or deleted, but you can rename and recolor it.

**Moving tickets.** A ticket filed in the wrong project can be moved with `move_ticket`, the **Project** picker in the ticket panel, or `POST /api/tickets/:key/move`. It keeps its history, status and priority, gets the next key of the target project, and its old key keeps working everywhere (API, MCP, links, search). Subtasks move along; a subtask moved alone is detached from its parent.

## Tools

| Tool | What it does |
|---|---|
| `list_projects` | List projects with open and working counts, last activity and git remotes. |
| `create_project` | Register a new project with a key (2-16 characters, A-Z and 0-9) and its git remotes. Only when you ask or agree. |
| `update_project` | Change a project's name, description or remotes (`add_remotes`, `remove_remotes`, or replace with `remotes`). |
| `project_status` | Where you left off: what is due now, in every project, the tickets to finish before the next release, the project note with its version, the latest session comment of unfinished tickets, working, blocked, test and ready tickets, top todo and backlog, recently done, recent activity, and the general project's top open tickets. Call it first. |
| `search_tickets` | Filter by project, status, priority, type, tag and free text. Closed tickets are excluded unless asked for. |
| `get_ticket` | Full ticket: fields, description, where it was left off, subtasks and the complete activity log. |
| `create_ticket` | Create a ticket. Defaults: status `todo`, priority 3, type `feature`. Returns the new key. |
| `update_ticket` | Change only the given fields: title, description, status, priority, type, parent, tags, dates. |
| `answer_reminder` | Answer a reminder or deadline that is due, after you said what to do: `done` (a repeating one goes to its next day) or `snooze` until a day. |
| `move_ticket` | Move a ticket to another project. It gets a new key; the old key keeps working. |
| `start_ticket` | Move a ticket to `working` and return its details, where it was left off and a suggested git branch name. Warns if another session may be working on it. |
| `log_work` | Add a log entry to a ticket or project: `note`, `session`, `decision` or `commit` (with the sha). The latest `session` entry is shown on top of the ticket as where it was left off. |
| `complete_ticket` | Finish a ticket with a summary and a status: `test`, `ready`, `done` (default) or `dropped`. |
| `release_tickets` | After a release tag: move every `ready` ticket of the project to `done` and log the version on each. Warns about open tickets that had to be finished before it. |
| `set_handoff` | Save the project note, a few lines that belong to no single ticket. Replacing it needs `base`, its current version. |
| `handoff_history` | Earlier versions of the project note; with `version` the full text of one. |
| `restore_handoff` | Make an earlier version the current project note again. |

**Parallel sessions.** Where the work was left off is a comment on the ticket (`log_work` with `kind: session`), so sessions never overwrite each other. The latest one is shown on top of the ticket, on the project page and in `start_ticket`, `get_ticket` and `project_status`. `start_ticket` warns when an agent already started the ticket and has not left such a comment since. The project note is one short text for the whole project: a save that is not based on its current version is refused, and the answer carries the current text. Every version is kept: read it with `handoff_history` or under **Earlier versions** on the project page.

**Reminders and deadlines.** `create_ticket` and `update_ticket` take `remind_on` (look at it again that day), `remind_repeat` (`daily`, `weekly`, `monthly`), `due_on` (finished by that day) and `due_release` (finished before the project's next release). Days are `YYYY-MM-DD`; in `update_ticket` an empty string removes one. Agents set them only when you ask, so the UI marks them as your request, with the agent that saved it. A reminder comes up on its day, a deadline from the day before, both from the hour set under **Settings > General**. `project_status` then lists them first, under **DUE NOW**, also when they belong to another project, and tells the agent to bring them up with you. Closed tickets never come up. Nothing is sent outside Cairn.

**Vocabularies.** Statuses: `backlog`, `todo`, `working`, `blocked`, `test`, `ready`, `done`, `dropped`. Types: `feature`, `bug`, `chore`, `idea`, `research`. Priority: `1` (most urgent) to `4` (can wait), default `3`. Tags are ignored while they are switched off in Settings (the default).

## Recommended workflow

This is what the server's built-in instructions ask agents to do:

1. **Start of work in a repo:** `project_status` with the git remote. Read the project note, where tickets were left off, the working tickets and the top of Todo. If something is due now, the agent tells you first.
2. **Every real change gets a ticket.** Before changing code, config or docs, `start_ticket` on the ticket that covers it, or `create_ticket` with status `working` if there is none. One ticket per change you would recognize; follow-up tweaks go on the same ticket. Questions and reading need no ticket. Future ideas only when you ask (status `todo`, or `backlog` if not important).
3. **While working:** record meaningful decisions with `log_work`.
4. **Finished:** `complete_ticket` with a short summary and the status that fits:
   - `test` if you still have to check it by hand,
   - `ready` once it is verified and merged into `dev`, in a repo that ships through release branches,
   - `done` otherwise. Abandoned work becomes `dropped`.
5. **After tagging a release:** `release_tickets` with the version. Every Ready ticket becomes Done.
6. **End of session:** `log_work` with `kind: session` on the ticket: what was done, where it stopped, the very next step and any gotchas. Every ticket the session touched that is still open gets its own comment. `set_handoff` only when the project's direction changed.

## Snippet for your agent's global instructions

The MCP instructions already carry the rules, but a short block in your global instructions makes agents reliably start with Cairn. Add it to `~/.claude/CLAUDE.md` (Claude Code), `~/.codex/AGENTS.md` (Codex) or the equivalent for your agent:

```md
## Task tracking (Cairn MCP)

- Project tasks live in Cairn (MCP server `cairn`), not in TODO.md.
- At the start of work in a repo: run `git remote get-url origin`, then call `project_status` with it. Unknown remote: ask me which project it belongs to; do not create one on your own.
- Every real change (code, config or docs) gets a ticket: `start_ticket` on the open ticket that covers it, or `create_ticket` with status `working` (no need to ask). Ideas and future work only when I ask.
- Done: `complete_ticket` with a short summary (`test` if I still need to check it, `ready` if it is merged into dev, otherwise `done`). After a release tag: `release_tickets`.
- At the end of a session with real work: `log_work` with `kind: session` on every ticket you touched that is still open (what was done, where it stopped, next step, gotchas). `set_handoff` is only for the 1-3 line project note.
```
