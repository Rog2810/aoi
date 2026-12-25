import { isDateKey } from "../../lib/dates";
import { ChangeBuilder } from "../changeset";
import { linkOf } from "../classWork";
import { done, fail, stamp, todayOf, touch, type Command, type Ctx, type Result } from "../command";
import { estimateMinutes, nextSeq, sessionsFor, sessionsOf } from "../derive";
import { replan, splitEstimate } from "../estimate";
import { MIN_SESSION_MINUTES } from "../limits";
import type { DateKey, ID, Session, Slot, Task } from "../model";
import { DEFAULT_TIMER, type Snapshot } from "../snapshot";
import { minutesSoFar } from "../timer";
import { setWorked } from "../worked";
import { linkErrors, saveLink, type ClassLink } from "./classes";
import { placementProblem } from "./schedule";

/** Limits live here, not in the database, so they can change later. Tags have no limit; a task has at most one type. */
export const LIMITS = { categories: 2, estimateMinutes: 100 * 60, sessionMinutes: 24 * 60, sessionsAtOnce: 50 } as const;

export interface TaskInput {
  title: string;
  startDate?: DateKey;
  dueDate: DateKey;
  dueTime?: string;
  estimateMinutes: number;
  preferredSessionMinutes?: number;
  categoryIds: string[];
  tagIds: string[];
  typeId?: ID;
  parentId?: ID;
  projectId?: ID;
  /** Its class, and what its time counts for. */
  link?: ClassLink;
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

/**
 * Field name -> message. An empty object means the input is valid. When editing, pass the task as it is now: a parent
 * or project it already has stays allowed after that one was closed or archived, and so does its class.
 */
export function validateTask(i: TaskInput, snap: Snapshot, existing?: Task): Record<string, string> {
  const e: Record<string, string> = {};
  if (!i.title.trim()) e.title = "Enter a title.";
  if (!isDateKey(i.dueDate)) e.dueDate = "Choose a due date.";
  if (i.startDate && !isDateKey(i.startDate)) e.startDate = "Choose a real date, or clear it.";
  else if (i.startDate && !e.dueDate && i.startDate > i.dueDate) e.startDate = "Can't be after the due date.";
  if (i.dueTime !== undefined && i.dueTime !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.dueTime)) e.dueTime = "Enter a time like 17:30, or leave it empty.";
  if (!isWhole(i.estimateMinutes, MIN_SESSION_MINUTES, LIMITS.estimateMinutes)) e.estimateMinutes = `Enter whole minutes, ${MIN_SESSION_MINUTES} or more.`;
  if (i.preferredSessionMinutes !== undefined && !isWhole(i.preferredSessionMinutes, MIN_SESSION_MINUTES, LIMITS.sessionMinutes)) e.preferredSessionMinutes = `Enter whole minutes, ${MIN_SESSION_MINUTES} or more, or leave it empty.`;
  Object.assign(e, labelErrors(i, snap));
  if (i.typeId && !snap.taskTypes.some((t) => t.id === i.typeId)) e.typeId = "That task type no longer exists.";
  if (i.parentId && i.parentId !== existing?.parentId) {
    const parent = snap.tasks.find((t) => t.id === i.parentId);
    if (!parent || parent.closed) e.parentId = "That parent task is no longer open.";
    else if (parent.id === existing?.id) e.parentId = "A task can't be its own subtask.";
    else if (parent.parentId) e.parentId = "A subtask can't have its own subtasks.";
    else if (existing && snap.tasks.some((t) => t.parentId === existing.id)) e.parentId = "A task with subtasks can't be a subtask itself.";
  }
  if (i.projectId && i.projectId !== existing?.projectId && !snap.projects.some((p) => p.id === i.projectId && p.status !== "archived")) e.projectId = "That project is no longer available.";
  const sameLink = existing && !i.link?.newIn && i.link?.classId === existing.classId && i.link?.assignmentId === existing.assignmentId;
  if (i.link && !sameLink) Object.assign(e, linkErrors(i.link, i.title, snap));
  return e;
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
    startDate: i.startDate || undefined,
    dueDate: i.dueDate,
    dueTime: i.dueTime || undefined,
    preferredSessionMinutes: i.preferredSessionMinutes,
    categoryIds: [...new Set(i.categoryIds)],
    tagIds: [...new Set(i.tagIds)],
    typeId: i.typeId || undefined,
    parentId: i.parentId || undefined,
    projectId: i.projectId || undefined,
    ...(i.link && saveLink(ctx, b, i.link, i)),
  };
  b.put("tasks", task);
  splitEstimate(i.estimateMinutes, i.preferredSessionMinutes).forEach((minutes, n) =>
    b.put("sessions", { id: ctx.newId(), ...stamp(ctx), ownerType: "task", ownerId: task.id, seq: n + 1, plannedMinutes: minutes, defaultMinutes: minutes, workedMinutes: 0 }),
  );
  return done(b);
};

