import { addDays } from "../../lib/dates";
import { occursOn } from "../../lib/events";
import { ChangeBuilder } from "../changeset";
import { done, fail, stamp, todayOf, touch, type Command, type Ctx } from "../command";
import type { CalendarEvent, ID, Recurrence, Slot } from "../model";
import { DAY_MINUTES } from "./schedule";
import { LIMITS } from "./tasks";

export interface EventInput {
  title: string;
  notes?: string;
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date)) e.date = "Choose a date.";
  const whole = (m: number) => Number.isInteger(m) && m >= 0 && m <= DAY_MINUTES;
  if (!whole(i.startMinute)) e.startMinute = "Enter a start time.";
  if (!whole(i.endMinute)) e.endMinute = "Enter an end time.";
  else if (whole(i.startMinute) && i.endMinute <= i.startMinute) e.endMinute = "The end has to be after the start (events stay within one day).";
  if (i.recurrence !== "never" && i.repeatUntil) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.repeatUntil)) e.repeatUntil = "Choose a date.";
    else if (i.repeatUntil <= i.date) e.repeatUntil = "It has to stop repeating after its first day.";
  }
  if (i.categoryIds.length > LIMITS.categories) e.categoryIds = `Choose at most ${LIMITS.categories} categories.`;
  else if (i.categoryIds.some((id) => !ctx.snap.categories.some((c) => c.id === id))) e.categoryIds = "One of these categories no longer exists.";
  if (i.tagIds.some((id) => !ctx.snap.tags.some((t) => t.id === id))) e.tagIds = "One of these tags no longer exists.";
  return e;
}

/**
 * Placed sessions from today on that an EXCLUSIVE event would cover on any of its days, earliest first.
 * A slot can run past midnight into the next calendar date (see Slot), so both dates are checked.
 */
export function sessionsCovered(ctx: Ctx, e: Pick<CalendarEvent, "date" | "recurrence" | "repeatUntil" | "startMinute" | "endMinute" | "overlapPolicy">): Slot[] {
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
  const covered = sessionsCovered(ctx, { ...i, repeatUntil });
  if (covered.length) {
    const msg = `This covers ${covered.length} placed session${covered.length === 1 ? "" : "s"}, the first on ${covered[0].date}. Move ${covered.length === 1 ? "it" : "them"} first, or allow parallel work.`;
    return fail(msg, { overlapPolicy: msg });
  }
  const record: CalendarEvent = {
    ...(existing ? touch(existing, ctx) : { id: ctx.newId(), ...stamp(ctx) }),
    title: i.title.trim(),
    notes: i.notes?.trim() || undefined,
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
