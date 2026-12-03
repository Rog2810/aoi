import { addDays, toDateKey } from "../lib/dates";
import type { DateKey } from "./model";

/** The user's day ends at 4:00 AM by default, so working past midnight still counts as the same day. */
export const DEFAULT_DAY_END_MINUTE = 4 * 60;
/** The latest allowed day end: noon. */
export const MAX_DAY_END_MINUTE = 12 * 60;

/**
 * Which of the user's days a moment belongs to. Before the day-end time it is still the previous day.
 * Compares local clock time, so daylight-saving changes never shift the answer.
 * Every part of Aoi uses this for "today": Completed Today, missed sessions, the queue, completion dates.
 */
export function dayOf(at: Date, dayEndMinute: number = DEFAULT_DAY_END_MINUTE): DateKey {
  const minute = at.getHours() * 60 + at.getMinutes();
  const key = toDateKey(at);
  return minute < dayEndMinute ? addDays(key, -1) : key;
}

/** The moment a day ends: the next calendar date at the day-end time, in local time. */
export function dayEndsAt(day: DateKey, dayEndMinute: number = DEFAULT_DAY_END_MINUTE): Date {
  const [y, m, d] = addDays(day, 1).split("-").map(Number);
  return new Date(y, m - 1, d, Math.floor(dayEndMinute / 60), dayEndMinute % 60, 0, 0);
}

/** The first day of the week holding `day`; weekStart 1 = Monday, 0 = Sunday. */
export function weekStartOf(day: DateKey, weekStart: 0 | 1): DateKey {
  const [y, m, d] = day.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(day, -((dow - weekStart + 7) % 7));
}
