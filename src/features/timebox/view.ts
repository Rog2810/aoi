/** What the Timebox page shows, worked out from the snapshot. Pure functions, so they are easy to test. */
import { allEvents } from "@/core/classTimes";
import type { Ctx } from "@/core/command";
import { weekStartOf } from "@/core/day";
import { MIN_SESSION_MINUTES } from "@/core/limits";
import { DAY_MINUTES, dayWindow, freeMinutesFrom, MIN_PART_MINUTES, placementProblem, SNAP_MINUTES } from "@/core/commands/schedule";
import type { DraftPlan } from "@/core/commands/draft";
import { isDropped, lookups, sessionsFor, sessionState, type SessionState } from "@/core/derive";
import type { DateKey, ID, Project, Session, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { minutesWorkedOn } from "@/core/worked";
import { addDays } from "@/lib/dates";
import { occursOn } from "@/lib/events";
import { categoryColor } from "@/ui/categories";
import { dayName, daysLeft, hm, shortDate } from "@/ui/format";
import { byDue, startsText } from "@/features/tasks/view";

/** "23:30–00:30" for minutes of a day (which may run past midnight). */
export const range = (start: number, end: number) => `${hm(start)}–${hm(end)}`;

export interface Owner { id: ID; type: "task" | "project"; title: string; color: string }

export function ownerOf(snap: Snapshot, s: Session): Owner {
  const o: Task | Project | undefined = s.ownerType === "task" ? snap.tasks.find((t) => t.id === s.ownerId) : snap.projects.find((p) => p.id === s.ownerId);
  return { id: s.ownerId, type: s.ownerType, title: o?.title ?? "Removed item", color: categoryColor(o?.categoryIds ?? [], snap.categories) };
}

/* ---------------------------------------------------------------- the day column */

/** An event drawn on a day. `id` is unique per occurrence; `eventId` and `date` say which event and which of its days. */
export interface EventBlock { id: string; eventId: ID; date: DateKey; title: string; start: number; end: number; parallel: boolean }
export interface SessionBlock {
  sessionId: ID;
  owner: Owner;
  number: number;
  start: number;
  end: number;
  state: SessionState;
  planned: number;
  worked: number;
  /** Sits beside a parallel-work event instead of on top of it. */
  beside: boolean;
  /** Only sessions not yet started can be moved or resized. */
  movable: boolean;
}

/** Events in a user's day: those on its date, plus early-morning ones on the next date (shifted 24 h), within the window. */
export function eventsInDay(snap: Snapshot, day: DateKey): EventBlock[] {
  const win = dayWindow(snap.settings.dayEndMinute);
  const next = addDays(day, 1);
  const out: EventBlock[] = [];
  for (const e of allEvents(snap)) {
    const parallel = e.overlapPolicy !== "exclusive";
    if (occursOn(e, day)) out.push({ id: `${e.id}@${day}`, eventId: e.id, date: day, title: e.title, start: e.startMinute, end: e.endMinute, parallel });
    if (occursOn(e, next)) out.push({ id: `${e.id}@${next}`, eventId: e.id, date: next, title: e.title, start: e.startMinute + DAY_MINUTES, end: e.endMinute + DAY_MINUTES, parallel });
  }
  return out.filter((e) => e.end > win.from && e.start < win.to).sort((a, b) => a.start - b.start);
}

export function sessionsInDay(snap: Snapshot, day: DateKey, today: DateKey): SessionBlock[] {
  const { numbers } = lookups(snap);
  const parallel = eventsInDay(snap, day).filter((e) => e.parallel);
  return snap.slots
    .filter((sl) => sl.date === day)
    .flatMap((sl) => {
      const s = snap.sessions.find((x) => x.id === sl.sessionId);
      if (!s) return [];
      const state = sessionState(s, sl, snap.timer, today);
      return [{
        sessionId: s.id, owner: ownerOf(snap, s), number: numbers.get(s.id) ?? s.seq, start: sl.startMinute, end: sl.endMinute, state,
        planned: s.plannedMinutes, worked: s.workedMinutes,
        beside: parallel.some((e) => sl.startMinute < e.end && e.start < sl.endMinute),
        movable: state === "scheduled",
      }];
    })
    .sort((a, b) => a.start - b.start);
}

/** Where "now" is on a day's column, in that day's minutes, or null when that day isn't today. */
export function nowMinute(day: DateKey, today: DateKey, now: Date): number | null {
  if (day !== today) return null;
  const [y, m, d] = day.split("-").map(Number);
  return Math.round((now.getTime() - new Date(y, m - 1, d).getTime()) / 60000);
}

/** Planned minutes of open sessions, and free minutes left in the day (from now on today) not blocked by anything. */
export function daySummary(snap: Snapshot, day: DateKey, today: DateKey, now: Date) {
  const win = dayWindow(snap.settings.dayEndMinute);
  const sessions = sessionsInDay(snap, day, today);
  const open = sessions.filter((s) => s.state !== "done" && s.state !== "dropped");
  const busy = [...eventsInDay(snap, day).filter((e) => !e.parallel), ...sessions].map((b) => [b.start, b.end] as const);
  const from = Math.max(win.from, nowMinute(day, today, now) ?? win.from);
  let free = 0;
  for (let m = from; m < win.to; m += 5) if (!busy.some(([a, b]) => m >= a && m < b)) free += 5;
  return { sessions: open.length, planned: open.reduce((n, s) => n + (s.end - s.start), 0), free };
}

/* ---------------------------------------------------------------- dropping */

/** What is being dragged (or placed from the Schedule form). */
export type Dragged =
  | { kind: "session"; sessionId: ID; minutes: number; worked: number; /** dragged from the timebox, so dropping it on the backlog unschedules it */ placed?: boolean }
  | { kind: "project"; projectId: ID; minutes: number }
  | { kind: "resize"; sessionId: ID; start: number; worked: number };

/**
 * What would happen on dropping at `start` (or, when resizing, at end `start`): place it all, place only the part
 * that fits (the rest stays waiting), or nothing with a reason. Uses the same rules as the commands.
 */
export type Drop =
  | { ok: true; start: number; end: number; part: boolean; total: number }
  | { ok: false; start: number; end: number; problem: string };

export function planDrop(ctx: Ctx, day: DateKey, d: Dragged, at: number): Drop {
  if (d.kind === "resize") {
    const end = Math.max(d.start + Math.max(MIN_SESSION_MINUTES, Math.ceil(d.worked / SNAP_MINUTES) * SNAP_MINUTES), at);
    const problem = placementProblem(ctx, { sessionId: d.sessionId, date: day, startMinute: d.start, endMinute: end }, { allowPast: true });
    return problem ? { ok: false, start: d.start, end, problem } : { ok: true, start: d.start, end, part: false, total: end - d.start };
  }
  const sessionId = d.kind === "session" ? d.sessionId : undefined;
  const end = at + d.minutes;
  const problem = placementProblem(ctx, { sessionId, date: day, startMinute: at, endMinute: end });
  if (!problem) return { ok: true, start: at, end, part: false, total: d.minutes };
  const worked = d.kind === "session" ? d.worked : 0;
  if (worked === 0) {
    const fits = freeMinutesFrom(ctx, { sessionId, date: day, startMinute: at }, d.minutes);
    const rest = d.minutes - fits;
    if (fits >= MIN_PART_MINUTES && (d.kind === "project" || rest >= MIN_PART_MINUTES)) return { ok: true, start: at, end: at + fits, part: true, total: d.minutes };
  }
  return { ok: false, start: at, end, problem };
}

/* ---------------------------------------------------------------- the draft */

export interface MisfitRow { id: ID; name: string; when: string; problem: string; waits: boolean }

/** Drafted sessions that no longer fit, in words. Ones that are left out altogether have no number any more. */
export function misfitRows(plan: DraftPlan, today: DateKey): MisfitRow[] {
  const { numbers } = lookups(plan.snap);
  return plan.misfits.map(({ session, slot, problem, waits }) => {
    const number = numbers.get(session.id);
    return { id: session.id, name: `${ownerOf(plan.snap, session).title}${number ? `, session ${number}` : ""}`, when: `${dayName(slot.date, today)} ${hm(slot.startMinute)}`, problem, waits };
  });
}

/* ---------------------------------------------------------------- the backlog */

export interface WaitingRow { sessionId: ID; number: number; minutes: number }
export interface WaitingGroup { task: Task; owner: Owner; due: ReturnType<typeof daysLeft>; dueText: string; startsText: string | null; states: SessionState[]; rows: WaitingRow[] }

/** Open tasks that have sessions without a slot, soonest due first. */
export function waitingGroups(snap: Snapshot, today: DateKey): WaitingGroup[] {
  const { slots, numbers } = lookups(snap);
  return snap.tasks
    .filter((t) => !t.closed)
    .sort(byDue)
    .flatMap((task) => {
      const own = sessionsFor(snap, task.id).filter((s) => !isDropped(s));
      const rows = own.filter((s) => !s.closed && !slots.has(s.id)).map((s) => ({ sessionId: s.id, number: numbers.get(s.id) ?? s.seq, minutes: s.plannedMinutes - s.workedMinutes, s }));
      if (!rows.length) return [];
      const due = daysLeft(task.dueDate, today);
      const states = own
        .map((s) => ({ n: numbers.get(s.id) ?? s.seq, st: sessionState(s, slots.get(s.id), snap.timer, today) }))
        .sort((a, b) => a.n - b.n)
        .map((x) => x.st);
      return [{
        task, owner: { id: task.id, type: "task" as const, title: task.title, color: categoryColor(task.categoryIds, snap.categories) },
        due, dueText: `${shortDate(task.dueDate)} · ${due.late ? `${due.n} ${due.n === 1 ? "day" : "days"} late` : due.n === 0 ? "due today" : `${due.n} ${due.n === 1 ? "day" : "days"} left`}`,
        startsText: startsText(task, today), states, rows: rows.sort((a, b) => a.number - b.number).map(({ sessionId, number, minutes }) => ({ sessionId, number, minutes })),
      }];
    });
}

export interface ScheduledRow { sessionId: ID; owner: Owner; number: number; start: number; end: number; state: SessionState }
export interface ScheduledDay { date: DateKey; rows: ScheduledRow[]; minutes: number }

/** Placed sessions from today on (not finished), grouped by day. */
export function scheduledDays(snap: Snapshot, today: DateKey): ScheduledDay[] {
  const dates = [...new Set(snap.slots.filter((s) => s.date >= today).map((s) => s.date))].sort();
  return dates
    .map((date) => {
      const rows = sessionsInDay(snap, date, today)
        .filter((b) => b.state !== "done" && b.state !== "dropped")
        .map(({ sessionId, owner, number, start, end, state }) => ({ sessionId, owner, number, start, end, state }));
      return { date, rows, minutes: rows.reduce((n, r) => n + (r.end - r.start), 0) };
    })
    .filter((d) => d.rows.length > 0);
}

export { weekStartOf };

export interface ProjectCard { project: Project; owner: Owner; next: number; weekMinutes: number; target?: number; openTasks: number }


/** Active projects with this week's worked minutes and the number their next session will get. */
export function projectCards(snap: Snapshot, today: DateKey): ProjectCard[] {
  const from = weekStartOf(today, snap.settings.weekStart);
  return snap.projects
    .filter((p) => p.status === "active")
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((project) => {
      const own = sessionsFor(snap, project.id).filter((s) => !isDropped(s));
      const weekMinutes = minutesWorkedOn(own.filter((s) => s.closed), from, 7, snap.settings.dayEndMinute);
      return { project, owner: { id: project.id, type: "project" as const, title: project.title, color: categoryColor(project.categoryIds, snap.categories) }, next: own.length + 1, weekMinutes, target: project.weeklyTargetMinutes, openTasks: snap.tasks.filter((t) => t.projectId === project.id && !t.closed).length };
    });
}

/** Archived projects, by name, for the list at the bottom of the Projects tab. */
export const archivedProjects = (snap: Snapshot) => snap.projects.filter((p) => p.status === "archived").sort((a, b) => a.title.localeCompare(b.title));
