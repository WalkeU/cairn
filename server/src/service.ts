// Business operations shared by the REST API and the MCP server. Everything
// that changes a ticket or project goes through here so the activity log
// (activity log) stays complete no matter which door the change came in by.

import { db } from "./db";
import {
  CLOSED_STATUSES,
  DEFAULT_PRIORITY,
  STATUS_LABELS,
  formatKey,
  parseKey,
  type ActivityKind,
  type Status,
  type TicketType,
} from "./domain";
import { activityRepo, type Activity } from "./repositories/activity";
import { handoffsRepo, type HandoffVersion } from "./repositories/handoffs";
import { projectsRepo, type ProjectWithStats } from "./repositories/projects";
import { tagsRepo } from "./repositories/tags";
import { settingsRepo } from "./repositories/settings";
import { addDays, describe, nextOccurrence, type SchedulePatch } from "./schedule";
import { cleanRemotes, normalizeRemote } from "./remotes";
import { ticketsRepo, type Ticket, type TicketFilter } from "./repositories/tickets";

export class ServiceError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    /** Extra fields for the API answer, e.g. the current text on a conflict. */
    public details?: Record<string, unknown>
  ) {
    super(message);
  }
}

export function requireProject(ref: string): ProjectWithStats {
  const p = projectsRepo.resolve(ref);
  if (!p) {
    const remote = normalizeRemote(ref);
    const hint = remote
      ? ` This git remote (${remote}) is not registered to any project: add it to an existing one (update_project add_remotes) or create a new one (create_project remotes). Ask the user which.`
      : ' Pass a project key or the repo\'s git remote (git remote get-url origin). list_projects shows the existing ones. For tickets not tied to one project: "*".';
    throw new ServiceError("project_not_found", `No such project: ${ref}.${hint}`, 404);
  }
  return p;
}

/**
 * Normalizes a list of remotes for a project and rejects invalid ones and
 * remotes that already belong to another project (a remote names one project).
 */
export function prepareRemotes(list: readonly string[], selfId?: number): string[] {
  const { remotes, invalid } = cleanRemotes(list);
  if (invalid.length) {
    throw new ServiceError("invalid_remote", `Not a valid git remote: ${invalid.join(", ")}`);
  }
  for (const r of remotes) {
    const owner = projectsRepo.findByRemote(r);
    if (owner && owner.id !== selfId) {
      throw new ServiceError("remote_taken", `The remote ${r} already belongs to project ${owner.key}.`, 409);
    }
  }
  return remotes;
}

/** Finds a ticket by its key, or by an old key it had before it was moved. */
export function findTicket(key: string): Ticket | undefined {
  const parsed = parseKey(key);
  if (!parsed) return undefined;
  return (
    ticketsRepo.findByKey(parsed.projectKey, parsed.number) ??
    ticketsRepo.findByAlias(parsed.projectKey, parsed.number)
  );
}

/**
 * The general project can be renamed, recolored and described, but not
 * archived, deleted or tied to a git remote (a remote would route a repo's
 * tickets into it).
 */
export function guardGeneralProject(
  p: ProjectWithStats,
  change: { archived?: boolean; remotes?: readonly string[]; deleting?: boolean }
) {
  if (!p.is_general) return;
  if (change.deleting) {
    throw new ServiceError("general_project", `${p.key} is the general project and cannot be deleted.`, 409);
  }
  if (change.archived) {
    throw new ServiceError("general_project", `${p.key} is the general project and cannot be archived.`, 409);
  }
  if (change.remotes?.length) {
    throw new ServiceError("general_project", `${p.key} is the general project and cannot have git remotes.`, 409);
  }
}

export function requireTicket(key: string): Ticket {
  const t = findTicket(key);
  if (!t) throw new ServiceError("ticket_not_found", `No such ticket: ${key}`, 404);
  return t;
}

function resolveParent(ref: string | null | undefined, projectId: number, selfId?: number) {
  if (ref === undefined) return undefined;
  if (ref === null || ref === "") return null;
  const parent = requireTicket(ref);
  if (parent.project_id !== projectId) {
    throw new ServiceError("parent_other_project", "The parent ticket is in another project.");
  }
  if (parent.id === selfId) throw new ServiceError("parent_self", "A ticket cannot be its own parent.");
  if (parent.parent_id) {
    throw new ServiceError("nested_subtasks", "A subtask cannot have subtasks.");
  }
  return parent.id;
}

