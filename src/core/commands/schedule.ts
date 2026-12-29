import { addDays, hm } from "../../lib/dates";
import { occursOn } from "../../lib/events";
import { allEvents } from "../classTimes";
import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, todayOf, touch, type Command, type Ctx } from "../command";
import { lookups, nextSeq } from "../derive";
import { MIN_SESSION_MINUTES } from "../limits";
import type { DateKey, ID, Session, Slot } from "../model";
import { minutesSoFar } from "../timer";

/** Times on the timebox snap to this many minutes. */
export const SNAP_MINUTES = 5;
/** Projects have no estimate, so their sessions get this length (they can be resized afterwards). */
export const PROJECT_SESSION_MINUTES = 60;
/** The smallest piece a session can be split into when only part of it fits (the session minimum). */
export const MIN_PART_MINUTES = MIN_SESSION_MINUTES;
export const DAY_MINUTES = 24 * 60;

/**
 * The minutes a user's day covers on the timebox: from the day-end time to the same time the next morning.
 * With a 4:00 AM day end that is 240 to 1680 (1680 = 4:00 AM on the next calendar date). See Slot in model.ts.
 */
export const dayWindow = (dayEndMinute: number) => ({ from: dayEndMinute, to: dayEndMinute + DAY_MINUTES });

export interface Placement {
  /** The session being placed or moved, so its own slot doesn't count as a clash. Absent for a new session. */
  sessionId?: ID;
  date: DateKey;
  startMinute: number;
  endMinute: number;
}

const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/** The moment a slot starts: its date at midnight plus its minutes (which may run into the next calendar date). */
export function slotMoment(date: DateKey, minute: number): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 0, minute);
}

/**
 * Exclusive events within a user's day, as minutes of that day. Events are stored by calendar date, so an event
 * early on the next calendar date (before the day ends) counts here too, shifted by 24 hours.
 */
function blockingEvents(ctx: Ctx, date: DateKey): { title: string; start: number; end: number }[] {
  const next = addDays(date, 1);
  const out: { title: string; start: number; end: number }[] = [];
  for (const e of allEvents(ctx.snap)) {
    if (e.overlapPolicy !== "exclusive") continue;
    if (occursOn(e, date)) out.push({ title: e.title, start: e.startMinute, end: e.endMinute });
    if (occursOn(e, next)) out.push({ title: e.title, start: e.startMinute + DAY_MINUTES, end: e.endMinute + DAY_MINUTES });
  }
  return out;
}

/** The name to show for whatever owns a session: "Chemistry lab report, session 3". */
function sessionName(ctx: Ctx, s: Session): string {
  const owner = s.ownerType === "task" ? ctx.snap.tasks.find((t) => t.id === s.ownerId) : ctx.snap.projects.find((p) => p.id === s.ownerId);
  const n = lookups(ctx.snap).numbers.get(s.id) ?? s.seq;
  return `${owner?.title ?? "another item"}, session ${n}`;
}

/**
 * Why a placement isn't allowed, or null when it is. Rules: five-minute steps; inside the user's day (it may run
 * past midnight until the day-end time); not on a day that has ended or at a time that has passed (unless
 * allowPast, used when resizing a block that is already there); no overlap with exclusive events or other placed
 * sessions. Events that allow parallel work may be overlapped. The timebox, the Schedule form and a future
 * scheduler all use this.
 */
export function placementProblem(ctx: Ctx, p: Placement, opts: { allowPast?: boolean } = {}): string | null {
  const win = dayWindow(ctx.snap.settings.dayEndMinute);
  if (p.startMinute % SNAP_MINUTES || p.endMinute % SNAP_MINUTES) return `Times go in ${SNAP_MINUTES}-minute steps.`;
  if (p.startMinute < win.from || p.endMinute > win.to || p.endMinute <= p.startMinute) return `A session has to fit inside its day (${hm(win.from)} to ${hm(win.to)} the next morning).`;
  if (p.date < todayOf(ctx)) return "That day has already ended.";
  if (!opts.allowPast && slotMoment(p.date, p.startMinute) < ctx.now) return "That time has already passed.";
  const event = blockingEvents(ctx, p.date).find((e) => overlaps(p.startMinute, p.endMinute, e.start, e.end));
  if (event) return `That time overlaps “${event.title}”, which doesn't allow other work.`;
  const other = ctx.snap.slots.find((s) => s.date === p.date && s.sessionId !== p.sessionId && overlaps(p.startMinute, p.endMinute, s.startMinute, s.endMinute));
  if (other) {
    const s = ctx.snap.sessions.find((x) => x.id === other.sessionId);
    return `That time overlaps ${s ? sessionName(ctx, s) : "another session"}.`;
  }
  return null;
}

