import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, todayOf, touch, type Command, type Ctx } from "../command";
import { dayOf } from "../day";
import { nextSeq } from "../derive";
import { MIN_SESSION_MINUTES } from "../limits";
import type { ID, MissedSession, QueueState, Session, Timer } from "../model";
import { DEFAULT_TIMER } from "../snapshot";
import { EXTEND_MINUTES, lastRan, minutesSoFar, PAUSE_LIMIT_MINUTES, RECENT_ACTIVITY_MINUTES, timerFace } from "../timer";
import { setWorked } from "../worked";
import { dayWindow, placementProblem, SNAP_MINUTES } from "./schedule";

/**
 * The session timer. Its state is stored (Timer in model.ts), so it survives reloads and every tab shows the same
 * clock. Worked time is saved to the session whenever the clock stops; while it runs it is worked out from the start
 * moment, so nothing is lost if the tab closes.
 */

const SIGN_OFF_MAX = 24 * 60;

/** The timer's current session, if it is still open. */
function timerSession(ctx: Ctx): Session | undefined {
  const id = ctx.snap.timer.sessionId;
  return id ? ctx.snap.sessions.find((s) => s.id === id && !s.closed) : undefined;
}

/** Today's queue choices, reset when the day has changed. */
function queueToday(ctx: Ctx): QueueState {
  const today = todayOf(ctx);
  return ctx.snap.queue.day === today ? ctx.snap.queue : { id: "queue", day: today, skipped: [], pinnedId: null };
}

/** Stops the running clock (at the planned time, if that has passed) and saves the whole minutes to the session. */
function bank(ctx: Ctx, b: ChangeBuilder, s: Session): Timer {
  b.put("sessions", touch(setWorked(ctx.snap, s, minutesSoFar(ctx.snap, s, ctx.now), ctx.now), ctx));
  return { ...ctx.snap.timer, runningSince: null, bankedSeconds: timerFace(ctx.snap, ctx.now).seconds, lastActiveAt: lastRan(ctx.snap, ctx.now).toISOString() };
}

/** Moves a slot's end to suit a new length: shrinks always, grows only if nothing is in the way. Never below 15 min. */
function fitSlot(ctx: Ctx, b: ChangeBuilder, s: Session, minutes: number) {
  const slot = ctx.snap.slots.find((x) => x.sessionId === s.id);
  if (!slot) return;
  const length = Math.max(MIN_SESSION_MINUTES, Math.ceil(minutes / SNAP_MINUTES) * SNAP_MINUTES);
  const end = Math.min(slot.startMinute + length, dayWindow(ctx.snap.settings.dayEndMinute).to);
  if (end === slot.endMinute) return;
  const grows = end > slot.endMinute;
  if (grows && placementProblem(ctx, { sessionId: s.id, date: slot.date, startMinute: slot.startMinute, endMinute: end }, { allowPast: true })) return;
  b.put("slots", { ...touch(slot, ctx), endMinute: end });
}

/** Starts (or resumes) the clock on a session. Switching from another session saves that one's time first. */
export const startTimer: Command<{ sessionId: ID }> = (ctx, { sessionId }) => {
  const s = ctx.snap.sessions.find((x) => x.id === sessionId);
  if (!s || s.closed) return fail("That session is no longer open.");
  if (s.workedMinutes >= s.plannedMinutes) return fail("Its time is up. Keep working to add time, or finish it.");
  const b = new ChangeBuilder();
  const t = ctx.snap.timer;
  const now = ctx.now.toISOString();
  if (t.sessionId === sessionId) {
    if (t.runningSince) return fail("It's already running.");
    b.put("meta", { ...t, runningSince: now, lastActiveAt: now });
  } else {
    const previous = timerSession(ctx);
    if (previous && t.runningSince) bank(ctx, b, previous); // a paused one is already saved
    b.put("meta", { id: "timer", sessionId, runningSince: now, bankedSeconds: s.workedMinutes * 60, lastActiveAt: now });
  }
  const q = queueToday(ctx);
  if (q.skipped.includes(sessionId) || q !== ctx.snap.queue) b.put("meta", { ...q, skipped: q.skipped.filter((x) => x !== sessionId) });
  return done(b);
};

/** Pauses the clock. A pause is a break inside the same session; after an hour it ends (see tidyUp). */
export const pauseTimer: Command<void> = (ctx) => {
  const s = timerSession(ctx);
  if (!s || !ctx.snap.timer.runningSince) return fail("Nothing is running.");
  const b = new ChangeBuilder();
  return done(b.put("meta", bank(ctx, b, s)));
};

