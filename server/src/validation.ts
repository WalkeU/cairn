import { z } from "zod";
import {
  ACTIVITY_KINDS,
  PRIORITY_MAX,
  PRIORITY_MIN,
  PROJECT_KEY_RE,
  STATUSES,
  TYPES,
  normalizePriority,
  normalizeStatus,
} from "./domain";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Accepts the pre-v0.3 names too (backlog, next, in_progress, review). */
export const statusSchema = z.preprocess(normalizeStatus, z.enum(STATUSES));
export const typeSchema = z.enum(TYPES);
/** 1 (most urgent) - 4. The old most urgent value 0 is still accepted and stored as 1; anything else out of range is rejected. */
export const prioritySchema = z.preprocess(normalizePriority, z.number().int().min(PRIORITY_MIN).max(PRIORITY_MAX));
export const activityKindSchema = z.enum(ACTIVITY_KINDS);

export const createProjectSchema = z.object({
  key: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .refine((s) => PROJECT_KEY_RE.test(s), "2-16 characters, starts with a letter, only A-Z and 0-9"),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(5000).nullish(),
  repo_path: z.string().max(500).nullish(),
  remotes: z.array(z.string().max(300)).max(20).optional(),
  color: hexColor.optional(),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(5000).nullish(),
  repo_path: z.string().max(500).nullish(),
  remotes: z.array(z.string().max(300)).max(20).optional(),
  color: hexColor.optional(),
  archived: z.boolean().optional(),
});

export const handoffSchema = z.object({
  text: z.string().max(20000).nullable(),
  /** Ticket key or branch name; empty or missing is the shared block. */
  thread: z.string().trim().max(120).nullish(),
  /** The version the text was edited from. Required once the block has text. */
  base: z.number().int().nullish(),
});

export const restoreHandoffSchema = z.object({
  version: z.number().int(),
  base: z.number().int().nullish(),
});

export const createTicketSchema = z.object({
  project: z.string().trim().min(1),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(50000).nullish(),
  status: statusSchema.optional(),
  priority: prioritySchema.optional(),
  type: typeSchema.optional(),
  parent: z.string().trim().nullish(),
  tag_ids: z.array(z.number().int()).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).optional(),
});

export const updateTicketSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().max(50000).nullish(),
  status: statusSchema.optional(),
  priority: prioritySchema.optional(),
  type: typeSchema.optional(),
  parent: z.string().trim().nullish(),
  tag_ids: z.array(z.number().int()).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).optional(),
});

export const moveTicketSchema = z.object({
  project: z.string().trim().min(1).max(300),
});

export const reorderSchema = z.object({
  status: statusSchema,
  orderedIds: z.array(z.number().int()).max(5000),
});

export const createActivitySchema = z.object({
  kind: activityKindSchema.exclude(["created", "status", "handoff"]).default("note"),
  body: z.string().trim().min(1).max(50000),
  commit: z.string().trim().max(80).optional(),
});

export const createTagSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: hexColor,
});

export const updateSettingsSchema = z.object({
  done_archive_days: z.number().int().min(1).max(365).optional(),
  tags_enabled: z.boolean().optional(),
  board_columns: z
    .union([z.literal("fit"), z.literal("auto"), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)])
    .optional(),
});