/**
 * How many minutes are free from a start time, up to `wanted`, in 5-minute steps: the room before the next event,
 * session or the end of the day. 0 when the start itself can't be used. The timebox uses it to offer placing part
 * of a session in a gap that is too short for all of it.
 */
export function freeMinutesFrom(ctx: Ctx, p: Omit<Placement, "endMinute">, wanted: number): number {
  if (placementProblem(ctx, { ...p, endMinute: p.startMinute + SNAP_MINUTES })) return 0;
  const limits = [
    dayWindow(ctx.snap.settings.dayEndMinute).to,
    ...blockingEvents(ctx, p.date).map((e) => e.start),
    ...ctx.snap.slots.filter((s) => s.date === p.date && s.sessionId !== p.sessionId).map((s) => s.startMinute),
  ].filter((m) => m > p.startMinute);
  const room = Math.min(...limits) - p.startMinute;
  return Math.min(wanted, Math.floor(room / SNAP_MINUTES) * SNAP_MINUTES);
}

/** Can this session be (re)placed? Its owner has to be open. */
function openSession(ctx: Ctx, sessionId: ID): Session | string {
  const s = ctx.snap.sessions.find((x) => x.id === sessionId);
  if (!s) return "That session no longer exists.";
  if (s.closed) return "That session is already finished.";
  if (s.ownerType === "task" && ctx.snap.tasks.find((t) => t.id === s.ownerId)?.closed) return "Its task is already closed.";
  if (s.ownerType === "project" && ctx.snap.projects.find((p) => p.id === s.ownerId)?.status !== "active") return "Its project isn't active.";
  return s;
}

const slotOf = (ctx: Ctx, sessionId: ID): Slot | undefined => ctx.snap.slots.find((s) => s.sessionId === sessionId);

/**
 * Places a session on the timebox, or moves it if it already has a slot. Its length is its planned minutes.
 * With a shorter `minutes`, only that part is placed: the session is split, and a task session's remainder becomes
 * a new waiting session, so the task's total stays the same. Only sessions not yet worked on can be split.
 */
export const scheduleSession: Command<{ sessionId: ID; date: DateKey; startMinute: number; minutes?: number }> = (ctx, { sessionId, date, startMinute, minutes }) => {
  const s = openSession(ctx, sessionId);
  if (typeof s === "string") return fail(s);
  const length = minutes ?? s.plannedMinutes;
  const rest = s.plannedMinutes - length;
  if (rest < 0) return fail("That's longer than the session.");
  if (rest > 0) {
    if (minutesSoFar(ctx.snap, s, ctx.now) > 0) return fail("A session that has been started can't be split.");
    if (length < MIN_PART_MINUTES || (s.ownerType === "task" && rest < MIN_PART_MINUTES)) return fail(`Both parts need at least ${MIN_PART_MINUTES} minutes.`);
  }
  const endMinute = startMinute + length;
  const problem = placementProblem(ctx, { sessionId, date, startMinute, endMinute });
  if (problem) return fail(problem);

  const b = new ChangeBuilder();
  const existing = slotOf(ctx, sessionId);
  b.put("slots", existing ? { ...touch(existing, ctx), date, startMinute, endMinute } : { id: ctx.newId(), ...stamp(ctx), sessionId, date, startMinute, endMinute });
  if (rest > 0) {
    b.put("sessions", { ...touch(s, ctx), plannedMinutes: length, defaultMinutes: length });
    if (s.ownerType === "task") {
      b.put("sessions", { id: ctx.newId(), ...stamp(ctx), ownerType: "task", ownerId: s.ownerId, seq: nextSeq(s.ownerId, ctx.snap.sessions), plannedMinutes: rest, defaultMinutes: rest, workedMinutes: 0 });
    }
  }
  return done(b);
};

