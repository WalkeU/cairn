import { Router, type NextFunction, type Request, type Response } from "express";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { STATUSES, TYPES, normalizePriority, normalizeStatus, type Status, type TicketType } from "../domain";
import { activityRepo } from "../repositories/activity";
import { handoffsRepo } from "../repositories/handoffs";
import { projectsRepo } from "../repositories/projects";
import { settingsRepo } from "../repositories/settings";
import { statsRepo } from "../repositories/stats";
import { tagsRepo } from "../repositories/tags";
import { ServiceError, guardGeneralProject, prepareRemotes, requireProject, requireTicket, service } from "../service";
import {
  answerReminderSchema,
  createActivitySchema,
  createProjectSchema,
  createTagSchema,
  createTicketSchema,
  handoffSchema,
  moveTicketSchema,
  reorderSchema,
  restoreHandoffSchema,
  updateProjectSchema,
  updateSettingsSchema,
  updateTicketSchema,
} from "../validation";

export const apiRouter = Router();

const AUTHOR = "ui";

function parse<S extends ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  return schema.parse(body);
}

function csv(v: unknown): string[] | undefined {
  if (typeof v !== "string" || !v.trim()) return undefined;
  return v.split(",").map((s) => s.trim()).filter(Boolean);
}

type Handler = (req: Request, res: Response) => unknown;
const h =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = fn(req, res);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (err) {
      next(err);
    }
  };

// ---- Projects ----

apiRouter.get(
  "/projects",
  h((req) => ({ projects: projectsRepo.list(req.query.archived === "1") }))
);

apiRouter.post(
  "/projects",
  h((req, res) => {
    const input = parse(createProjectSchema, req.body);
    if (projectsRepo.findByKey(input.key)) {
      throw new ServiceError("key_taken", `A project with key ${input.key} already exists.`, 409);
    }
    const remotes = input.remotes ? prepareRemotes(input.remotes) : undefined;
    res.status(201);
    return { project: projectsRepo.create({ ...input, remotes }) };
  })
);

apiRouter.get(
  "/projects/resolve",
  h((req) => {
    const ref = String(req.query.ref ?? "");
    const project = projectsRepo.resolve(ref);
    if (!project) throw new ServiceError("project_not_found", `No project for: ${ref}`, 404);
    return { project };
  })
);

apiRouter.get(
  "/projects/:key",
  h((req) => ({ project: requireProject(req.params.key) }))
);

apiRouter.get(
  "/projects/:key/status",
  h((req) => service.projectStatus(req.params.key))
);

apiRouter.patch(
  "/projects/:key",
  h((req) => {
    const p = requireProject(req.params.key);
    const input = parse(updateProjectSchema, req.body);
    guardGeneralProject(p, input);
    const remotes = input.remotes ? prepareRemotes(input.remotes, p.id) : undefined;
    return { project: projectsRepo.update(p.id, { ...input, remotes }) };
  })
);

apiRouter.put(
  "/projects/:key/handoff",
  h((req) => service.setHandoff(req.params.key, parse(handoffSchema, req.body), AUTHOR))
);

apiRouter.get(
  "/projects/:key/handoff/history",
  h((req) => ({ versions: handoffsRepo.history(requireProject(req.params.key).id, 200) }))
);

apiRouter.post(
  "/projects/:key/handoff/restore",
  h((req) => {
    const { version, base } = parse(restoreHandoffSchema, req.body);
    return service.restoreHandoff(req.params.key, version, base, AUTHOR);
  })
);

apiRouter.post(
  "/projects/:key/activity",
  h((req, res) => {
    const input = parse(createActivitySchema, req.body);
    res.status(201);
    return { activity: service.log({ project: req.params.key }, input, AUTHOR) };
  })
);

apiRouter.delete(
  "/projects/:key",
  h((req) => {
    const p = requireProject(req.params.key);
    guardGeneralProject(p, { deleting: true });
    if (req.query.confirm !== p.key) {
      throw new ServiceError("confirm_required", "Deleting needs ?confirm=<KEY>.");
    }
    projectsRepo.remove(p.id);
    return { ok: true };
  })
);

// ---- Settings ----

apiRouter.get("/settings", h(() => ({ settings: settingsRepo.get() })));

apiRouter.put(
  "/settings",
  h((req) => ({ settings: settingsRepo.update(parse(updateSettingsSchema, req.body)) }))
);

// ---- Tickets ----

