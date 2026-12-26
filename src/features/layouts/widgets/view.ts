/** What the widgets made for the Layouts page show, worked out from the snapshot. Pure functions, so they are easy to test. */
import { weekStartOf } from "@/core/day";
import { dayWindow } from "@/core/commands/schedule";
import { sessionsFor } from "@/core/derive";
import type { DateKey, ID, Session, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { minutesWorked, sessionsFinished, workByDay } from "@/core/worked";
import { categoryTimes, type CategoryTime } from "@/features/report/view";
import { byDue } from "@/features/tasks/view";
import { eventsInDay, ownerOf, projectCards, sessionsInDay, waitingGroups, type Dragged, type Owner, type ProjectCard, type SessionBlock } from "@/features/timebox/view";
import { addDays } from "@/lib/dates";
import { categoryColor } from "@/ui/categories";

/* ---------------------------------------------------------------- to schedule */

export interface ToSchedule { task: Task; color: string; sessions: number; minutes: number; /** Its first waiting session, which its button schedules. */ next: { what: Exclude<Dragged, { kind: "resize" }>; title: string } }

/** Open tasks with sessions that have no time yet, soonest due first (the Timebox's Unscheduled list, one row a task). */
export const toSchedule = (snap: Snapshot, today: DateKey): ToSchedule[] =>
  waitingGroups(snap, today).map(({ task, owner, rows }) => ({
    task, color: owner.color, sessions: rows.length, minutes: rows.reduce((n, r) => n + r.minutes, 0),
    next: { what: { kind: "session", sessionId: rows[0].sessionId, minutes: rows[0].minutes, worked: 0 }, title: `${task.title}, session ${rows[0].number}` },
  }));

/* ---------------------------------------------------------------- week ahead */

export const DAYS_AHEAD = 7;
export interface DayAhead { date: DateKey; sessions: number; events: number; /** Open tasks due that day. */ due: { task: Task; color: string }[] }

/** Minutes of planned sessions and of events on each of the next seven days, and what is due. Today counts only what isn't over yet. */
export function weekAhead(snap: Snapshot, today: DateKey, nowMin: number): DayAhead[] {
  const win = dayWindow(snap.settings.dayEndMinute);
  const sum = (blocks: { start: number; end: number }[], date: DateKey) =>
    blocks.filter((b) => date !== today || b.end > nowMin).reduce((n, b) => n + Math.min(b.end, win.to) - Math.max(b.start, win.from), 0);
  return Array.from({ length: DAYS_AHEAD }, (_, i) => {
    const date = addDays(today, i);
    return {
      date,
      sessions: sum(sessionsInDay(snap, date, today).filter((b) => b.state !== "done" && b.state !== "dropped"), date),
      events: sum(eventsInDay(snap, date), date),
      due: snap.tasks.filter((t) => !t.closed && t.dueDate === date).sort(byDue).map((task) => ({ task, color: categoryColor(task.categoryIds, snap.categories) })),
    };
  });
}

/* ---------------------------------------------------------------- projects */

export interface ProjectRow extends ProjectCard { /** Its next planned session, if any. */ planned: { date: DateKey; start: number } | null }

/** Active projects with this week's time, and when each is planned next. */
export const projectRows = (snap: Snapshot, today: DateKey, nowMin: number): ProjectRow[] =>
  projectCards(snap, today).map((card) => {
    const open = new Set(sessionsFor(snap, card.project.id).filter((s) => !s.closed).map((s) => s.id));
    const next = snap.slots
      .filter((x) => open.has(x.sessionId) && (x.date > today || (x.date === today && x.endMinute > nowMin)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)[0];
    return { ...card, planned: next ? { date: next.date, start: next.startMinute } : null };
  });

/* ---------------------------------------------------------------- done today */

export interface WorkedRow { owner: Owner; task?: Task; minutes: number; /** Sessions worked on today. */ sessions: number; /** A task's sessions still open. */ left: number }
export interface DoneToday {
  minutes: number;
  completed: WorkedRow[];
  /** Worked on today without being completed today, the most time first. */
  worked: WorkedRow[];
  /** Today's sessions whose time went by without being started. */
  missed: SessionBlock[];
  /** Sessions finished today, and those plus the ones today still has planned. */
  finished: number;
  planned: number;
}

export function doneToday(snap: Snapshot, today: DateKey, nowMin: number): DoneToday {
  const minutesOn = (s: Session) => workByDay(s, snap.settings.dayEndMinute)[today] ?? 0;
  const rows = new Map<ID, WorkedRow>();
  const rowFor = (id: ID, owner: () => Owner, task: Task | undefined) => {
    let row = rows.get(id);
    if (!row) rows.set(id, (row = { owner: owner(), task, minutes: 0, sessions: 0, left: task && !task.closed ? sessionsFor(snap, id).filter((s) => !s.closed).length : 0 }));
    return row;
  };
  const tasks = new Map(snap.tasks.map((t) => [t.id, t]));
  const isCompleted = (t: Task | undefined) => t?.closed?.kind === "completed" && t.closed.day === today;
  for (const t of snap.tasks) {
    if (isCompleted(t)) rowFor(t.id, () => ({ id: t.id, type: "task", title: t.title, color: categoryColor(t.categoryIds, snap.categories) }), t);
  }
  for (const s of snap.sessions) {
    const minutes = minutesOn(s);
    if (minutes <= 0) continue;
    const row = rowFor(s.ownerId, () => ownerOf(snap, s), tasks.get(s.ownerId));
    row.minutes += minutes;
    row.sessions += 1;
  }
  const all = [...rows.values()];
  const open = sessionsInDay(snap, today, today).filter((b) => b.state !== "done" && b.state !== "dropped");
  const finished = sessionsFinished(snap, today, 1);
  return {
    minutes: minutesWorked(snap, today, 1),
    completed: all.filter((r) => isCompleted(r.task)).sort((a, b) => a.task!.closed!.at.localeCompare(b.task!.closed!.at)),
    worked: all.filter((r) => !isCompleted(r.task)).sort((a, b) => b.minutes - a.minutes || a.owner.title.localeCompare(b.owner.title)),
    missed: open.filter((b) => b.state === "scheduled" && b.end <= nowMin),
    finished,
    planned: finished + open.length,
  };
}

/* ---------------------------------------------------------------- time by category */

/** This week's time in each category that has any, the most first, and last week's total. */
export function categoryWeek(snap: Snapshot, today: DateKey): { times: CategoryTime[]; total: number; lastWeek: number } {
  const from = weekStartOf(today, snap.settings.weekStart);
  const sum = (times: CategoryTime[]) => times.reduce((n, t) => n + t.minutes, 0);
  const times = categoryTimes(snap, from).filter((t) => t.minutes > 0).sort((a, b) => b.minutes - a.minutes);
  return { times, total: sum(times), lastWeek: sum(categoryTimes(snap, addDays(from, -7))) };
}

/* ---------------------------------------------------------------- quick add */

/** Of the tasks just added (newest first), the ones nothing has happened to since, so that Undo loses nothing. */
export const canUndoAdd = (snap: Snapshot, ids: ID[]): Task[] =>
  ids.flatMap((id) => {
    const t = snap.tasks.find((x) => x.id === id);
    if (!t || t.closed || t.rev !== 1 || snap.tasks.some((x) => x.parentId === id)) return [];
    const placed = new Set(snap.slots.map((x) => x.sessionId));
    return sessionsFor(snap, id).some((s) => s.rev !== 1 || s.workedMinutes > 0 || s.closed || placed.has(s.id) || snap.timer.sessionId === s.id) ? [] : [t];
  });