/**
 * Changes a placed session's start and/or end (dragging its edges). The session's planned minutes follow the new
 * length, so a task's estimate grows or shrinks with it. It can't be made shorter than the time already worked.
 * Unscheduling later puts the original length back.
 */
export const resizeSession: Command<{ sessionId: ID; startMinute: number; endMinute: number }> = (ctx, { sessionId, startMinute, endMinute }) => {
  const s = openSession(ctx, sessionId);
  if (typeof s === "string") return fail(s);
  const slot = slotOf(ctx, sessionId);
  if (!slot) return fail("That session isn't on the timebox.");
  const minutes = endMinute - startMinute;
  const worked = minutesSoFar(ctx.snap, s, ctx.now);
  if (minutes < Math.max(MIN_SESSION_MINUTES, worked)) return fail(worked > MIN_SESSION_MINUTES ? `It can't be shorter than the ${worked} minutes already worked.` : `A session lasts at least ${MIN_SESSION_MINUTES} minutes.`);
  const problem = placementProblem(ctx, { sessionId, date: slot.date, startMinute, endMinute }, { allowPast: startMinute === slot.startMinute });
  if (problem) return fail(problem);
  return done(new ChangeBuilder().put("slots", { ...touch(slot, ctx), startMinute, endMinute }).put("sessions", { ...touch(s, ctx), plannedMinutes: minutes }));
};

/**
 * Takes a session off the timebox. A task session goes back to waiting at its original length (undoing any resize);
 * a project session that was never worked on is deleted (project sessions exist only while scheduled).
 * Not while the timer is on it.
 */
export const unscheduleSession: Command<{ sessionId: ID }> = (ctx, { sessionId }) => {
  const s = ctx.snap.sessions.find((x) => x.id === sessionId);
  const slot = slotOf(ctx, sessionId);
  if (!s || !slot) return fail("That session isn't on the timebox.");
  if (ctx.snap.timer.sessionId === sessionId) return fail("Stop the timer on this session first.");
  const b = new ChangeBuilder().del("slots", slot.id);
  if (s.ownerType === "project" && s.workedMinutes === 0 && !s.closed) b.del("sessions", s.id);
  else if (!s.closed) {
    const original = lengthWhenWaiting(s);
    if (original !== s.plannedMinutes) b.put("sessions", { ...touch(s, ctx), plannedMinutes: original });
  }
  return done(b);
};

/** The length a session goes back to when it leaves the timebox: the one it was created with, but never less than its work. */
export const lengthWhenWaiting = (s: Session): number => Math.max(s.workedMinutes, s.defaultMinutes ?? s.plannedMinutes);

/** Creates a project session directly on the timebox (projects have no waiting sessions). */
export const scheduleProjectSession: Command<{ projectId: ID; date: DateKey; startMinute: number; minutes?: number }> = (ctx, { projectId, date, startMinute, minutes = PROJECT_SESSION_MINUTES }) => {
  const project = ctx.snap.projects.find((p) => p.id === projectId);
  if (!project || project.status !== "active") return fail("That project isn't active.");
  if (minutes < MIN_PART_MINUTES) return fail(`A session lasts at least ${MIN_PART_MINUTES} minutes.`);
  const endMinute = startMinute + minutes;
  const problem = placementProblem(ctx, { date, startMinute, endMinute });
  if (problem) return fail(problem);
  const session: Session = { id: ctx.newId(), ...stamp(ctx), ownerType: "project", ownerId: projectId, seq: nextSeq(projectId, ctx.snap.sessions), plannedMinutes: minutes, defaultMinutes: minutes, workedMinutes: 0 };
  return done(new ChangeBuilder().put("sessions", session).put("slots", { id: ctx.newId(), ...stamp(ctx), sessionId: session.id, date, startMinute, endMinute }));
};