/** When the planned time is reached: stops the clock exactly at the planned length. Safe to send repeatedly. */
export const stopAtTimeUp: Command<void> = (ctx) => {
  const s = timerSession(ctx);
  const b = new ChangeBuilder();
  if (!s || !ctx.snap.timer.runningSince || !timerFace(ctx.snap, ctx.now).due) return done(b);
  return done(b.put("meta", bank(ctx, b, s)));
};

/** "Keep working": adds time to the session (and so to its task's estimate), stretches its slot if there's room, and runs on. */
export const keepWorking: Command<{ minutes?: number }> = (ctx, { minutes = EXTEND_MINUTES }) => {
  const s = timerSession(ctx);
  if (!s) return fail("No session is on the timer.");
  const longer = { ...touch(s, ctx), plannedMinutes: s.plannedMinutes + minutes };
  const b = new ChangeBuilder().put("sessions", longer);
  fitSlot(ctx, b, s, longer.plannedMinutes);
  const now = ctx.now.toISOString();
  const face = timerFace(ctx.snap, ctx.now);
  b.put("meta", { ...ctx.snap.timer, runningSince: now, bankedSeconds: face.seconds, lastActiveAt: now });
  return done(b);
};

/**
 * Finishes a session with the minutes the user signed off (1 to 1440; the timer's figure is kept as timerMinutes
 * only when different). Its slot is fitted to the real length where possible. With nextId, that session is pinned
 * to the front of the queue ("next session of this task").
 */
export const finishSession: Command<{ sessionId: ID; minutes: number; nextId?: ID }> = (ctx, { sessionId, minutes, nextId }) => {
  const s = ctx.snap.sessions.find((x) => x.id === sessionId);
  if (!s || s.closed) return fail("That session is already finished.");
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > SIGN_OFF_MAX) return fail("Enter whole minutes from 1 to 1440.", { minutes: "Enter whole minutes from 1 to 1440." });
  const onTimer = ctx.snap.timer.sessionId === sessionId;
  const timerMinutes = minutesSoFar(ctx.snap, s, ctx.now);
  const b = new ChangeBuilder();
  b.put("sessions", { ...touch(setWorked(ctx.snap, s, minutes, ctx.now), ctx), closed: { at: ctx.now.toISOString(), day: todayOf(ctx), minutes, timerMinutes: timerMinutes !== minutes ? timerMinutes : undefined, by: "user" } });
  fitSlot(ctx, b, s, minutes);
  if (onTimer) b.put("meta", { ...DEFAULT_TIMER, lastActiveAt: ctx.now.toISOString() });
  const q = queueToday(ctx);
  b.put("meta", { ...q, skipped: q.skipped.filter((x) => x !== sessionId), pinnedId: nextId ?? (q.pinnedId === sessionId ? null : q.pinnedId) });
  return done(b);
};

/**
 * Ends a sitting on a session that was worked on but not finished: the worked part becomes its own finished session
 * (same slot, planned = worked), and a task gets a new waiting session for what's left when that is at least 15 min,
 * so its total is kept. Used by Skip (signed-off minutes) and by the pause limit (the timer's minutes; it ended when
 * the clock last ran, not when this was noticed, which can be the next day).
 */
function splitWorked(ctx: Ctx, b: ChangeBuilder, s: Session, minutes: number, by: "user" | "idle", timerMinutes?: number) {
  const left = s.plannedMinutes - minutes;
  const ended = by === "idle" ? lastRan(ctx.snap, ctx.now) : ctx.now;
  b.put("sessions", {
    ...touch(setWorked(ctx.snap, s, minutes, ctx.now), ctx),
    plannedMinutes: Math.max(minutes, 1),
    defaultMinutes: Math.max(minutes, 1),
    closed: { at: ended.toISOString(), day: dayOf(ended, ctx.snap.settings.dayEndMinute), minutes, timerMinutes: timerMinutes !== undefined && timerMinutes !== minutes ? timerMinutes : undefined, by },
  });
  fitSlot(ctx, b, s, minutes);
  if (s.ownerType === "task" && left >= MIN_SESSION_MINUTES) {
    // Two synced devices can both notice the pause limit. With the same id, they make the same session, not two.
    const id = by === "idle" ? `${s.id}+rest` : ctx.newId();
    b.put("sessions", { id, ...stamp(ctx), ownerType: "task", ownerId: s.ownerId, seq: nextSeq(s.ownerId, ctx.snap.sessions), plannedMinutes: left, defaultMinutes: left, workedMinutes: 0 });
  }
}

