import { addDays, isDateKey, toDateKey } from "../../lib/dates";
import { fallsOn, isCancelled, occursOn } from "../../lib/events";
import { ChangeBuilder } from "../changeset";
import { allEvents } from "../classTimes";
import { done, fail, stamp, todayOf, touch, type Command, type Ctx } from "../command";
import type { Arrival, CalendarEvent, DateKey, ID, Recurrence, Slot } from "../model";
import { DAY_MINUTES } from "./schedule";
import { labelErrors } from "./tasks";

/** The longest location, in characters: enough for a full address. */
export const MAX_PLACE = 120;

export interface EventInput {
  title: string;
  notes?: string;
  place?: string;
  date: string;
  startMinute: number;
  endMinute: number;
  recurrence: Recurrence;
  /** Optional last day for a repeating event. Ignored (and dropped) for one-off events. */
  repeatUntil?: string;
  overlapPolicy: CalendarEvent["overlapPolicy"];
  categoryIds: string[];
  tagIds: string[];
}

/** Field name -> message. An empty object means the input is valid. */
export function validateEvent(i: EventInput, ctx: Ctx): Record<string, string> {
  const e: Record<string, string> = {};
  if (!i.title.trim()) e.title = "Enter a title.";
  if ((i.place?.trim().length ?? 0) > MAX_PLACE) e.place = `Keep the location to ${MAX_PLACE} characters.`;
  if (!isDateKey(i.date)) e.date = "Choose a date.";
  const whole = (m: number) => Number.isInteger(m) && m >= 0 && m <= DAY_MINUTES;
  if (!whole(i.startMinute)) e.startMinute = "Enter a start time.";
  if (!whole(i.endMinute)) e.endMinute = "Enter an end time.";
  else if (whole(i.startMinute) && i.endMinute <= i.startMinute) e.endMinute = "The end has to be after the start (events stay within one day).";
  if (i.recurrence !== "never" && i.repeatUntil) {
    if (!isDateKey(i.repeatUntil)) e.repeatUntil = "Choose a date.";
    else if (i.repeatUntil <= i.date) e.repeatUntil = "It has to stop repeating after its first day.";
  }
  Object.assign(e, labelErrors(i, ctx.snap));
  return e;
}

/**
 * Placed sessions from today on that an EXCLUSIVE event would cover on any of its days, earliest first.
 * A slot can run past midnight into the next calendar date (see Slot), so both dates are checked.
 */
export function sessionsCovered(ctx: Ctx, e: Pick<CalendarEvent, "date" | "recurrence" | "repeatUntil" | "cancelled" | "startMinute" | "endMinute" | "overlapPolicy">): Slot[] {
  if (e.overlapPolicy !== "exclusive") return [];
  const today = todayOf(ctx);
  const hits = (s: Slot) =>
    (occursOn(e, s.date) && s.startMinute < e.endMinute && e.startMinute < s.endMinute) ||
    (occursOn(e, addDays(s.date, 1)) && s.startMinute < e.endMinute + DAY_MINUTES && e.startMinute + DAY_MINUTES < s.endMinute);
  return ctx.snap.slots.filter((s) => s.date >= today && hits(s)).sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
}

/**
 * Creates an event (no id) or saves changes to one (with id). An exclusive event may not cover sessions that are
 * already placed: they have to be moved first, or the event marked as allowing parallel work.
 * Times are whole minutes; they don't have to be on 5-minute steps (a lecture can start at 9:50).
 */
export const saveEvent: Command<EventInput & { id?: ID }> = (ctx, { id, ...i }) => {
  const existing = id ? ctx.snap.events.find((e) => e.id === id) : undefined;
  if (id && !existing) return fail("That event no longer exists.");
  const fields = validateEvent(i, ctx);
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const repeatUntil = i.recurrence === "never" ? undefined : i.repeatUntil || undefined;
  const covered = sessionsCovered(ctx, { ...i, repeatUntil, cancelled: existing?.cancelled });
  if (covered.length) {
    const msg = `This covers ${covered.length} placed session${covered.length === 1 ? "" : "s"}, the first on ${covered[0].date}. Move ${covered.length === 1 ? "it" : "them"} first, or allow parallel work.`;
    return fail(msg, { overlapPolicy: msg });
  }
  const record: CalendarEvent = {
    ...(existing ? touch(existing, ctx) : { id: ctx.newId(), ...stamp(ctx) }),
    title: i.title.trim(),
    notes: i.notes?.trim() || undefined,
    place: i.place?.trim() || undefined,
    date: i.date,
    startMinute: i.startMinute,
    endMinute: i.endMinute,
    recurrence: i.recurrence,
    repeatUntil,
    overlapPolicy: i.overlapPolicy,
    categoryIds: [...new Set(i.categoryIds)],
    tagIds: [...new Set(i.tagIds)],
  };
  return done(new ChangeBuilder().put("events", record));
};

