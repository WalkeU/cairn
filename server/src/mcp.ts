import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { STATUS_LABELS, STATUSES, TYPES, normalizeStatus, type Status } from "./domain";
import type { Activity } from "./repositories/activity";
import { activityRepo } from "./repositories/activity";
import { handoffsRepo } from "./repositories/handoffs";
import { projectsRepo, type ProjectWithStats } from "./repositories/projects";
import { tagsRepo } from "./repositories/tags";
import type { Ticket } from "./repositories/tickets";
import {
  ServiceError,
  guardGeneralProject,
  normalizeThread,
  prepareRemotes,
  requireProject,
  requireTicket,
  service,
  threadLabel,
} from "./service";
import { PROJECT_KEY_RE } from "./domain";
import { APP_NAME, APP_VERSION } from "./version";
import { prioritySchema } from "./validation";

const INSTRUCTIONS = `Cairn (trail markers for all your repos): a self-hosted ticket tracker across all of the user's repos.
Ticket keys look like SHOP-0012 (project key + number).

Identifying the project: a project is tied to its git repo, not to a folder. At the start of work in a repo run
  git remote get-url origin
in the working directory and pass its output (any form: https, ssh, with or without .git) as the "project" argument.
A project key (e.g. CAIRN) also works. If the directory is not a git repo or has no remote, ask the user for the key.
If the remote is unknown, project_status returns project_not_found: ask the user whether to add the remote to an
existing project (update_project with add_remotes) or create a new one (create_project with remotes). Never guess.
The first lines of project_status say which project was matched and how: check them.

General project: tickets that are not about one repo but several apps or everything (e.g. "every app gets a
/healthz endpoint") go into the built-in general project. Pass project "*" (or "general") for it wherever a project is
accepted. Use it only for genuinely cross-project work, never as a fallback
when you do not know the project: then ask. project_status of every repo lists the general project's open tickets
at the end. A ticket filed in the wrong project can be moved with move_ticket (it gets a new key, the old key keeps
working).

Statuses. Kanban: backlog is the "some day" list (a separate tab), todo is the commitment point (what the user
actually wants done next). The board columns follow a git flow (feature branch -> dev -> release -> main):
  backlog  some day / not important now (the user moves items between backlog and todo)
  todo     committed, to be done next
  working  being worked on (start_ticket)
  blocked  waiting on something
  test     implemented, waiting for the user to check it
  ready    verified and merged into dev, not released yet (skip it in repos without release branches)
  done     released (or finished, in a repo without a release flow)
  dropped  will not be done
Priority: 1 is the most urgent (P1), 2 important (P2), 3 normal (P3, the default), 4 can wait (P4).
The old 0 is still accepted and means 1.

Workflow:
1. Start of work in a repo: project_status with the git remote (handoff note, working tickets, top todo).
2. Every piece of real work (code, config or docs change the user asked for, including small extra requests) must have
   a ticket, so the user sees every change on the board: before changing things, start_ticket on the open ticket that
   covers it, or create_ticket with status working if there is none (do not ask first). One ticket per change the user
   would recognise, follow-up tweaks go on the same ticket. Questions and reading need no ticket.
   Ideas / future work only when the user asks: status todo by default, backlog when they say it is not important.
   Title: clear first, short second. Aim for a few words (typically 2-6, ~40 chars) in plain everyday language, in the
   language the user talks to you in (or that the project's existing tickets use): the thing + the action
   ("Login page redesign"); longer only when needed to understand it. No "then / after that" chains, conditions or
   explanations: those go in description. Same when renaming.
   Tags: do not set any unless the user explicitly asks for a tag. Never invent new tag names on your own.
3. While working, record meaningful decisions with log_work on the ticket.
4. Finished -> complete_ticket with a short summary and the status that fits:
   "test" if the user still has to check it by hand, "ready" once it is verified and merged into dev in a repo that
   ships via release branches (has a dev branch / CHANGELOG [Unreleased]), "done" otherwise. Abandoned -> "dropped".
5. After a release is tagged: release_tickets with the version; every ready ticket of the project becomes done.
6. Before ending a session with real work in a repo, call set_handoff with thread = the ticket key (or branch) you worked
   on: what was done, where it stopped, the very next step, gotchas. Each thread has its own block, so parallel sessions
   do not touch each other's. Standing facts about the project (how to run it, gotchas, open decisions) go into the
   shared block (no thread). Replacing a block that has text needs base = its version from project_status; on
   handoff_conflict nothing was saved: merge your text into the returned one and save again. Closing a ticket (done,
   dropped) removes its block; clear a finished branch's block with an empty text. Nothing is lost: handoff_history has
   every earlier version.`;