/**
 * What the Edit form can change. Every field is saved as given, so an optional one left out is cleared, except `link`:
 * left out, the task keeps its class and what it counts for (its grades depend on them).
 */
export interface TaskEdit extends Omit<TaskInput, "estimateMinutes"> {
  taskId: ID;
  /** Left out: the sessions stay as they are. On a closed task they always do. */
  estimateMinutes?: number;
}

/**
 * Changes a task, with the same checks as creating one. A new estimate or session length changes the sessions that
 * are still waiting (see replan); finished, started and scheduled ones are left alone.
 */
export const updateTask: Command<TaskEdit> = (ctx, { taskId, estimateMinutes: estimate, ...i }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task) return fail("That task no longer exists.");
  const newEstimate = estimate !== undefined && !task.closed && estimate !== estimateMinutes(sessionsFor(ctx.snap, taskId));
  const newLength = estimate !== undefined && !task.closed && i.preferredSessionMinutes !== task.preferredSessionMinutes;
  const fields = validateTask({ ...i, estimateMinutes: newEstimate ? estimate : MIN_SESSION_MINUTES }, ctx.snap, task);
  const plan = (newEstimate || newLength) && !fields.estimateMinutes && !fields.preferredSessionMinutes ? replan(ctx.snap, task, estimate!, i.preferredSessionMinutes) : null;
  if (plan && !plan.ok) fields.estimateMinutes = plan.error;
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);

  const b = new ChangeBuilder();
  b.put("tasks", {
    ...touch(task, ctx),
    title: i.title.trim(),
    notes: i.notes?.trim() || undefined,
    startDate: i.startDate || undefined,
    dueDate: i.dueDate,
    dueTime: i.dueTime || undefined,
    preferredSessionMinutes: i.preferredSessionMinutes,
    categoryIds: [...new Set(i.categoryIds)],
    tagIds: [...new Set(i.tagIds)],
    typeId: i.typeId || undefined,
    parentId: i.parentId || undefined,
    projectId: i.projectId || undefined,
    ...(i.link && saveLink(ctx, b, i.link, i)),
  });
  if (plan?.ok) {
    plan.waiting.forEach((s, n) => {
      const minutes = plan.lengths[n];
      if (minutes === undefined) b.del("sessions", s.id);
      else if (minutes !== s.plannedMinutes) b.put("sessions", { ...touch(s, ctx), plannedMinutes: minutes, defaultMinutes: minutes });
    });
    addWaiting(ctx, b, taskId, plan.lengths.slice(plan.waiting.length));
  }
  return done(b);
};

/** New waiting sessions for a task, after the ones it has. */
function addWaiting(ctx: Ctx, b: ChangeBuilder, taskId: ID, lengths: number[]) {
  const first = nextSeq(taskId, ctx.snap.sessions);
  lengths.forEach((minutes, n) =>
    b.put("sessions", { id: ctx.newId(), ...stamp(ctx), ownerType: "task", ownerId: taskId, seq: first + n, plannedMinutes: minutes, defaultMinutes: minutes, workedMinutes: 0 }),
  );
}

/** Adds waiting sessions of the same length to an open task. The task's estimate grows with them. */
export const addTaskSessions: Command<{ taskId: ID; minutes: number; count?: number }> = (ctx, { taskId, minutes, count = 1 }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task || task.closed) return fail("That task is no longer open.");
  const fields: Record<string, string> = {};
  if (!isWhole(minutes, MIN_SESSION_MINUTES, LIMITS.sessionMinutes)) fields.minutes = `Enter whole minutes from ${MIN_SESSION_MINUTES} to ${LIMITS.sessionMinutes}.`;
  if (!isWhole(count, 1, LIMITS.sessionsAtOnce)) fields.count = `Add between 1 and ${LIMITS.sessionsAtOnce} sessions at a time.`;
  if (Object.keys(fields).length) return fail(Object.values(fields)[0], fields);
  const b = new ChangeBuilder();
  addWaiting(ctx, b, taskId, Array.from({ length: count }, () => minutes));
  return done(b);
};

/**
 * Deletes a session for good, with any time worked on it, and frees its place on the timebox. If it's on the timer,
 * the timer is cleared.
 */
export const deleteSession: Command<{ sessionId: ID }> = (ctx, { sessionId }) => {
  if (!ctx.snap.sessions.some((s) => s.id === sessionId)) return fail("That session no longer exists.");
  const b = new ChangeBuilder();
  dropSessions(ctx, b, [sessionId]);
  return done(b);
};

/** Undo for deleteSession. It gets its place on the timebox back unless something else is there by now. */
export const restoreSession: Command<{ session: Session; slot?: Slot }> = (ctx, { session, slot }) => {
  if (ctx.snap.sessions.some((s) => s.id === session.id)) return fail("That session is already back.");
  if (!ctx.snap.tasks.some((t) => t.id === session.ownerId && !t.closed)) return fail("Its task is no longer open.");
  const b = new ChangeBuilder().put("sessions", session);
  if (slot && !placementProblem(ctx, slot, { allowPast: true })) b.put("slots", slot);
  return done(b);
};

