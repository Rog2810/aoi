/**
 * How much work was done over a run of days, worked out from sessions (never stored).
 * The top bar shows today's numbers.
 */
import { daysBetween } from "../lib/dates";
import { dayOf } from "./day";
import type { DateKey, Session } from "./model";
import type { Snapshot } from "./snapshot";

/** The day a session's work counts for: when it was closed, or (still open) when its progress was last saved. */
const workDay = (s: Session, dayEnd: number): DateKey => s.closed?.day ?? dayOf(new Date(s.updatedAt), dayEnd);
const workMinutes = (s: Session): number => (s.closed ? s.closed.minutes : s.workedMinutes);
const within = (day: DateKey, from: DateKey, days: number) => day >= from && daysBetween(from, day) < days;

/** Minutes worked on days from `from` for `days` days. Open sessions count on the day they were last worked. */
export function minutesWorked(snap: Snapshot, from: DateKey, days: number): number {
  const dayEnd = snap.settings.dayEndMinute;
  return snap.sessions.reduce((n, s) => (workMinutes(s) > 0 && within(workDay(s, dayEnd), from, days) ? n + workMinutes(s) : n), 0);
}

/** Sessions the user finished (in the timer) on days from `from` for `days` days. */
export const sessionsFinished = (snap: Snapshot, from: DateKey, days: number): number =>
  snap.sessions.filter((s) => s.closed?.by === "user" && within(s.closed.day, from, days)).length;
