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
  prepareRemotes,
  requireProject,
  requireTicket,
  service,
} from "./service";
import { PROJECT_KEY_RE } from "./domain";
import { APP_NAME, APP_VERSION } from "./version";
import { daySchema, prioritySchema } from "./validation";
import { REPEATS, describe } from "./schedule";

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
1. Start of work in a repo: project_status with the git remote (project note, where tickets were left off, top todo).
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
6. Before ending a session with real work (or when it has to stop), leave a comment on the ticket: log_work with kind
   session: what was done, where it stopped, the very next step, gotchas. The latest one is shown on top of the ticket,
   in start_ticket and in project_status, so the next session can go on from it. Comments never overwrite each other.
   One session has one main ticket, but may touch others: every ticket it touched that is still open gets its own short
   comment. complete_ticket's summary already is such a comment, do not write it twice.
   Bigger work or a release: one parent ticket with subtasks instead of a list of tickets in a note.
7. The project note (set_handoff) is only 1-3 lines that belong to no single ticket: what the project is heading for
   now, with the parent ticket's key, and standing gotchas. Most sessions do not touch it. Replacing it needs base = its
   version from project_status; on handoff_conflict nothing was saved. handoff_history has every earlier version.
8. If start_ticket warns that a ticket is in use, another session may be working on it: tell the user and ask before
   you go on, unless it was you who started it.
9. Reminders and deadlines. When the user wants to come back to something ("let's look at this in a week"), or it has
   to be finished by a day, put the date on a ticket (create_ticket or update_ticket): remind_on = look at it again
   that day, due_on = finished by that day, due_release = before the next release, remind_repeat = daily, weekly or
   monthly. Count relative days from the "Today" line of project_status. Only when the user asks: the UI shows them as
   the user's own request. A look back at finished work gets its own small ticket.
   When project_status lists something under "DUE NOW", tell the user about it in your first answer, before the other
   work, also when it belongs to another project. Then do what they say: look at it now, or answer_reminder with done
   (dealt with) or snooze (another day). Never answer it on your own.
   Before cutting a release: go through the "Before the next release" tickets of project_status with the user.`;

const PRIO = (p: number) => `P${p}`;

function ticketLine(t: Ticket): string {
  const dates = describe(t);
  const tags = t.tags.length ? ` [${t.tags.map((g) => g.name).join(", ")}]` : "";
  const sub = t.subtask_count ? ` (${t.subtask_done_count}/${t.subtask_count} subtasks)` : "";
  return `- ${t.key} ${PRIO(t.priority)} ${t.type} · ${t.status}: ${t.title}${tags}${sub}${dates ? ` · ${dates}` : ""}`;
}

function ticketBlock(t: Ticket): string {
  const lines = [
    `# ${t.key}: ${t.title}`,
    `status: ${t.status} (${STATUS_LABELS[t.status]}) · priority: ${PRIO(t.priority)} · type: ${t.type}`,
    `project: ${t.project_key} (${t.project_name})`,
  ];
  if (t.parent_key) lines.push(`parent: ${t.parent_key} ${t.parent_title}`);
  if (t.tags.length) lines.push(`tags: ${t.tags.map((g) => g.name).join(", ")}`);
  const dates = describe(t);
  if (dates) {
    lines.push(
      `dates: ${dates} · set by ${t.dates_by === "ui" ? "the user" : `${t.dates_by}, at the user's request`}` +
        (t.snoozed_until ? ` · snoozed until ${t.snoozed_until}` : "") +
        (t.alerts.length ? " · DUE NOW" : "")
    );
  }
  lines.push(
    `created: ${t.created_at} UTC · updated: ${t.updated_at} UTC` +
      (t.started_at ? ` · started: ${t.started_at}` : "") +
      (t.done_at ? ` · closed: ${t.done_at}` : "")
  );
  lines.push("", t.description?.trim() || "(no description)");
  return lines.join("\n");
}