const PRIO = (p: number) => `P${p}`;

function ticketLine(t: Ticket): string {
  const tags = t.tags.length ? ` [${t.tags.map((g) => g.name).join(", ")}]` : "";
  const sub = t.subtask_count ? ` (${t.subtask_done_count}/${t.subtask_count} subtasks)` : "";
  return `- ${t.key} ${PRIO(t.priority)} ${t.type} · ${t.status}: ${t.title}${tags}${sub}`;
}

function ticketBlock(t: Ticket): string {
  const lines = [
    `# ${t.key}: ${t.title}`,
    `status: ${t.status} (${STATUS_LABELS[t.status]}) · priority: ${PRIO(t.priority)} · type: ${t.type}`,
    `project: ${t.project_key} (${t.project_name})`,
  ];
  if (t.parent_key) lines.push(`parent: ${t.parent_key} ${t.parent_title}`);
  if (t.tags.length) lines.push(`tags: ${t.tags.map((g) => g.name).join(", ")}`);
  lines.push(
    `created: ${t.created_at} UTC · updated: ${t.updated_at} UTC` +
      (t.started_at ? ` · started: ${t.started_at}` : "") +
      (t.done_at ? ` · closed: ${t.done_at}` : "")
  );
  lines.push("", t.description?.trim() || "(no description)");
  return lines.join("\n");
}

function activityLine(a: Activity): string {
  const where = a.ticket_key ? `${a.ticket_key} ` : "";
  const commit = a.meta && typeof a.meta.commit === "string" ? ` (commit ${a.meta.commit})` : "";
  const body = (a.body ?? "").replace(/\s+/g, " ").slice(0, 400);
  return `- ${a.created_at} UTC [${a.kind}] ${where}${a.author}: ${body}${commit}`;
}

function projectLine(p: ProjectWithStats): string {
  return `- ${p.key}: ${p.name} · ${p.open_count} open, ${p.in_progress_count} working${
    p.blocked_count ? `, ${p.blocked_count} blocked` : ""
  } · last activity: ${p.last_activity_at ?? "never"}${p.remotes.length ? ` · remote: ${p.remotes.join(", ")}` : " · no remote"}${
    p.archived ? " · ARCHIVED" : ""
  }${p.is_general ? ' · general project (project "*")' : ""}`;
}

function branchName(t: Ticket): string {
  const slug = t.title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `${t.key.toLowerCase()}${slug ? "-" + slug : ""}`;
}

const text = (s: string) => ({ content: [{ type: "text" as const, text: s }] });

/** Turns service errors into tool errors the model can read and recover from. */
function safe<A>(fn: (args: A) => string) {
  return async (args: A) => {
    try {
      return text(fn(args));
    } catch (err) {
      const msg =
        err instanceof ServiceError ? `${err.code}: ${err.message}` : `error: ${(err as Error).message}`;
      return { ...text(msg), isError: true };
    }
  };
}

// Accepts the pre-v0.3 names too (backlog, next, in_progress, review) for older agents.
const statusEnum = z.preprocess(normalizeStatus, z.enum(STATUSES));
const typeEnum = z.enum(TYPES);
// 1 (most urgent) - 4. The old most urgent value 0 is still accepted from older agents and stored as 1.
const priority = prioritySchema.describe("1 = most urgent (P1) ... 4 = can wait (P4); 0 is accepted as 1");