/** Removes sessions with their timebox slots, and clears the timer if it's on one of them. */
function dropSessions(ctx: Ctx, b: ChangeBuilder, sessionIds: ID[]) {
  const gone = new Set(sessionIds);
  for (const id of gone) b.del("sessions", id);
  for (const slot of ctx.snap.slots) if (gone.has(slot.sessionId)) b.del("slots", slot.id);
  if (ctx.snap.timer.sessionId && gone.has(ctx.snap.timer.sessionId)) b.put("meta", { ...DEFAULT_TIMER });
}

/** The open subtasks of a task: completing or cancelling it can close them too. */
export const openSubtasks = (snap: Snapshot, taskId: ID): Task[] => snap.tasks.filter((t) => t.parentId === taskId && !t.closed);

interface CloseArgs { taskId: ID; withSubtasks?: boolean }

/**
 * Closes a task, and its open subtasks too if asked. Open sessions are closed with it: ones never worked on are
 * dropped (they vanish from plans and totals), partly worked ones keep their real minutes, including a clock that is
 * still running. Their timebox slots are freed, and if the timer was on one of them it is cleared. Reopening the task
 * (below) brings those sessions and subtasks back.
 */
function closeTask(ctx: Ctx, { taskId, withSubtasks }: CloseArgs, kind: "completed" | "cancelled"): Result {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task) return fail("That task no longer exists.");
  if (task.closed) return fail("That task is already closed.");
  const at = ctx.now.toISOString();
  const day = todayOf(ctx);
  const b = new ChangeBuilder();
  for (const t of [task, ...(withSubtasks ? openSubtasks(ctx.snap, taskId) : [])]) {
    b.put("tasks", { ...touch(t, ctx), closed: { at, day, kind } });
    const open = sessionsOf(t.id, ctx.snap.sessions).filter((s) => !s.closed);
    const openIds = new Set(open.map((s) => s.id));
    for (const s of open) {
      const minutes = minutesSoFar(ctx.snap, s, ctx.now);
      b.put("sessions", { ...touch(setWorked(ctx.snap, s, minutes, ctx.now), ctx), closed: { at, day, minutes, by: "task" } });
    }
    for (const slot of ctx.snap.slots) if (openIds.has(slot.sessionId)) b.del("slots", slot.id);
    if (ctx.snap.timer.sessionId && openIds.has(ctx.snap.timer.sessionId)) b.put("meta", { ...DEFAULT_TIMER });
  }
  return done(b);
}

/** The task is done. */
export const completeTask: Command<CloseArgs> = (ctx, args) => closeTask(ctx, args, "completed");

/** The task won't be done. Unlike deleting it, this keeps the time already worked on it. */
export const cancelTask: Command<CloseArgs> = (ctx, args) => closeTask(ctx, args, "cancelled");

/**
 * Undo for completing or cancelling a task. Subtasks closed in the same go are reopened with it. So are the sessions
 * closed with them, as they were but minus their freed slots: they come back as waiting, or started if they had
 * worked time.
 */
export const reopenTask: Command<{ taskId: ID }> = (ctx, { taskId }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task) return fail("That task no longer exists.");
  if (!task.closed) return fail("That task is already open.");
  const { at } = task.closed;
  const b = new ChangeBuilder();
  for (const t of [task, ...ctx.snap.tasks.filter((x) => x.parentId === taskId && x.closed?.at === at)]) {
    b.put("tasks", { ...touch(t, ctx), closed: undefined });
    for (const s of sessionsOf(t.id, ctx.snap.sessions)) {
      if (s.closed?.by === "task" && s.closed.at === at) b.put("sessions", { ...touch(s, ctx), closed: undefined });
    }
  }
  return done(b);
};

/**
 * Deletes a task for good, with its sessions, the time worked on them and its missed-session records. Its subtasks go
 * too with `withSubtasks`; otherwise they stay, as tasks of their own. Ones that followed its class keep that class.
 */
export const deleteTask: Command<{ taskId: ID; withSubtasks?: boolean }> = (ctx, { taskId, withSubtasks }) => {
  const task = ctx.snap.tasks.find((t) => t.id === taskId);
  if (!task) return fail("That task no longer exists.");
  const b = new ChangeBuilder();
  const subtasks = ctx.snap.tasks.filter((t) => t.parentId === taskId);
  const gone = new Set([taskId, ...(withSubtasks ? subtasks.map((t) => t.id) : [])]);
  for (const id of gone) b.del("tasks", id);
  for (const t of subtasks) if (!gone.has(t.id)) b.put("tasks", { ...touch(t, ctx), parentId: undefined, ...linkOf(t, task) });
  dropSessions(ctx, b, ctx.snap.sessions.filter((s) => gone.has(s.ownerId)).map((s) => s.id));
  for (const m of ctx.snap.missed) if (gone.has(m.ownerId)) b.del("missed", m.id);
  return done(b);
};