/** One line, cut with a visible mark. */
function snippet(s: string, max: number): string {
  const line = s.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

/** The latest session comment in full: what the next session continues from. */
function leftOffBlock(t: Ticket): string {
  const a = activityRepo.leftOff(t.id);
  return a ? `\n## Where it was left off (${a.created_at} UTC, ${a.author})\n${a.body}` : "";
}

function activityLine(a: Activity): string {
  const where = a.ticket_key ? `${a.ticket_key} ` : "";
  const commit = a.meta && typeof a.meta.commit === "string" ? ` (commit ${a.meta.commit})` : "";
  const body = snippet(a.body ?? "", 400);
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
const dateFields = {
  remind_on: daySchema.optional().describe("reminder: the day to look at it again, YYYY-MM-DD; only when the user asks"),
  remind_repeat: z.enum(REPEATS).optional().describe("repeats the reminder, counted from remind_on"),
  due_on: daySchema.optional().describe("deadline: the day it has to be finished by, YYYY-MM-DD; only when the user asks"),
  due_release: z.boolean().optional().describe("it has to be finished before the project's next release; only when the user asks"),
};
/** In update_ticket an empty string removes the value. */
const clearable = <S extends z.ZodTypeAny>(s: S) => z.union([s, z.literal("")]);
const orNull = <V>(v: V | "" | undefined): V | null | undefined => (v === "" ? null : (v as V | undefined));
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
        "Where things were left off in a project: project note, the latest session comment of unfinished tickets, working/blocked/test/ready tickets, top todo and backlog, recently done, recent activity, and the general project's top open tickets. Call this first when starting work in a repo. project = output of git remote get-url origin (preferred), a project key, or \"*\" for the general project.",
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
        `Today: ${s.today}`,
        "",
        s.alerts.length || s.alerts_elsewhere.length
          ? `## DUE NOW: tell the user about these first, then ask what to do (answer_reminder: done or snooze)\n${[
              ...s.alerts.map(ticketLine),
              ...s.alerts_elsewhere.map((t) => `${ticketLine(t)} (other project: ${t.project_name})`),
            ].join("\n")}\n`
          : null,
        s.before_release.length ? `${sec("Before the next release", s.before_release)}\n` : null,
        s.handoff
          ? `## Project note · version ${s.handoff.version} · ${s.handoff.created_at} UTC, ${s.handoff.author}\n${s.handoff.body}`
          : "## Project note\n(none)",
        "",
        "## Where tickets were left off (latest session comments, get_ticket has the full text)",
        s.left_off.length
          ? s.left_off
              .slice(0, 10)
              .map((a) => `- ${a.ticket_key} ${a.ticket_title} · ${a.created_at} UTC, ${a.author}: ${snippet(a.body ?? "", 500)}`)
              .join("\n") + (s.left_off.length > 10 ? `\n(${s.left_off.length - 10} older ones not listed)` : "")
          : "(none)",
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
        dated: z.boolean().optional().describe("only tickets with a reminder or a deadline"),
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
          dated: a.dated,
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
      description: "Full ticket: fields, description, where it was left off (latest session comment), subtasks and the activity log.",
      inputSchema: { key: z.string().describe("e.g. SHOP-0012 or shop-12") },
    },
    (({ key }) => {
      const t = requireTicket(key);
      const subs = service.listTickets({ parentId: t.id, includeArchivedProjects: true });
      const log = activityRepo.list({ ticketId: t.id, limit: 200 }).reverse();
      return [
        ticketBlock(t),
        leftOffBlock(t),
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
        ...dateFields,
      },
    },
    ((a) => {
      const t = service.createTicket(a, author);
      const dates = describe(t);
      return `Created: ${t.key} (${t.status}, ${PRIO(t.priority)}): ${t.title}${dates ? ` · ${dates}` : ""}`;
    })
  );

  tool(
    "update_ticket",
    {
      title: "Update ticket",
      description:
        "Change ticket fields. Only given fields change. tags replaces the whole tag set (only when the user asks; ignored while tags are switched off). parent: key, or empty string to detach. remind_on, remind_repeat and due_on: an empty string removes them.",
      inputSchema: {
        key: z.string(),
        title: z.string().optional(),
        description: z.string().optional(),
        status: statusEnum.optional(),
        priority: priority.optional(),
        type: typeEnum.optional(),
        parent: z.string().optional(),
        tags: z.array(z.string()).optional(),
        remind_on: clearable(daySchema).optional().describe(dateFields.remind_on.description!),
        remind_repeat: clearable(z.enum(REPEATS)).optional().describe(dateFields.remind_repeat.description!),
        due_on: clearable(daySchema).optional().describe(dateFields.due_on.description!),
        due_release: dateFields.due_release,
      },
    },
    (({ key, remind_on, remind_repeat, due_on, ...patch }) => {
      const t = service.updateTicket(
        key,
        { ...patch, remind_on: orNull(remind_on), remind_repeat: orNull(remind_repeat), due_on: orNull(due_on) },
        author
      );
      return `Updated: ${ticketLine(t).slice(2)}`;
    })
  );

  tool(
    "answer_reminder",
    {
      title: "Answer reminder",
      description:
        "Answer a reminder or deadline that is due, after the user said what to do. action done: the reminder was dealt with (a repeating one goes to its next day; the ticket stays as it is). action snooze: do not bring it up until the given day (default tomorrow).",
      inputSchema: {
        key: z.string(),
        action: z.enum(["done", "snooze"]),
        until: daySchema.optional().describe("snooze: the day to bring it up again, YYYY-MM-DD"),
      },
    },
    (({ key, action, until }) => {
      const t = service.answerReminder(key, { action, until }, author);
      if (action === "snooze") return `${t.key}: snoozed until ${t.snoozed_until}.`;
      return `${t.key}: reminder done${t.remind_on ? `, next: ${t.remind_on}` : ""}. The ticket is still ${t.status}.`;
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
      description: "Move a ticket to working and get its details, where it was left off, and a suggested git branch name. Warns when another session may already be working on it.",
      inputSchema: { key: z.string() },
    },
    (({ key }) => {
      const { ticket: t, in_use } = service.startTicket(key, author);
      const warning = in_use
        ? `WARNING: ${t.key} is already in use: it was started and no session comment was left since. Last entry: ${in_use.created_at} UTC, ${in_use.author} (now: ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC). Another session may be working on it. Unless that was you, tell the user and ask before you go on.\n\n`
        : "";
      return `${warning}${ticketBlock(t)}\n${leftOffBlock(t)}\n\nSuggested branch: ${branchName(t)}`;
    })
  );

  tool(
    "log_work",
    {
      title: "Log work",
      description:
        "Record progress on a ticket (preferred) or on a whole project. kind: note (default), session (what was done, where it stopped, the next step; the latest one is shown on top of the ticket as where it was left off), decision (a choice and its reason), commit (pass the sha in commit).",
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
      const missed = service.projectStatus(project).before_release;
      const warning = missed.length
        ? `\n\nWARNING, tell the user: these had to be finished before this release and are still open:\n${missed.map(ticketLine).join("\n")}`
        : "";
      return done.length
        ? `${version}: ${done.length} tickets moved to done:\n${done.map(ticketLine).join("\n")}${warning}`
        : `${version}: no ready tickets, nothing changed.${warning}`;
    })
  );

  tool(
    "set_handoff",
    {
      title: "Set project note",
      description:
        "Replace the project note: 1-3 lines that belong to no single ticket (what the project is heading for now, standing gotchas). Where a ticket was left off does not go here but on the ticket: log_work with kind session. An empty text clears the note. If the note already has text, base must be its current version, otherwise nothing is saved and the current text is returned.",
      inputSchema: {
        project: z.string(),
        text: z.string(),
        base: z
          .number()
          .int()
          .optional()
          .describe("version of the note your text is based on, from project_status or your last save; not needed while the note is empty"),
      },
    },
    (({ project, text: body, base }) => {
      const { project: p, note } = service.setHandoff(project, { text: body, base }, author);
      return note?.body ? `Project note saved: ${p.key}, version ${note.version}.` : `The project note of ${p.key} is empty.`;
    })
  );

  tool(
    "handoff_history",
    {
      title: "Project note history",
      description: "Earlier versions of a project's note, newest first. With version: the full text of that one.",
      inputSchema: {
        project: z.string(),
        version: z.number().int().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    (({ project, version, limit }) => {
      const p = requireProject(project);
      if (version !== undefined) {
        const v = handoffsRepo.find(p.id, version);
        if (!v) throw new ServiceError("handoff_not_found", `${p.key} has no note version ${version}.`, 404);
        return `# ${p.key} note, version ${v.version} · ${v.created_at} UTC, ${v.author}\n${v.body ?? "(cleared)"}`;
      }
      const list = handoffsRepo.history(p.id, limit ?? 30);
      return list.length
        ? list
            .map((v) => {
              const body = v.body === null ? "(cleared)" : `${v.body.length} chars: ${snippet(v.body, 120)}`;
              return `- version ${v.version} · ${v.created_at} UTC ${v.author}: ${body}`;
            })
            .join("\n")
        : "No earlier versions.";
    })
  );

  tool(
    "restore_handoff",
    {
      title: "Restore project note",
      description:
        "Make an earlier version (from handoff_history) the current project note again. If the note has text now, base must be its current version, as with set_handoff.",
      inputSchema: { project: z.string(), version: z.number().int(), base: z.number().int().optional() },
    },
    (({ project, version, base }) => {
      const { project: p, note } = service.restoreHandoff(project, version, base, author);
      return `Restored: the note of ${p.key} has the text of version ${version} again, now version ${note!.version}.`;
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