function buildServer(author: string): McpServer {
  const server = new McpServer(
    { name: APP_NAME, version: APP_VERSION },
    { instructions: INSTRUCTIONS }
  );

  // The SDK's registerTool generics send tsc into an out-of-memory spiral with
  // zod; type the handler args ourselves and hand the SDK a plain shape.
  function tool<S extends z.ZodRawShape>(
    name: string,
    config: { title: string; description: string; inputSchema: S },
    fn: (args: z.infer<z.ZodObject<S>>) => string
  ) {
    (server.registerTool as unknown as (n: string, c: unknown, cb: unknown) => void).call(
      server,
      name,
      config,
      safe(fn)
    );
  }

  tool(
    "list_projects",
    {
      title: "List projects",
      description: "List all projects with open/in-progress counts, last activity and git remotes.",
      inputSchema: { include_archived: z.boolean().optional() },
    },
    (({ include_archived }) => {
      const list = projectsRepo.list(!!include_archived);
      return list.length ? list.map(projectLine).join("\n") : "No projects yet. Create one with create_project.";
    })
  );

  tool(
    "create_project",
    {
      title: "New project",
      description:
        "Register a new project (only when the user asks or agrees). key: 2-16 chars A-Z/0-9, used as ticket prefix (e.g. SHOP). remotes: git remote URLs of the repo (git remote get-url origin), any form; they identify the project from any clone, worktree or machine.",
      inputSchema: {
        key: z.string(),
        name: z.string(),
        remotes: z.array(z.string()).optional(),
        description: z.string().optional(),
      },
    },
    (({ key, name, remotes, description }) => {
      const k = key.trim().toUpperCase();
      if (!PROJECT_KEY_RE.test(k)) throw new ServiceError("invalid_key", "The key is 2-16 characters, A-Z and 0-9, starting with a letter.");
      if (projectsRepo.findByKey(k)) throw new ServiceError("key_taken", `A project with key ${k} already exists.`);
      const clean = remotes ? prepareRemotes(remotes) : [];
      const p = projectsRepo.create({ key: k, name, remotes: clean, description });
      return `Created: ${p.key} (${p.name})${
        clean.length ? ` · remote: ${clean.join(", ")}` : " · no remote yet, add one with update_project"
      }`;
    })
  );

  tool(
    "update_project",
    {
      title: "Update project",
      description:
        "Change a project's name, description or git remotes. add_remotes appends (a renamed repo's new URL, a Gitea mirror), remove_remotes removes, remotes replaces the whole list. project = key or git remote.",
      inputSchema: {
        project: z.string(),
        name: z.string().optional(),
        description: z.string().optional(),
        remotes: z.array(z.string()).optional(),
        add_remotes: z.array(z.string()).optional(),
        remove_remotes: z.array(z.string()).optional(),
      },
    },
    (({ project, name, description, remotes, add_remotes, remove_remotes }) => {
      const p = requireProject(project);
      let list: string[] = remotes ?? p.remotes;
      if (add_remotes) list = [...list, ...add_remotes];
      guardGeneralProject(p, { remotes: list });
      if (remove_remotes) {
        const drop = prepareRemotes(remove_remotes, p.id);
        list = prepareRemotes(list, p.id).filter((r) => !drop.includes(r));
      }
      const changed = !!(remotes || add_remotes || remove_remotes);
      const u = projectsRepo.update(p.id, {
        name: name?.trim() || undefined,
        description,
        remotes: changed ? prepareRemotes(list, p.id) : undefined,
      })!;
      return `Updated: ${u.key} (${u.name}) · remote: ${u.remotes.length ? u.remotes.join(", ") : "none"}`;
    })
  );

  tool(
    "project_status",
    {
      title: "Where did I leave off?",
      description:
        "Where things were left off in a project: handoff note, working/blocked/test/ready tickets, top todo and backlog, recently done, recent activity, and the general project's top open tickets. Call this first when starting work in a repo. project = output of git remote get-url origin (preferred), a project key, or \"*\" for the general project.",
      inputSchema: { project: z.string() },
    },
    (({ project }) => {
      const s = service.projectStatus(project);
      const p = s.project;
      const via = projectsRepo.resolveDetailed(project)?.via;
      const VIA: Record<string, string> = {
        general: 'general project ("*")',
        key: "by key",
        remote: "by git remote",
        remote_tail: "by the remote's owner/repo part (different host)",
        path: "by local path",
      };
      const sec = (title: string, items: Ticket[]) =>
        `## ${title}\n${items.length ? items.map(ticketLine).join("\n") : "(none)"}`;
      return [
        `# ${p.key}: ${p.name}`,
        `Matched project: ${p.key} (${via ? VIA[via] : "?"}) · remote: ${p.remotes.length ? p.remotes.join(", ") : "none registered"}`,
        "",
        "## Handoff (where I left off), one block per thread",
        s.handoffs.length
          ? s.handoffs
              .map((b) => `### [${threadLabel(b.thread)}] version ${b.version} · ${b.created_at} UTC, ${b.author}\n${b.body}`)
              .join("\n\n")
          : "(no handoff note yet)",
        "",
        sec("Working", s.working),
        sec("Blocked", s.blocked),
        sec("Test (waiting for the user to check)", s.test),
        sec("Ready (on dev, waiting for a release)", s.ready),
        sec(`Todo, top (${s.todo_count} in total)`, s.todo_top),
        sec(`Backlog, top (${s.backlog_count} in total)`, s.backlog_top),
        sec("Recently done", s.recently_done),
        `## Activity (latest)\n${s.activity.length ? s.activity.map(activityLine).join("\n") : "(empty)"}`,
        s.general
          ? `\n${sec(
              `General project (${s.general.key}) open tickets, top (${s.general.open_count} in total, project "*")`,
              s.general.open_top
            )}`
          : null,
      ]
        .filter((l) => l !== null)
        .join("\n");
    })
  );

  tool(
    "search_tickets",
    {
      title: "Search tickets",
      description:
        "Filter tickets. All filters optional and combined with AND. Closed tickets (done/dropped) are excluded unless include_closed is true or status lists them. query matches title, description, log text and keys like shop-12.",
      inputSchema: {
        project: z.array(z.string()).optional().describe('project keys or git remote URLs; "*" = the general project'),
        status: z.array(statusEnum).optional(),
        priority: z.array(priority).optional(),
        type: z.array(typeEnum).optional(),
        tag: z.array(z.string()).optional().describe("tag names"),
        query: z.string().optional(),
        include_closed: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    ((a) => {
      const statuses: Status[] | undefined =
        a.status ?? (a.include_closed ? undefined : STATUSES.filter((s) => s !== "done" && s !== "dropped"));
      const tagIds = a.tag
        ?.map((n) => tagsRepo.findByName(n)?.id)
        .filter((x): x is number => !!x);
      if (a.tag?.length && !tagIds?.length) return "No such tag.";
      const list = service
        .listTickets({
          projects: a.project,
          statuses,
          priorities: a.priority,
          types: a.type,
          tagIds,
          query: a.query,
        })
        .sort((x, y) => x.priority - y.priority || x.project_key.localeCompare(y.project_key) || x.number - y.number)
        .slice(0, a.limit ?? 50);
      return list.length ? `${list.length} tickets:\n${list.map(ticketLine).join("\n")}` : "No matches.";
    })
  );

  tool(
    "get_ticket",
    {
      title: "Ticket details",
      description: "Full ticket: fields, description, subtasks and the complete activity log.",
      inputSchema: { key: z.string().describe("e.g. SHOP-0012 or shop-12") },
    },
    (({ key }) => {
      const t = requireTicket(key);
      const subs = service.listTickets({ parentId: t.id, includeArchivedProjects: true });
      const log = activityRepo.list({ ticketId: t.id, limit: 200 }).reverse();
      return [
        ticketBlock(t),
        subs.length ? `\n## Subtasks\n${subs.map(ticketLine).join("\n")}` : "",
        `\n## Activity\n${log.length ? log.map(activityLine).join("\n") : "(empty)"}`,
      ].join("\n");
    })
  );

  tool(
    "create_ticket",
    {
      title: "New ticket",
      description:
        "Create a ticket. project: the repo's git remote or project key; \"*\" puts it into the general project when it is about several apps or everything, not about this repo (never as a guess when the project is unknown: ask). Defaults: status todo (use backlog for not-important / some-day items), priority 3 (P3 normal; 1 is the most urgent, 4 can wait), type feature. parent = key of a parent ticket in the same project. tags = names (created if missing): only when the user explicitly asks for tags, never invent them; ignored while tags are switched off in the Cairn settings (the default). Returns the new key.",
      inputSchema: {
        project: z.string().describe('git remote URL or project key; "*" = the general project (cross-project tickets)'),
        title: z
          .string()
          .describe('short and clear, typically 2-6 words in the language the user talks to you in, e.g. "Login page redesign"; details go in description'),
        description: z.string().optional().describe("markdown"),
        status: statusEnum.optional(),
        priority: priority.optional(),
        type: typeEnum.optional(),
        parent: z.string().optional(),
        tags: z.array(z.string()).optional(),
      },
    },
    ((a) => {
      const t = service.createTicket(a, author);
      return `Created: ${t.key} (${t.status}, ${PRIO(t.priority)}): ${t.title}`;
    })
  );

  tool(
    "update_ticket",
    {
      title: "Update ticket",
      description:
        "Change ticket fields. Only given fields change. tags replaces the whole tag set (only when the user asks; ignored while tags are switched off). parent: key, or empty string to detach.",
      inputSchema: {
        key: z.string(),
        title: z.string().optional(),
        description: z.string().optional(),
        status: statusEnum.optional(),
        priority: priority.optional(),
        type: typeEnum.optional(),
        parent: z.string().optional(),
        tags: z.array(z.string()).optional(),
      },
    },
    (({ key, ...patch }) => {
      const t = service.updateTicket(key, patch, author);
      return `Updated: ${ticketLine(t).slice(2)}`;
    })
  );

  tool(
    "move_ticket",
    {
      title: "Move ticket",
      description:
        'Move a ticket to another project (e.g. into the general project with project "*", or out of it into the repo it turned out to be about). It keeps its history, status and priority and gets the next key of the target project; the old key keeps working everywhere. Subtasks move along; a subtask moved alone is detached from its parent. Only when the user asks or clearly agrees.',
      inputSchema: {
        key: z.string().describe("ticket key, e.g. SHOP-0003"),
        project: z.string().describe('target: project key, git remote, or "*" for the general project'),
      },
    },
    (({ key, project }) => {
      const before = requireTicket(key);
      const t = service.moveTicket(key, project, author);
      const subs = t.subtask_count ? ` (with ${t.subtask_count} subtasks)` : "";
      return `Moved: ${before.key} -> ${t.key} (${t.project_key}, ${t.project_name})${subs}. The old key keeps working.`;
    })
  );

  tool(
    "start_ticket",
    {
      title: "Start ticket",
      description: "Move a ticket to working and get its details plus a suggested git branch name.",
      inputSchema: { key: z.string() },
    },
    (({ key }) => {
      const t = service.updateTicket(key, { status: "working" }, author);
      return `${ticketBlock(t)}\n\nSuggested branch: ${branchName(t)}`;
    })
  );

  tool(
    "log_work",
    {
      title: "Log work",
      description:
        "Record progress on a ticket (preferred) or on a whole project. kind: note (default), session (summary of a work session), decision (a choice and its reason), commit (pass the sha in commit).",
      inputSchema: {
        ticket: z.string().optional().describe("ticket key"),
        project: z.string().optional().describe("project key or git remote, when not about one ticket"),
        text: z.string(),
        kind: z.enum(["note", "session", "decision", "commit"]).optional(),
        commit: z.string().optional(),
      },
    },
    (({ ticket, project, text: body, kind, commit }) => {
      const a = service.log({ ticket, project }, { body, kind, commit }, author);
      return `Logged (${a.kind}) on ${a.ticket_key ?? a.project_key}.`;
    })
  );

  tool(
    "complete_ticket",
    {
      title: "Complete ticket",
      description:
        "Finish work on a ticket with a short summary of what was done (logged as a session entry). status: test (user still has to check it), ready (verified and merged into dev, waiting for a release), done (default: released, or no release flow in this repo) or dropped (abandoned).",
      inputSchema: {
        key: z.string(),
        summary: z.string(),
        status: z.enum(["test", "ready", "done", "dropped"]).optional(),
      },
    },
    (({ key, summary, status }) => {
      service.log({ ticket: key }, { body: summary, kind: "session" }, author);
      const t = service.updateTicket(key, { status: status ?? "done" }, author);
      const siblingsOpen = t.parent_id
        ? service.listTickets({ parentId: t.parent_id }).filter((s) => !service.isClosed(s.status)).length
        : -1;
      const parentNote = siblingsOpen === 0 ? `\nAll subtasks of the parent (${t.parent_key}) are closed.` : "";
      return `${t.key} -> ${t.status} (${STATUS_LABELS[t.status]}).${parentNote}`;
    })
  );

  tool(
    "release_tickets",
    {
      title: "Release tickets",
      description:
        "A release was tagged: move every ready ticket of the project to done and log the version on each. Call it after the release tag is pushed. project = git remote or project key, version like v0.3.0.",
      inputSchema: { project: z.string(), version: z.string().min(1).max(40) },
    },
    (({ project, version }) => {
      const done = service.releaseTickets(project, version.trim(), author);
      return done.length
        ? `${version}: ${done.length} tickets moved to done:\n${done.map(ticketLine).join("\n")}`
        : `${version}: no ready tickets, nothing changed.`;
    })
  );

  tool(
    "set_handoff",
    {
      title: "Set handoff note",
      description:
        "Save one block of the project's where-I-left-off note; the other blocks stay as they are. Call at the end of every session: what was done, where it stopped, the next concrete step, open questions/gotchas. Markdown, keep it short. An empty text clears the block. If the block already has text, base must be its current version, otherwise nothing is saved and the current text is returned for merging.",
      inputSchema: {
        project: z.string(),
        text: z.string(),
        thread: z
          .string()
          .max(120)
          .optional()
          .describe("ticket key (preferred) or branch you worked on; omit for the shared block with the project's standing facts"),
        base: z
          .number()
          .int()
          .optional()
          .describe("version of the block your text is based on, from project_status or your last save; not needed for a new block"),
      },
    },
    (({ project, text: body, thread, base }) => {
      const { project: p, block } = service.setHandoff(project, { text: body, thread, base }, author);
      const name = `${p.key} [${threadLabel(normalizeThread(thread))}]`;
      return block?.body ? `Handoff block saved: ${name}, version ${block.version}.` : `Handoff block is empty: ${name}.`;
    })
  );

  tool(
    "handoff_history",
    {
      title: "Handoff history",
      description:
        "Earlier versions of a project's handoff blocks, newest first. With version: the full text of that one. thread narrows the list (\"shared\" = the shared block).",
      inputSchema: {
        project: z.string(),
        thread: z.string().optional(),
        version: z.number().int().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    (({ project, thread, version, limit }) => {
      const p = requireProject(project);
      if (version !== undefined) {
        const v = handoffsRepo.find(p.id, version);
        if (!v) throw new ServiceError("handoff_not_found", `${p.key} has no handoff version ${version}.`, 404);
        return `# ${p.key} [${threadLabel(v.thread)}] version ${v.version} · ${v.created_at} UTC, ${v.author}\n${v.body ?? "(cleared)"}`;
      }
      const list = handoffsRepo.history(p.id, thread === undefined ? undefined : normalizeThread(thread), limit ?? 30);
      return list.length
        ? list
            .map((v) => {
              const body = v.body === null ? "(cleared)" : `${v.body.length} chars: ${v.body.replace(/\s+/g, " ").slice(0, 120)}`;
              return `- version ${v.version} [${threadLabel(v.thread)}] ${v.created_at} UTC ${v.author}: ${body}`;
            })
            .join("\n")
        : "No handoff versions.";
    })
  );

  tool(
    "restore_handoff",
    {
      title: "Restore handoff version",
      description:
        "Make an earlier version (from handoff_history) the current text of its block again. If the block has text now, base must be its current version, as with set_handoff.",
      inputSchema: { project: z.string(), version: z.number().int(), base: z.number().int().optional() },
    },
    (({ project, version, base }) => {
      const { project: p, block } = service.restoreHandoff(project, version, base, author);
      return `Restored: ${p.key} [${threadLabel(block!.thread)}] has the text of version ${version} again, now version ${block!.version}.`;
    })
  );

  return server;
}

/** Stateless Streamable HTTP: a fresh server + transport per request. */
export async function handleMcp(req: Request, res: Response) {
  const client =
    (typeof req.headers["x-cairn-client"] === "string" && req.headers["x-cairn-client"]) ||
    (typeof req.query.client === "string" && req.query.client) ||
    (req.identity?.kind === "token" && req.identity.token.name) ||
    "claude";
  const author = client.slice(0, 40);
  const server = buildServer(author);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("MCP error:", err);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  }
}