export const deleteEvent: Command<{ id: ID }> = (ctx, { id }) => {
  if (!ctx.snap.events.some((e) => e.id === id)) return fail("That event no longer exists.");
  return done(new ChangeBuilder().del("events", id));
};

/**
 * Marks one day of an event as cancelled, or as happening after all. It works on past and coming days alike, and on the
 * times of classes too (`id` as allEvents gives it). A cancelled day is free on the timebox, so an exclusive event can't
 * be brought back on a day when sessions were placed there since.
 */
export const setCancelled: Command<{ id: ID; date: DateKey; cancelled: boolean }> = (ctx, { id, date, cancelled }) => {
  const event = allEvents(ctx.snap).find((e) => e.id === id);
  if (!event) return fail("That event no longer exists.");
  if (!isDateKey(date) || !fallsOn(event, date)) return fail("That event isn’t on that day.");
  const b = new ChangeBuilder();
  if (isCancelled(event, date) === cancelled) return done(b);
  if (!cancelled) {
    const covered = sessionsCovered(ctx, { ...event, date, recurrence: "never", cancelled: undefined });
    if (covered.length) return fail(`You placed ${covered.length === 1 ? "a session" : `${covered.length} sessions`} at that time. Move ${covered.length === 1 ? "it" : "them"} first.`);
  }
  if (event.fromClass) {
    const { id: classId, meetingId } = event.fromClass;
    const c = ctx.snap.classes.find((x) => x.id === classId)!;
    const rest = (c.cancelled ?? []).filter((x) => x.meetingId !== meetingId || x.date !== date);
    const next = cancelled ? [...rest, { meetingId, date }].sort((x, y) => x.date.localeCompare(y.date) || x.meetingId.localeCompare(y.meetingId)) : rest;
    return done(b.put("classes", { ...touch(c, ctx), cancelled: next.length ? next : undefined }));
  }
  const e = ctx.snap.events.find((x) => x.id === id)!;
  const rest = (e.cancelled ?? []).filter((d) => d !== date);
  const next = cancelled ? [...rest, date].sort() : rest;
  return done(b.put("events", { ...touch(e, ctx), cancelled: next.length ? next : undefined }));
};

/**
 * Marks how the user made it to one day of an event or class (`id` as allEvents gives it): early, late or not at all.
 * `how: null` takes the mark away. Only days that have begun can be marked.
 */
export const setAttendance: Command<{ id: ID; date: DateKey; how: Arrival | null }> = (ctx, { id, date, how }) => {
  const event = allEvents(ctx.snap).find((e) => e.id === id);
  if (!event) return fail("That event no longer exists.");
  if (!isDateKey(date) || !fallsOn(event, date)) return fail("That event isn’t on that day.");
  if (isCancelled(event, date)) return fail("It was cancelled that day. Restore it first.");
  // By the calendar date: after midnight, an event of the early morning is already on the next one.
  if (date > toDateKey(ctx.now)) return fail("That day hasn’t come yet.");
  const b = new ChangeBuilder();
  if ((event.attendance?.find((x) => x.date === date)?.how ?? null) === how) return done(b);
  if (event.fromClass) {
    const { id: classId, meetingId } = event.fromClass;
    const c = ctx.snap.classes.find((x) => x.id === classId)!;
    const rest = (c.attendance ?? []).filter((x) => x.meetingId !== meetingId || x.date !== date);
    const next = how ? [...rest, { meetingId, date, how }].sort((x, y) => x.date.localeCompare(y.date) || x.meetingId.localeCompare(y.meetingId)) : rest;
    return done(b.put("classes", { ...touch(c, ctx), attendance: next.length ? next : undefined }));
  }
  const e = ctx.snap.events.find((x) => x.id === id)!;
  const rest = (e.attendance ?? []).filter((x) => x.date !== date);
  const next = how ? [...rest, { date, how }].sort((x, y) => x.date.localeCompare(y.date)) : rest;
  return done(b.put("events", { ...touch(e, ctx), attendance: next.length ? next : undefined }));
};