function statusLine(from: Status, to: Status) {
  return `${STATUS_LABELS[from]} → ${STATUS_LABELS[to]}`;
}

/** Stores changed dates on a ticket and logs them. Call inside the transaction of the change. */
function applySchedule(ticketId: number, patch: SchedulePatch, author: string) {
  const t = ticketsRepo.findById(ticketId)!;
  const next = {
    due_on: patch.due_on !== undefined ? patch.due_on : t.due_on,
    due_release: patch.due_release ?? t.due_release,
    remind_on: patch.remind_on !== undefined ? patch.remind_on : t.remind_on,
    remind_repeat: patch.remind_repeat !== undefined ? patch.remind_repeat : t.remind_repeat,
  };
  if (!next.remind_on) {
    if (patch.remind_repeat) {
      throw new ServiceError("repeat_without_day", "A repeating reminder needs its first day (remind_on).");
    }
    next.remind_repeat = null;
  }
  const dayChanged = next.remind_on !== t.remind_on;
  const dueChanged = next.due_on !== t.due_on;
  if (!dayChanged && !dueChanged && next.due_release === t.due_release && next.remind_repeat === t.remind_repeat) return;
  if (service.isClosed(t.status) && ((patch.remind_on && dayChanged) || (patch.due_on && dueChanged) || (patch.due_release && !t.due_release))) {
    throw new ServiceError(
      "ticket_closed",
      `${t.key} is closed, so its dates would never come up. Reopen it, or create a follow-up ticket with the date.`,
      409
    );
  }
  ticketsRepo.setSchedule(ticketId, {
    ...next,
    remind_anchor: dayChanged ? next.remind_on : t.remind_anchor,
    snoozed_until: dayChanged || dueChanged ? null : t.snoozed_until,
    dates_by: author,
  });
  activityRepo.add({
    project_id: t.project_id,
    ticket_id: t.id,
    kind: "note",
    body: `Dates: ${describe(next) || "none"}`,
    author,
    meta: { dates: true },
  });
}

