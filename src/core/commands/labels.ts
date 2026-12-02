import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, type Command } from "../command";
import { CATEGORY_COLORS, type CategoryColor, type ID } from "../model";
import type { Snapshot } from "../snapshot";

/**
 * Creating categories, tags and task types, used inline from forms ("Create 'Lab work'").
 * The caller passes the new id, so the form can select the new item straight away.
 * Renaming, recolouring, merging and deleting will live on the Settings page.
 */
export const NAME_MAX = 40;

export interface NewLabel { id: ID; name: string }

function checkName(name: string, taken: { name: string }[], what: string): string | null {
  const clean = name.trim();
  if (!clean) return `Enter a ${what} name.`;
  if (clean.length > NAME_MAX) return `Keep ${what} names to ${NAME_MAX} characters.`;
  if (taken.some((x) => x.name.toLowerCase() === clean.toLowerCase())) return `There is already a ${what} called “${clean}”.`;
  return null;
}

/** The colour used least so far, earliest in the palette on a tie, so new categories spread across the palette. */
export function nextCategoryColor(snap: Snapshot): CategoryColor {
  const uses = new Map<CategoryColor, number>(CATEGORY_COLORS.map((c) => [c, 0]));
  for (const c of snap.categories) uses.set(c.color, (uses.get(c.color) ?? 0) + 1);
  return CATEGORY_COLORS.reduce((best, c) => ((uses.get(c) ?? 0) < (uses.get(best) ?? 0) ? c : best), CATEGORY_COLORS[0]);
}

const nextOrder = (list: { order: number }[]) => Math.max(0, ...list.map((x) => x.order)) + 1;
const idTaken = (snap: Snapshot, id: ID) => [...snap.categories, ...snap.tags, ...snap.taskTypes].some((x) => x.id === id);

export const createCategory: Command<NewLabel> = (ctx, { id, name }) => {
  const problem = checkName(name, ctx.snap.categories, "category") ?? (idTaken(ctx.snap, id) ? "That id is already in use." : null);
  if (problem) return fail(problem);
  return done(new ChangeBuilder().put("categories", { id, ...stamp(ctx), name: name.trim(), color: nextCategoryColor(ctx.snap), order: nextOrder(ctx.snap.categories) }));
};

export const createTag: Command<NewLabel> = (ctx, { id, name }) => {
  const problem = checkName(name, ctx.snap.tags, "tag") ?? (idTaken(ctx.snap, id) ? "That id is already in use." : null);
  if (problem) return fail(problem);
  return done(new ChangeBuilder().put("tags", { id, ...stamp(ctx), name: name.trim(), order: nextOrder(ctx.snap.tags) }));
};

export const createTaskType: Command<NewLabel> = (ctx, { id, name }) => {
  const problem = checkName(name, ctx.snap.taskTypes, "task type") ?? (idTaken(ctx.snap, id) ? "That id is already in use." : null);
  if (problem) return fail(problem);
  return done(new ChangeBuilder().put("taskTypes", { id, ...stamp(ctx), name: name.trim() }));
};
