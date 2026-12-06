import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, touch, type Command, type Ctx } from "../command";
import { CATEGORY_COLORS, type Category, type CategoryColor, type ID, type Tag, type TaskType } from "../model";
import type { Snapshot } from "../snapshot";

/**
 * Creating categories, tags and task types, used inline from forms ("Create 'Lab work'").
 * The caller passes the new id, so the form can select the new item straight away.
 * Renaming, recolouring, reordering, merging and deleting will live on the Settings page.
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

/* ------------------------------------------------------------------ managing labels (Settings page) */

/**
 * The three kinds of label share these commands. `kind` says which table to use; the rest of the app stores
 * categories and tags as id lists (categoryIds, tagIds) on tasks, events and projects, and a task type as one id
 * (typeId) on tasks.
 */
export type LabelKind = "category" | "tag" | "type";

const TABLE = { category: "categories", tag: "tags", type: "taskTypes" } as const;
const WORD = { category: "category", tag: "tag", type: "task type" } as const;

/** The label records of one kind. */
export const labelsOf = (snap: Snapshot, kind: LabelKind): (Category | Tag | TaskType)[] => snap[TABLE[kind]];

/** How many tasks, events and projects use a label right now. */
export function labelUses(snap: Snapshot, kind: LabelKind, id: ID): { tasks: number; events: number; projects: number } {
  if (kind === "type") return { tasks: snap.tasks.filter((t) => t.typeId === id).length, events: 0, projects: 0 };
  const field = kind === "category" ? "categoryIds" : "tagIds";
  return {
    tasks: snap.tasks.filter((t) => t[field].includes(id)).length,
    events: snap.events.filter((e) => e[field].includes(id)).length,
    projects: snap.projects.filter((p) => p[field].includes(id)).length,
  };
}

/**
 * Replaces the label `from` with `to` (or removes it when `to` is null) on every task, event and project that has
 * it, as changes on `b`. Shared by merge and delete. A record that already has `to` just loses `from`, so a task
 * never ends up with the same category twice (and never with more than two).
 */
function swapLabel(ctx: Ctx, b: ChangeBuilder, kind: LabelKind, from: ID, to: ID | null) {
  if (kind === "type") {
    for (const t of ctx.snap.tasks) if (t.typeId === from) b.put("tasks", { ...touch(t, ctx), typeId: to ?? undefined });
    return;
  }
  const field = kind === "category" ? "categoryIds" : "tagIds";

  const swap = (ids: ID[]) => [...new Set(ids.map((x) => (x === from ? to : x)).filter((x): x is ID => x !== null))];
  for (const t of ctx.snap.tasks) if (t[field].includes(from)) b.put("tasks", { ...touch(t, ctx), [field]: swap(t[field]) });
  for (const e of ctx.snap.events) if (e[field].includes(from)) b.put("events", { ...touch(e, ctx), [field]: swap(e[field]) });
  for (const p of ctx.snap.projects) if (p[field].includes(from)) b.put("projects", { ...touch(p, ctx), [field]: swap(p[field]) });
}

/**
 * Saves a label record into the right table. TypeScript can't tell which record type goes with `TABLE[kind]` on its
 * own, so this spells it out once instead of in every command.
 */

function putLabel(b: ChangeBuilder, kind: LabelKind, record: Category | Tag | TaskType): ChangeBuilder {
  if (kind === "category") return b.put("categories", record as Category);
  if (kind === "tag") return b.put("tags", record as Tag);
  return b.put("taskTypes", record as TaskType);
}

/** Finds a label (undefined when it's gone). */
function find(ctx: Ctx, kind: LabelKind, id: ID) {
  return labelsOf(ctx.snap, kind).find((x) => x.id === id);
}


export const renameLabel: Command<{ kind: LabelKind; id: ID; name: string }> = (ctx, { kind, id, name }) => {
  const label = find(ctx, kind, id);
  if (!label) return fail(`That ${WORD[kind]} no longer exists.`);
  // Checked against the others only, so changing just the capitals ("school" → "School") is allowed.
  const problem = checkName(name, labelsOf(ctx.snap, kind).filter((x) => x.id !== id), WORD[kind]);
  if (problem) return fail(problem, { name: problem });

  return done(putLabel(new ChangeBuilder(), kind, { ...touch(label, ctx), name: name.trim() }));
};

export const recolorCategory: Command<{ id: ID; color: CategoryColor }> = (ctx, { id, color }) => {
  const c = ctx.snap.categories.find((x) => x.id === id);
  if (!c) return fail("That category no longer exists.");
  if (!CATEGORY_COLORS.includes(color)) return fail("Choose one of the palette colours.");
  return done(new ChangeBuilder().put("categories", { ...touch(c, ctx), color }));
};

export const setLabelNotes: Command<{ kind: LabelKind; id: ID; notes: string }> = (ctx, { kind, id, notes }) => {
  const label = find(ctx, kind, id);
  if (!label) return fail(`That ${WORD[kind]} no longer exists.`);
  return done(putLabel(new ChangeBuilder(), kind, { ...touch(label, ctx), notes: notes.trim() || undefined }));
};

/**
 * Saves a new order for categories or tags: `ids` is the full list, top first. Task types have no order (they are
 * listed A–Z). Only records whose position changed are saved.
 */

export const reorderLabels: Command<{ kind: "category" | "tag"; ids: ID[] }> = (ctx, { kind, ids }) => {
  const list = kind === "category" ? ctx.snap.categories : ctx.snap.tags;
  if (ids.length !== list.length || !list.every((x) => ids.includes(x.id))) return fail("The list changed while you were sorting it. Try again.");
  const b = new ChangeBuilder();
  ids.forEach((id, i) => {
    const x = list.find((y) => y.id === id)!;
    if (x.order !== i + 1) putLabel(b, kind, { ...touch(x, ctx), order: i + 1 });
  });
  return done(b);
};

/** Moves everything from one label to another, then deletes the first. Its notes are added to the target's. */
export const mergeLabels: Command<{ kind: LabelKind; fromId: ID; intoId: ID }> = (ctx, { kind, fromId, intoId }) => {
  const from = find(ctx, kind, fromId);
  const into = find(ctx, kind, intoId);
  if (!from || !into) return fail(`That ${WORD[kind]} no longer exists.`);
  if (fromId === intoId) return fail(`Choose a different ${WORD[kind]} to merge into.`);
  const b = new ChangeBuilder();
  swapLabel(ctx, b, kind, fromId, intoId);
  if (from.notes) putLabel(b, kind, { ...touch(into, ctx), notes: [into.notes, from.notes].filter(Boolean).join("\n\n") });
  b.del(TABLE[kind], fromId);
  return done(b);
};

/** Deletes a label and takes it off everything that used it. Nothing else about those records changes. */
export const deleteLabel: Command<{ kind: LabelKind; id: ID }> = (ctx, { kind, id }) => {
  if (!find(ctx, kind, id)) return fail(`That ${WORD[kind]} no longer exists.`);
  const b = new ChangeBuilder();
  swapLabel(ctx, b, kind, id, null);
  b.del(TABLE[kind], id);
  return done(b);
};

/** Puts back a label deleted a moment ago while nothing used it (the Undo in the notice). */

export const restoreLabel: Command<{ kind: LabelKind; record: Category | Tag | TaskType }> = (ctx, { kind, record }) => {
  if (idTaken(ctx.snap, record.id)) return fail("It's already back.");
  const problem = checkName(record.name, labelsOf(ctx.snap, kind), WORD[kind]);
  if (problem) return fail(problem);
  return done(putLabel(new ChangeBuilder(), kind, record));
};