/**
 * Skip. With time worked (minutes, from the sign-off), the worked part is kept as its own finished session and the
 * rest waits (see splitWorked). With nothing worked, the session goes to the back of today's queue untouched.
 */
export const skipSession: Command<{ sessionId: ID; minutes?: number }> = (ctx, { sessionId, minutes }) => {
  const s = ctx.snap.sessions.find((x) => x.id === sessionId);
  if (!s || s.closed) return fail("That session is no longer open.");
  const b = new ChangeBuilder();
  const q = queueToday(ctx);
  const onTimer = ctx.snap.timer.sessionId === sessionId;
  if (minutes && minutes > 0) {
    if (!Number.isInteger(minutes) || minutes > SIGN_OFF_MAX) return fail("Enter whole minutes from 1 to 1440.", { minutes: "Enter whole minutes from 1 to 1440." });
    splitWorked(ctx, b, s, minutes, "user", minutesSoFar(ctx.snap, s, ctx.now));
    b.put("meta", { ...q, skipped: q.skipped.filter((x) => x !== sessionId), pinnedId: q.pinnedId === sessionId ? null : q.pinnedId });
  } else {
    b.put("meta", { ...q, skipped: [...q.skipped.filter((x) => x !== sessionId), sessionId], pinnedId: q.pinnedId === sessionId ? null : q.pinnedId });
  }
  if (onTimer) b.put("meta", { ...DEFAULT_TIMER, lastActiveAt: ctx.now.toISOString() });
  return done(b);
};

/* ------------------------------------------------------------------ the background tidy-up */

/** True when the timer ran or anything was finished within the last hour: someone is mid-flow. */
export function recentlyActive(ctx: Ctx): boolean {
  const since = ctx.now.getTime() - RECENT_ACTIVITY_MINUTES * 60000;
  const t = ctx.snap.timer;
  if (t.runningSince) return true;
  if (t.lastActiveAt && Date.parse(t.lastActiveAt) >= since) return true;
  return ctx.snap.sessions.some((s) => s.closed && s.closed.by === "user" && Date.parse(s.closed.at) >= since);
}

/** Scheduled sessions never started whose day has ended. They get released (see tidyUp). */
export function missedSessions(ctx: Ctx): Session[] {
  const today = todayOf(ctx);
  return ctx.snap.slots
    .filter((slot) => slot.date < today)
    .map((slot) => ctx.snap.sessions.find((s) => s.id === slot.sessionId))
    .filter((s): s is Session => Boolean(s && !s.closed && s.workedMinutes === 0 && ctx.snap.timer.sessionId !== s.id));
}

/**
 * Runs when Aoi opens, when a tab comes back into view and every 30 seconds. Safe to run any number of times.
 *  1. A session left paused for an hour is ended: worked time is kept, the rest goes back to waiting.
 *  2. Scheduled sessions never started are released once their day has ended (after the day-end time), unless
 *     something was active in the last hour. Releasing is unscheduling plus a "missed" record for reports.
 */
export const tidyUp: Command<void> = (ctx) => {
  const b = new ChangeBuilder();
  const t = ctx.snap.timer;
  const s = timerSession(ctx);
  const face = timerFace(ctx.snap, ctx.now);
  if (s && !t.runningSince && face.pausedMinutes !== null && face.pausedMinutes >= PAUSE_LIMIT_MINUTES) {
    const worked = minutesSoFar(ctx.snap, s, ctx.now);
    if (worked > 0) splitWorked(ctx, b, s, worked, "idle");
    b.put("meta", { ...DEFAULT_TIMER });
  } else if (t.sessionId && !s) {
    b.put("meta", { ...DEFAULT_TIMER }); // its session was finished or removed elsewhere
  }

  if (!recentlyActive(ctx)) {
    for (const m of missedSessions(ctx)) {
      const slot = ctx.snap.slots.find((x) => x.sessionId === m.id)!;
      const record: MissedSession = { id: `${m.id}@${slot.date}:${slot.startMinute}`, ...stamp(ctx), sessionId: m.id, ownerType: m.ownerType, ownerId: m.ownerId, date: slot.date, startMinute: slot.startMinute, endMinute: slot.endMinute, plannedMinutes: m.plannedMinutes };
      b.put("missed", record).del("slots", slot.id);
      if (m.ownerType === "project") b.del("sessions", m.id);
      else if ((m.defaultMinutes ?? m.plannedMinutes) !== m.plannedMinutes) b.put("sessions", { ...touch(m, ctx), plannedMinutes: m.defaultMinutes ?? m.plannedMinutes });
    }
  }
  return done(b);
};
