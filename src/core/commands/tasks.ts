import { isDateKey } from "../../lib/dates";
import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, todayOf, touch, type Command } from "../command";
import { nextSeq, sessionsOf } from "../derive";
import { MIN_SESSION_MINUTES } from "../limits";
import type { DateKey, ID, Session, Task } from "../model";
import { DEFAULT_TIMER, type Snapshot } from "../snapshot";
import { minutesSoFar } from "../timer";
import { setWorked } from "../worked";

/** Limits live here, not in the database, so they can change later. Tags have no limit; a task has at most one type. */
export const LIMITS = { categories: 2, estimateMinutes: 100 * 60, sessionMinutes: 24 * 60 } as const;

export interface TaskInput {
  title: string;
  dueDate: DateKey;
  dueTime?: string;
  estimateMinutes: number;
  preferredSessionMinutes?: number;
  categoryIds: string[];
  tagIds: string[];
  typeId?: ID;
  parentId?: ID;
  projectId?: ID;
  notes?: string;
}

const isWhole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

/** The category and tag checks every form shares: field name -> message. */
export function labelErrors(i: { categoryIds: ID[]; tagIds: ID[] }, snap: Snapshot): Record<string, string> {
  const e: Record<string, string> = {};
  if (i.categoryIds.length > LIMITS.categories) e.categoryIds = `Choose at most ${LIMITS.categories} categories.`;
  else if (i.categoryIds.some((id) => !snap.categories.some((c) => c.id === id))) e.categoryIds = "One of these categories no longer exists.";
  if (i.tagIds.some((id) => !snap.tags.some((t) => t.id === id))) e.tagIds = "One of these tags no longer exists.";
  return e;
}

/** Field name -> message. An empty object means the input is valid. */
export function validateTask(i: TaskInput, snap: Snapshot): Record<string, string> {
  const e: Record<string, string> = {};
  if (!i.title.trim()) e.title = "Enter a title.";
  if (!isDateKey(i.dueDate)) e.dueDate = "Choose a due date.";
  if (i.dueTime !== undefined && i.dueTime !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.dueTime)) e.dueTime = "Enter a time like 17:30, or leave it empty.";
  if (!isWhole(i.estimateMinutes, MIN_SESSION_MINUTES, LIMITS.estimateMinutes)) e.estimateMinutes = `Enter whole minutes, ${MIN_SESSION_MINUTES} or more.`;
  if (i.preferredSessionMinutes !== undefined && !isWhole(i.preferredSessionMinutes, MIN_SESSION_MINUTES, LIMITS.sessionMinutes)) e.preferredSessionMinutes = `Enter whole minutes, ${MIN_SESSION_MINUTES} or more, or leave it empty.`;
  Object.assign(e, labelErrors(i, snap));
  if (i.typeId && !snap.taskTypes.some((t) => t.id === i.typeId)) e.typeId = "That task type no longer exists.";
  if (i.parentId) {
    const parent = snap.tasks.find((t) => t.id === i.parentId);
    if (!parent || parent.closed) e.parentId = "That parent task is no longer open.";
    else if (parent.parentId) e.parentId = "A subtask can't have its own subtasks.";
  }
  if (i.projectId && !snap.projects.some((p) => p.id === i.projectId && p.status !== "archived")) e.projectId = "That project is no longer available.";
  return e;
}

/**
 * An estimate cut into session lengths: 180 min at 45 => 45, 45, 45, 45. The last one takes any remainder, and a
 * remainder shorter than the session minimum joins the one before it (100 at 45 => 45, 55, not 45, 45, 10).
 */
export function splitEstimate(estimate: number, preferred?: number): number[] {
  const size = preferred && preferred > 0 ? Math.min(preferred, estimate) : estimate;
  const count = Math.ceil(estimate / size);
  const parts = Array.from({ length: count }, (_, i) => (i === count - 1 ? estimate - size * i : size));
  if (parts.length > 1 && parts[parts.length - 1] < MIN_SESSION_MINUTES) parts[parts.length - 2] += parts.pop()!;
  return parts;
}

/** Creates a task and its waiting sessions. Scheduling them is a separate step. */
export const createTask: Command<TaskInput> = (ctx, i) => {
  const fields = validateTask(i, ctx.snap);
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const b = new ChangeBuilder();
  const task: Task = {
    id: ctx.newId(),
    ...stamp(ctx),
    title: i.title.trim(),
    notes: i.notes?.trim() || undefined,
    dueDate: i.dueDate,
    dueTime: i.dueTime || undefined,
    preferredSessionMinutes: i.preferredSessionMinutes,
    categoryIds: [...new Set(i.categoryIds)],
    tagIds: [...new Set(i.tagIds)],
    typeId: i.typeId || undefined,
    parentId: i.parentId || undefined,
    projectId: i.projectId || undefined,
  };
  b.put("tasks", task);
  splitEstimate(i.estimateMinutes, i.preferredSessionMinutes).forEach((minutes, n) =>
    b.put("sessions", { id: ctx.newId(), ...stamp(ctx), ownerType: "task", ownerId: task.id, seq: n + 1, plannedMinutes: minutes, defaultMinutes: minutes, workedMinutes: 0 }),
  );
  return done(b);
};

