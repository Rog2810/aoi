/** What the Tasks page shows, worked out from the snapshot. Pure functions, so they are easy to test. */
import { isDropped, lookups, sessionsFor, sessionState, taskState, type SessionState } from "@/core/derive";
import type { DateKey, ID, Session, Slot, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { duration, hm, shortDate, slotText } from "@/ui/format";

/** Due date, then due time (no time = end of day), then title. */
export const byDue = (a: Task, b: Task): number =>
  a.dueDate.localeCompare(b.dueDate) || (a.dueTime ?? "24:00").localeCompare(b.dueTime ?? "24:00") || a.title.localeCompare(b.title);

/** "Starts Jan 5" for an open task whose start date is still to come, otherwise null. */
export const startsText = (t: Task, today: DateKey): string | null => (!t.closed && t.startDate && t.startDate > today ? `Starts ${shortDate(t.startDate)}` : null);

export interface Board {
  notStarted: Task[];
  inProgress: Task[];
  /** Completed or cancelled on the user's current day, in that order of time. */
  closedToday: Task[];
}

export function taskBoard(snap: Snapshot, today: DateKey): Board {
  const board: Board = { notStarted: [], inProgress: [], closedToday: [] };
  for (const t of snap.tasks) {
    const state = taskState(t, sessionsFor(snap, t.id));
    if (state === "not-started") board.notStarted.push(t);
    else if (state === "in-progress") board.inProgress.push(t);
    else if (t.closed?.day === today) board.closedToday.push(t);
  }
  board.notStarted.sort(byDue);
  board.inProgress.sort(byDue);
  board.closedToday.sort((a, b) => (a.closed?.at ?? "").localeCompare(b.closed?.at ?? ""));
  return board;
}

/** Sessions done out of sessions planned, leaving out ones dropped when the task was completed. */
export function sessionCount(own: Session[]): { done: number; total: number } {
  const kept = own.filter((s) => !isDropped(s));
  return { done: kept.filter((s) => s.closed).length, total: kept.length };
}

/** The line under a session in the detail panel. */
export function sessionWhen(s: Session, slot: Slot | undefined, state: SessionState, today: DateKey): string {
  if (s.closed) {
    const at = new Date(s.closed.at);
    return `${shortDate(s.closed.day)} ${hm(at.getHours() * 60 + at.getMinutes())} · ${duration(s.closed.minutes)} worked`;
  }
  const where = slot ? slotText(slot.date, slot.startMinute, slot.endMinute, today) : "Not scheduled";
  if (state === "started") return `${where} · ${s.workedMinutes} of ${s.plannedMinutes} min`;
  if (state === "missed") return `Missed · ${where}`;
  return `${where} · ${duration(s.plannedMinutes)}`;
}

export interface SessionItem { id: ID; number: number; state: SessionState; when: string }

/** A task's sessions for the detail panel, in display-number order. Dropped sessions are left out. */
export function sessionItems(snap: Snapshot, taskId: ID, today: DateKey): SessionItem[] {
  const { slots, numbers } = lookups(snap);
  return sessionsFor(snap, taskId)
    .filter((s) => !isDropped(s))
    .map((s) => {
      const state = sessionState(s, slots.get(s.id), snap.timer, today);
      return { id: s.id, number: numbers.get(s.id) ?? s.seq, state, when: sessionWhen(s, slots.get(s.id), state, today) };
    })
    .sort((a, b) => a.number - b.number);
}

/** Session lengths in words, equal ones in a row counted together: "3 × 45 min, 20 min". */
export function lengthsText(lengths: number[]): string {
  const runs: { minutes: number; n: number }[] = [];
  for (const minutes of lengths) {
    const last = runs[runs.length - 1];
    if (last?.minutes === minutes) last.n++;
    else runs.push({ minutes, n: 1 });
  }
  return runs.map((r) => (r.n > 1 ? `${r.n} × ${duration(r.minutes)}` : duration(r.minutes))).join(", ");
}

/* ---------------------------------------------------------------- choices in the New and Edit forms */

interface Choice { value: ID; label: string; hint?: string }
const NONE: Choice = { value: "", label: "None" };

/**
 * Tasks that can be a parent: open and not a subtask. When editing, the task itself is left out, and the parent it
 * has now stays in even if that one is closed. Every one shows its due date; tasks that share a title also carry it
 * in their name, so the choice is never ambiguous.
 */
export function parentChoices(snap: Snapshot, task?: Task): Choice[] {
  const list = snap.tasks
    .filter((t) => t.id !== task?.id && ((!t.parentId && !t.closed) || t.id === task?.parentId))
    .sort((a, b) => a.title.localeCompare(b.title) || a.dueDate.localeCompare(b.dueDate));
  return [NONE, ...list.map((t) => {
    const twin = list.some((o) => o.id !== t.id && o.title.toLowerCase() === t.title.toLowerCase());
    return { value: t.id, label: twin ? `${t.title} (due ${shortDate(t.dueDate)})` : t.title, hint: `Due ${shortDate(t.dueDate)}` };
  })];
}

/** Projects a task can belong to: not archived, except the one it is in now. Only "None" when there are none. */
export const projectChoices = (snap: Snapshot, task?: Task): Choice[] => [
  NONE,
  ...snap.projects.filter((p) => p.status !== "archived" || p.id === task?.projectId).map((p) => ({ value: p.id, label: p.title })),
];
