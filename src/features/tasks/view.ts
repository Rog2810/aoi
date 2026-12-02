/** What the Tasks page shows, worked out from the snapshot. Pure functions, so they are easy to test. */
import { displayNumbers, isDropped, sessionState, sessionsOf, slotsBySession, taskState, type SessionState } from "@/core/derive";
import type { DateKey, ID, Session, Slot, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { duration, hm, shortDate, slotText } from "@/ui/format";

/** Due date, then due time (no time = end of day), then title. */
export const byDue = (a: Task, b: Task): number =>
  a.dueDate.localeCompare(b.dueDate) || (a.dueTime ?? "24:00").localeCompare(b.dueTime ?? "24:00") || a.title.localeCompare(b.title);

export interface Board {
  notStarted: Task[];
  inProgress: Task[];
  /** Completed on the user's current day, in the order they were completed. */
  completedToday: Task[];
}

export function taskBoard(snap: Snapshot, today: DateKey): Board {
  const board: Board = { notStarted: [], inProgress: [], completedToday: [] };
  for (const t of snap.tasks) {
    const state = taskState(t, sessionsOf(t.id, snap.sessions));
    if (state === "not-started") board.notStarted.push(t);
    else if (state === "in-progress") board.inProgress.push(t);
    else if (state === "completed" && t.closed?.day === today) board.completedToday.push(t);
  }
  board.notStarted.sort(byDue);
  board.inProgress.sort(byDue);
  board.completedToday.sort((a, b) => (a.closed?.at ?? "").localeCompare(b.closed?.at ?? ""));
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
  const slots = slotsBySession(snap.slots);
  const own = sessionsOf(taskId, snap.sessions).filter((s) => !isDropped(s));
  const numbers = displayNumbers(snap.sessions, slots);
  return own
    .map((s) => {
      const state = sessionState(s, slots.get(s.id), snap.timer, today);
      return { id: s.id, number: numbers.get(s.id) ?? s.seq, state, when: sessionWhen(s, slots.get(s.id), state, today) };
    })
    .sort((a, b) => a.number - b.number);
}
