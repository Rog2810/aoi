/**
 * How much work was done over a run of days, worked out from sessions (never stored).
 * The top bar shows today's numbers.
 */
import { daysBetween } from "../lib/dates";
import { dayOf } from "./day";
import type { DateKey, Session } from "./model";
import type { Snapshot } from "./snapshot";
import { lastRan } from "./timer";

const workMinutes = (s: Session): number => (s.closed ? s.closed.minutes : s.workedMinutes);
const within = (day: DateKey, from: DateKey, days: number) => day >= from && daysBetween(from, day) < days;

/**
 * A session's worked minutes by day. Sessions saved before the split was kept count on a single day: the day they
 * were closed or, still open, the day they were last saved.
 */
export function workByDay(s: Session, dayEnd: number): Record<DateKey, number> {
  if (s.workedByDay) return s.workedByDay;
  const minutes = workMinutes(s);
  return minutes > 0 ? { [s.closed?.day ?? dayOf(new Date(s.updatedAt), dayEnd)]: minutes } : {};
}

/** Fills in the split for a session saved before it was kept, so the next edit saves it with the day it has now. */
export const withWorkByDay = (s: Session, dayEnd: number): Session =>
  s.workedByDay || workMinutes(s) === 0 ? s : { ...s, workedByDay: workByDay(s, dayEnd) };

/**
 * An open session with its worked minutes set to `minutes`. Added minutes count for the day the clock last ran on
 * it (today when it isn't on the timer); removed ones come off its latest days first.
 */
export function setWorked(snap: Snapshot, s: Session, minutes: number, now: Date): Session {
  const dayEnd = snap.settings.dayEndMinute;
  const byDay = { ...workByDay(s, dayEnd) };
  let change = minutes - Object.values(byDay).reduce((n, m) => n + m, 0);
  if (change === 0) return { ...s, workedMinutes: minutes };
  if (change > 0) {
    const day = dayOf(snap.timer.sessionId === s.id ? lastRan(snap, now) : now, dayEnd);
    byDay[day] = (byDay[day] ?? 0) + change;
  }
  for (const day of Object.keys(byDay).sort().reverse()) {
    if (change >= 0) break;
    const cut = Math.min(byDay[day], -change);
    byDay[day] -= cut;
    change += cut;
    if (byDay[day] === 0) delete byDay[day];
  }
  return { ...s, workedMinutes: minutes, workedByDay: byDay };
}

/** Minutes worked on these sessions on days from `from` for `days` days, each counted on the day it was worked. */
export const minutesWorkedOn = (sessions: Session[], from: DateKey, days: number, dayEnd: number): number =>
  sessions.reduce((sum, s) => Object.entries(workByDay(s, dayEnd)).reduce((n, [day, m]) => (within(day, from, days) ? n + m : n), sum), 0);

/** Minutes worked on everything, on days from `from` for `days` days. */
export const minutesWorked = (snap: Snapshot, from: DateKey, days: number): number => minutesWorkedOn(snap.sessions, from, days, snap.settings.dayEndMinute);

/** Sessions the user finished (in the timer) on days from `from` for `days` days. */
export const sessionsFinished = (snap: Snapshot, from: DateKey, days: number): number =>
  snap.sessions.filter((s) => s.closed?.by === "user" && within(s.closed.day, from, days)).length;