export const service = {
  createTicket(
    input: {
      project: string;
      title: string;
      description?: string | null;
      status?: Status;
      priority?: number;
      type?: TicketType;
      parent?: string | null;
      tag_ids?: number[];
      tags?: string[];
    } & SchedulePatch,
    author: string
  ): Ticket {
    const project = requireProject(input.project);
    return db.transaction(() => {
      const parentId = resolveParent(input.parent, project.id) ?? null;
      const ticket = ticketsRepo.insert({
        project_id: project.id,
        number: projectsRepo.takeNumber(project.id),
        title: input.title,
        description: input.description ?? null,
        status: input.status ?? "todo",
        priority: input.priority ?? DEFAULT_PRIORITY,
        type: input.type ?? "feature",
        parent_id: parentId,
      });
      // Tags switched off in the settings: silently ignore them.
      const tagIds = settingsRepo.get().tags_enabled ? [...(input.tag_ids ?? []), ...tagNamesToIds(input.tags)] : [];
      if (tagIds.length) tagsRepo.setTicketTags(ticket.id, tagIds);
      activityRepo.add({
        project_id: project.id,
        ticket_id: ticket.id,
        kind: "created",
        body: ticket.title,
        author,
      });
      applySchedule(ticket.id, input, author);
      return ticketsRepo.findById(ticket.id)!;
    })();
  },

  updateTicket(
    key: string,
    patch: {
      title?: string;
      description?: string | null;
      status?: Status;
      priority?: number;
      type?: TicketType;
      parent?: string | null;
      tag_ids?: number[];
      tags?: string[];
    } & SchedulePatch,
    author: string
  ): Ticket {
    const existing = requireTicket(key);
    return db.transaction(() => {
      const parentId = resolveParent(patch.parent, existing.project_id, existing.id);
      const updated = ticketsRepo.update(existing.id, {
        title: patch.title,
        description: patch.description,
        status: patch.status,
        priority: patch.priority,
        type: patch.type,
        parent_id: parentId,
      })!;
      if ((patch.tag_ids !== undefined || patch.tags !== undefined) && settingsRepo.get().tags_enabled) {
        tagsRepo.setTicketTags(existing.id, [
          ...(patch.tag_ids ?? (patch.tags ? [] : existing.tags.map((t) => t.id))),
          ...tagNamesToIds(patch.tags),
        ]);
      }
      if (updated.status !== existing.status) {
        activityRepo.add({
          project_id: existing.project_id,
          ticket_id: existing.id,
          kind: "status",
          body: statusLine(existing.status, updated.status),
          author,
          meta: { from: existing.status, to: updated.status },
        });
      }
      applySchedule(existing.id, patch, author);
      return ticketsRepo.findById(existing.id)!;
    })();
  },

  /**
   * Answers an alert. "done": the reminder was dealt with, so a one-time one is cleared and a repeating
   * one goes to its next day. "snooze": no alert until the given day (default tomorrow); the dates stay.
   */
  answerReminder(key: string, answer: { action: "done" } | { action: "snooze"; until?: string }, author: string): Ticket {
    const t = requireTicket(key);
    const { today, alertDay } = settingsRepo.clock();
    let body: string;
    if (answer.action === "snooze") {
      const until = answer.until ?? addDays(today, 1);
      if (until <= today) throw new ServiceError("snooze_past", `The new day must be after today (${today}).`);
      if (!t.remind_on && !t.due_on) throw new ServiceError("no_reminder", `${t.key} has no reminder or deadline.`, 409);
      ticketsRepo.setSchedule(t.id, { snoozed_until: until });
      body = `Snoozed until ${until}`;
    } else {
      if (!t.remind_on) {
        throw new ServiceError(
          "no_reminder",
          `${t.key} has no reminder. A deadline goes away when the ticket is closed or its date is changed.`,
          409
        );
      }
      const next = t.remind_repeat
        ? nextOccurrence(t.remind_anchor ?? t.remind_on, t.remind_repeat, t.remind_on > alertDay ? t.remind_on : alertDay)
        : null;
      ticketsRepo.setSchedule(t.id, { remind_on: next, snoozed_until: null });
      body = `Reminder done (${t.remind_on})${next ? `, next: ${next}` : ""}`;
    }
    activityRepo.add({ project_id: t.project_id, ticket_id: t.id, kind: "note", body, author, meta: { dates: true } });
    return ticketsRepo.findById(t.id)!;
  },

  /**
   * Moves a ticket to working. `in_use` is set when an agent already started it and has not left a
   * session comment since: another session may be on it right now, so the caller can ask first.
   */
  startTicket(key: string, author: string): { ticket: Ticket; in_use: Activity | null } {
    const before = requireTicket(key);
    if (before.status !== "working") {
      return { ticket: this.updateTicket(key, { status: "working" }, author), in_use: null };
    }
    const log = activityRepo.list({ ticketId: before.id, limit: 500 });
    const started = log.findIndex((a) => a.kind === "status" || a.kind === "created");
    const left = log.findIndex((a) => a.kind === "session");
    // The log is newest first. A start from the UI is the user's own drag, not a session.
    if (started !== -1 && log[started].author !== "ui" && (left === -1 || started < left)) {
      return { ticket: before, in_use: log[0] };
    }
    activityRepo.add({
      project_id: before.project_id,
      ticket_id: before.id,
      kind: "status",
      body: "Work resumed",
      author,
      meta: { from: "working", to: "working" },
    });
    return { ticket: before, in_use: null };
  },

  reorder(status: Status, orderedIds: number[], author: string) {
    db.transaction(() => {
      const moved = ticketsRepo.reorder(status, orderedIds);
      for (const m of moved) {
        const t = ticketsRepo.findById(m.id);
        if (!t) continue;
        activityRepo.add({
          project_id: t.project_id,
          ticket_id: t.id,
          kind: "status",
          body: statusLine(m.from, status),
          author,
          meta: { from: m.from, to: status },
        });
      }
    })();
  },

  /**
   * Moves a ticket (and its subtasks) to another project. The ticket keeps its
   * id, history, status and priority; it gets the target's next number, and the
   * old key stays an alias. A subtask moved alone is detached from its parent.
   */
  moveTicket(key: string, projectRef: string, author: string): Ticket {
    const ticket = requireTicket(key);
    const target = requireProject(projectRef);
    if (target.id === ticket.project_id) {
      throw new ServiceError("same_project", `${ticket.key} is already in project ${target.key}.`);
    }
    if (target.archived) {
      throw new ServiceError("project_archived", `Project ${target.key} is archived, tickets cannot be moved into it.`, 409);
    }
    return db.transaction(() => {
      const relocate = (t: Ticket, parentId: number | null) => {
        const number = projectsRepo.takeNumber(target.id);
        const newKey = formatKey(target.key, number);
        ticketsRepo.relocate(t.id, t.key, target.id, number, parentId);
        const body = `Moved: ${t.key} -> ${newKey}`;
        const meta = { moved_from: t.key, moved_to: newKey };
        activityRepo.add({ project_id: t.project_id, ticket_id: t.id, kind: "note", body, author, meta: { ...meta, move_mirror: true } });
        activityRepo.add({ project_id: target.id, ticket_id: t.id, kind: "note", body, author, meta });
      };
      if (ticket.parent_id) {
        activityRepo.add({
          project_id: ticket.project_id,
          ticket_id: ticket.id,
          kind: "note",
          body: `Detached from parent ${ticket.parent_key} (moved to another project).`,
          author,
        });
      }
      const subtasks = ticketsRepo.list({ parentId: ticket.id, includeArchivedProjects: true });
      relocate(ticket, null);
      for (const s of subtasks) relocate(s, ticket.id);
      return ticketsRepo.findById(ticket.id)!;
    })();
  },

  deleteTicket(key: string) {
    const t = requireTicket(key);
    ticketsRepo.remove(t.id);
  },

  /** Adds a log entry to a ticket (key) or a whole project (project key / path). */
  log(
    target: { ticket?: string; project?: string },
    entry: { kind?: ActivityKind; body: string; commit?: string },
    author: string
  ): Activity {
    let projectId: number;
    let ticketId: number | null = null;
    if (target.ticket) {
      const t = requireTicket(target.ticket);
      projectId = t.project_id;
      ticketId = t.id;
    } else if (target.project) {
      projectId = requireProject(target.project).id;
    } else {
      throw new ServiceError("no_target", "A ticket or a project is required.");
    }
    return activityRepo.add({
      project_id: projectId,
      ticket_id: ticketId,
      kind: entry.kind ?? "note",
      body: entry.body,
      author,
      meta: entry.commit ? { commit: entry.commit } : null,
    });
  },

  /**
   * Saves the project note (text null clears it). A note that has text can only be replaced by a
   * caller who names its current version, so parallel sessions cannot overwrite each other unseen;
   * otherwise the save is refused and the answer carries the current text.
   */
  setHandoff(
    projectRef: string,
    input: { text: string | null; base?: number | null },
    author: string
  ): { project: ProjectWithStats; note: HandoffVersion | null } {
    const p = requireProject(projectRef);
    const text = input.text?.trim() || null;
    const note = db.transaction(() => {
      const current = handoffsRepo.current(p.id);
      if ((current?.body ?? null) === text) return current ?? null;
      if (current?.body && input.base !== current.version) {
        throw new ServiceError(
          "handoff_conflict",
          `Not saved. The note of ${p.key} already has text, and ${
            input.base == null ? "no base version was given" : `version ${input.base} is not its current version`
          }. The current text (version ${current.version}, ${current.created_at} UTC, ${current.author}) is below. ` +
            `If your text is about one ticket, put it on that ticket instead: log_work with kind session. ` +
            `Otherwise merge it into the current text so nothing still valid is lost, then save again with base ${current.version}.\n\n${current.body}`,
          409,
          { current }
        );
      }
      const saved = handoffsRepo.add(p.id, text, author);
      if (text) {
        activityRepo.add({ project_id: p.id, kind: "handoff", body: text, author, meta: { version: saved.version } });
      }
      return saved;
    })();
    return { project: projectsRepo.findById(p.id)!, note };
  },

  /** Makes an earlier version of the project note the current text again, under the same conflict rule. */
  restoreHandoff(projectRef: string, version: number, base: number | null | undefined, author: string) {
    const p = requireProject(projectRef);
    const old = handoffsRepo.find(p.id, version);
    if (!old?.body) {
      throw new ServiceError("handoff_not_found", `${p.key} has no note version ${version} with text.`, 404);
    }
    return this.setHandoff(p.key, { text: old.body, base }, author);
  },

  /** Everything needed to answer "where did I leave off?" for one project. */
  projectStatus(projectRef: string) {
    const project = requireProject(projectRef);
    const open = ticketsRepo.list({
      projectIds: [project.id],
      statuses: ["working", "blocked", "test", "ready", "todo", "backlog"],
      includeArchivedProjects: true,
    });
    const note = handoffsRepo.current(project.id);
    const by = (s: Status) => open.filter((t) => t.status === s);
    const byPriority = (s: Status) =>
      by(s)
        .slice()
        .sort((a, b) => a.priority - b.priority || a.position - b.position);
    const todo = byPriority("todo");
    const backlog = byPriority("backlog");
    // Cross-project work: the general project's open tickets show up in every repo's status.
    const generalProject = project.is_general ? undefined : projectsRepo.general();
    const generalOpen = generalProject
      ? ticketsRepo
          .list({
            projectIds: [generalProject.id],
            statuses: ["working", "blocked", "test", "ready", "todo"],
            includeArchivedProjects: true,
          })
          .sort((a, b) => a.priority - b.priority || a.position - b.position)
      : [];
    const recentlyDone = ticketsRepo
      .list({ projectIds: [project.id], statuses: ["done"], includeArchivedProjects: true })
      .sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""))
      .slice(0, 5);
    const dated = ticketsRepo.list({ dated: true }).filter((t) => t.alerts.length);
    return {
      project,
      today: settingsRepo.clock().today,
      /** Reminders and deadlines that are due now, in this project and in the others. */
      alerts: open.filter((t) => t.alerts.length),
      alerts_elsewhere: dated.filter((t) => t.project_id !== project.id),
      before_release: open.filter((t) => t.due_release),
      handoff: note?.body ? note : null,
      // Ready tickets are finished, they only wait for the release.
      left_off: activityRepo.leftOffByProject(project.id, ["working", "blocked", "test", "todo", "backlog"]),
      working: by("working"),
      blocked: by("blocked"),
      test: by("test"),
      ready: by("ready"),
      todo_top: todo.slice(0, 8),
      todo_count: todo.length,
      backlog_top: backlog.slice(0, 5),
      backlog_count: backlog.length,
      recently_done: recentlyDone,
      activity: activityRepo.list({ projectIds: [project.id], limit: 15 }),
      general: generalProject
        ? {
            key: generalProject.key,
            name: generalProject.name,
            open_top: generalOpen.slice(0, 5),
            open_count: generalOpen.length,
          }
        : null,
    };
  },

  /**
   * A release went out: every Ready ticket of the project becomes Done, with a
   * log entry naming the version. Called by the git-release flow after tagging.
   */
  releaseTickets(projectRef: string, version: string, author: string): Ticket[] {
    const project = requireProject(projectRef);
    const ready = ticketsRepo.list({ projectIds: [project.id], statuses: ["ready"], includeArchivedProjects: true });
    return db.transaction(() =>
      ready.map((t) => {
        activityRepo.add({
          project_id: project.id,
          ticket_id: t.id,
          kind: "note",
          body: `Released: ${version}`,
          author,
          meta: { release: version },
        });
        return this.updateTicket(t.key, { status: "done" }, author);
      })
    )();
  },

  listTickets(filter: TicketFilter & { projects?: string[] }) {
    const projectIds = filter.projects?.map((p) => requireProject(p).id);
    return ticketsRepo.list({ ...filter, projectIds: projectIds ?? filter.projectIds });
  },

  isClosed(status: Status) {
    return CLOSED_STATUSES.has(status);
  },
};

const TAG_PALETTE = ["#d99a3d", "#4d7ea8", "#7c6bb0", "#3a8a74", "#c85a4a", "#c15b8c"];

/** Tag names from MCP callers; unknown names are created on the fly. */
function tagNamesToIds(names?: string[]): number[] {
  if (!names?.length) return [];
  return names
    .map((n) => n.trim())
    .filter(Boolean)
    .map((name, i) => {
      const existing = tagsRepo.findByName(name);
      if (existing) return existing.id;
      const color = TAG_PALETTE[(tagsRepo.list().length + i) % TAG_PALETTE.length];
      return tagsRepo.create(name, color).id;
    });
}