apiRouter.get(
  "/tickets",
  h((req) => {
    const statuses = csv(req.query.status)?.map((s) => normalizeStatus(s) as string).filter((s): s is Status =>
      (STATUSES as readonly string[]).includes(s)
    );
    const types = csv(req.query.type)?.filter((s): s is TicketType =>
      (TYPES as readonly string[]).includes(s)
    );
    return {
      tickets: service.listTickets({
        projects: csv(req.query.project),
        statuses,
        types,
        priorities: csv(req.query.priority)?.map((p) => Number(normalizePriority(Number(p)))).filter(Number.isInteger),
        tagIds: csv(req.query.tag)?.map(Number).filter(Number.isInteger),
        dated: req.query.dated === "1",
        query: typeof req.query.q === "string" ? req.query.q : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      }),
    };
  })
);

apiRouter.post(
  "/tickets",
  h((req, res) => {
    const input = parse(createTicketSchema, req.body);
    res.status(201);
    return { ticket: service.createTicket(input, AUTHOR) };
  })
);

// Before /tickets/:key so "reorder" is not read as a key.
apiRouter.patch(
  "/tickets/reorder",
  h((req) => {
    const { status, orderedIds } = parse(reorderSchema, req.body);
    service.reorder(status, orderedIds, AUTHOR);
    return { tickets: service.listTickets({}) };
  })
);

apiRouter.get(
  "/tickets/:key",
  h((req) => {
    const ticket = requireTicket(req.params.key);
    return {
      ticket,
      left_off: activityRepo.leftOff(ticket.id) ?? null,
      activity: activityRepo.list({ ticketId: ticket.id, limit: 500 }),
      subtasks: service.listTickets({ parentId: ticket.id }),
    };
  })
);

apiRouter.patch(
  "/tickets/:key",
  h((req) => ({
    ticket: service.updateTicket(req.params.key, parse(updateTicketSchema, req.body), AUTHOR),
  }))
);

apiRouter.delete(
  "/tickets/:key",
  h((req) => {
    service.deleteTicket(req.params.key);
    return { ok: true };
  })
);

apiRouter.post(
  "/tickets/:key/reminder",
  h((req) => ({ ticket: service.answerReminder(req.params.key, parse(answerReminderSchema, req.body), AUTHOR) }))
);

apiRouter.post(
  "/tickets/:key/move",
  h((req) => {
    const { project } = parse(moveTicketSchema, req.body);
    return { ticket: service.moveTicket(req.params.key, project, AUTHOR) };
  })
);

apiRouter.post(
  "/tickets/:key/activity",
  h((req, res) => {
    const input = parse(createActivitySchema, req.body);
    res.status(201);
    return { activity: service.log({ ticket: req.params.key }, input, AUTHOR) };
  })
);

// ---- Activity ----

apiRouter.get(
  "/activity",
  h((req) => {
    const projects = csv(req.query.project);
    return {
      activity: activityRepo.list({
        projectIds: projects?.map((p) => requireProject(p).id),
        limit: req.query.limit ? Number(req.query.limit) : 50,
      }),
    };
  })
);

apiRouter.delete(
  "/activity/:id",
  h((req) => {
    activityRepo.remove(Number(req.params.id));
    return { ok: true };
  })
);

// ---- Statistics ----

apiRouter.get("/stats", h(() => statsRepo.all()));

// ---- Tags ----

apiRouter.get("/tags", h(() => ({ tags: tagsRepo.list() })));

apiRouter.post(
  "/tags",
  h((req, res) => {
    const input = parse(createTagSchema, req.body);
    if (!settingsRepo.get().tags_enabled) {
      throw new ServiceError("tags_disabled", "Tags are switched off (Settings > Board).", 409);
    }
    if (tagsRepo.findByName(input.name)) {
      throw new ServiceError("name_taken", "A tag with this name already exists.", 409);
    }
    res.status(201);
    return { tag: tagsRepo.create(input.name, input.color) };
  })
);

apiRouter.delete(
  "/tags/:id",
  h((req) => {
    tagsRepo.remove(Number(req.params.id));
    return { ok: true };
  })
);

// ---- Errors ----

apiRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: "invalid_input", details: err.flatten() });
  }
  if (err instanceof ServiceError) {
    return res.status(err.status).json({ ...err.details, error: err.code, message: err.message });
  }
  console.error(err);
  res.status(500).json({ error: "internal_error" });
});
