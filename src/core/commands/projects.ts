import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, todayOf, touch, type Command } from "../command";
import { sessionsOf } from "../derive";
import type { ID, Project } from "../model";
import type { Snapshot } from "../snapshot";
import { LIMITS } from "./tasks";

export interface ProjectInput {
  title: string;
  notes?: string;
  categoryIds: string[];
  tagIds: string[];
  /** How long you'd like to spend on it each week. Missing means no target. */
  weeklyTargetMinutes?: number;
}

const WEEK_MINUTES = 7 * 24 * 60;

/** Field name -> message. An empty object means the input is valid. */
export function validateProject(i: ProjectInput, snap: Snapshot): Record<string, string> {
  const e: Record<string, string> = {};
  if (!i.title.trim()) e.title = "Enter a title.";
  const w = i.weeklyTargetMinutes;
  if (w !== undefined && !(w >= 1 && w <= WEEK_MINUTES)) e.weeklyTargetMinutes = "Enter hours like 4 or 2.5, or leave it blank.";
  if (i.categoryIds.length > LIMITS.categories) e.categoryIds = `Choose at most ${LIMITS.categories} categories.`;
  else if (i.categoryIds.some((id) => !snap.categories.some((c) => c.id === id))) e.categoryIds = "One of these categories no longer exists.";
  if (i.tagIds.some((id) => !snap.tags.some((t) => t.id === id))) e.tagIds = "One of these tags no longer exists.";
  return e;
}

/** Creates a project (no id) or saves changes to one (with id). */
export const saveProject: Command<ProjectInput & { id?: ID }> = (ctx, { id, ...i }) => {
  const existing = id ? ctx.snap.projects.find((p) => p.id === id) : undefined;
  if (id && !existing) return fail("That project no longer exists.");
  const fields = validateProject(i, ctx.snap);
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const record: Project = {
    ...(existing ? touch(existing, ctx) : { id: ctx.newId(), ...stamp(ctx), status: "active" as const }),
    title: i.title.trim(),
    notes: i.notes?.trim() || undefined,
    categoryIds: [...new Set(i.categoryIds)],
    tagIds: [...new Set(i.tagIds)],
    weeklyTargetMinutes: i.weeklyTargetMinutes === undefined ? undefined : Math.round(i.weeklyTargetMinutes),
  };
  return done(new ChangeBuilder().put("projects", record));
};

/**
 * Puts a project away. Its planned sessions leave the timebox: ones never worked on are deleted (project sessions
 * exist only while scheduled), partly worked ones are finished with their real minutes. Its tasks and finished
 * sessions stay as they are. Not while the timer is on one of its sessions.
 */
export const archiveProject: Command<{ id: ID }> = (ctx, { id }) => {
  const project = ctx.snap.projects.find((p) => p.id === id);
  if (!project) return fail("That project no longer exists.");
  if (project.status === "archived") return fail("That project is already archived.");
  const open = sessionsOf(id, ctx.snap.sessions).filter((s) => !s.closed);
  if (open.some((s) => s.id === ctx.snap.timer.sessionId)) return fail("Finish or skip this project's current session first.");
  const b = new ChangeBuilder().put("projects", { ...touch(project, ctx), status: "archived" });
  for (const s of open) {
    if (s.workedMinutes === 0) b.del("sessions", s.id);
    else b.put("sessions", { ...touch(s, ctx), closed: { at: ctx.now.toISOString(), day: todayOf(ctx), minutes: s.workedMinutes, by: "user" } });
    for (const slot of ctx.snap.slots) if (slot.sessionId === s.id) b.del("slots", slot.id);
  }
  return done(b);
};

/** Brings an archived project back. Sessions removed when it was archived have to be planned again. */
export const restoreProject: Command<{ id: ID }> = (ctx, { id }) => {
  const project = ctx.snap.projects.find((p) => p.id === id);
  if (!project) return fail("That project no longer exists.");
  if (project.status !== "archived") return fail("That project isn't archived.");
  return done(new ChangeBuilder().put("projects", { ...touch(project, ctx), status: "active" }));
};