/** What the Edit form can change. Sessions, estimate and parent are managed elsewhere. */
export interface TaskEdit {
  taskId: ID;
  title: string;
  dueDate: DateKey;
  dueTime?: string;
  typeId?: ID;
  categoryIds: string[];
  tagIds: string[];
}
const EDITABLE = ["title", "dueDate", "dueTime", "typeId", "categoryIds", "tagIds"] as const;

/** Changes a task's name, due date and time, type, categories and tags, with the same checks as creating one. */
export const updateTask: Command<TaskEdit> = (ctx, { taskId, ...i }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task) return fail("That task no longer exists.");
  const all = validateTask({ ...i, estimateMinutes: MIN_SESSION_MINUTES }, ctx.snap);
  const fields = Object.fromEntries(Object.entries(all).filter(([k]) => (EDITABLE as readonly string[]).includes(k)));
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  return done(new ChangeBuilder().put("tasks", {
    ...touch(task, ctx),
    title: i.title.trim(),
    dueDate: i.dueDate,
    dueTime: i.dueTime || undefined,
    typeId: i.typeId || undefined,
    categoryIds: [...new Set(i.categoryIds)],
    tagIds: [...new Set(i.tagIds)],
  }));
};

/** Adds one more waiting session to an open task. The task's estimate grows with it (estimates are sums). */
export const addTaskSession: Command<{ taskId: ID; minutes: number }> = (ctx, { taskId, minutes }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task || task.closed) return fail("That task is no longer open.");
  const msg = `Enter whole minutes from ${MIN_SESSION_MINUTES} to ${LIMITS.sessionMinutes}.`;
  if (!isWhole(minutes, MIN_SESSION_MINUTES, LIMITS.sessionMinutes)) return fail(msg, { minutes: msg });
  const session: Session = { id: ctx.newId(), ...stamp(ctx), ownerType: "task", ownerId: taskId, seq: nextSeq(taskId, ctx.snap.sessions), plannedMinutes: minutes, defaultMinutes: minutes, workedMinutes: 0 };
  return done(new ChangeBuilder().put("sessions", session));
};

/**
 * Completes a task. Its open sessions are closed with it: sessions never worked on are dropped (they vanish from
 * plans and totals), partly worked ones keep their real minutes, including a clock that is still running. Their
 * timebox slots are freed, and if the timer was on one of them it is cleared. Reopening the task (below) brings
 * those sessions back.
 */
export const completeTask: Command<{ taskId: ID }> = (ctx, { taskId }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task) return fail("That task no longer exists.");
  if (task.closed) return fail("That task is already closed.");
  const at = ctx.now.toISOString();
  const day = todayOf(ctx);
  const b = new ChangeBuilder().put("tasks", { ...touch(task, ctx), closed: { at, day, kind: "completed" } });
  const open = sessionsOf(taskId, ctx.snap.sessions).filter((s) => !s.closed);
  const openIds = new Set(open.map((s) => s.id));
  for (const s of open) {
    const minutes = minutesSoFar(ctx.snap, s, ctx.now);
    b.put("sessions", { ...touch(setWorked(ctx.snap, s, minutes, ctx.now), ctx), closed: { at, day, minutes, by: "task" } });
  }
  for (const slot of ctx.snap.slots) if (openIds.has(slot.sessionId)) b.del("slots", slot.id);
  if (ctx.snap.timer.sessionId && openIds.has(ctx.snap.timer.sessionId)) b.put("meta", { ...DEFAULT_TIMER });
  return done(b);
};

/**
 * Undo for completing (or cancelling) a task. Sessions closed together with it are reopened as they were,
 * minus their freed slots: they come back as waiting, or started if they had worked time.
 */
export const reopenTask: Command<{ taskId: ID }> = (ctx, { taskId }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task) return fail("That task no longer exists.");
  if (!task.closed) return fail("That task is already open.");
  const b = new ChangeBuilder().put("tasks", { ...touch(task, ctx), closed: undefined });
  for (const s of sessionsOf(taskId, ctx.snap.sessions)) {
    if (s.closed?.by === "task" && s.closed.at === task.closed.at) b.put("sessions", { ...touch(s, ctx), closed: undefined });
  }
  return done(b);
};
