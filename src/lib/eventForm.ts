import type { CalendarEvent, TimeboxEntry } from "../domain/types";
import { occursOn } from "./events";
import { MAX_CATEGORIES, MAX_TAGS } from "./tasks";
import { parseTime } from "./timebox";

export interface EventInput {
  title: string;
  description: string;
  date: string;
  start: string; // "HH:mm"
  end: string;
  recurrence: CalendarEvent["recurrence"];
  overlapPolicy: CalendarEvent["overlapPolicy"];
  categoryIds: string[];
  tagIds: string[];
}

export const emptyEventInput = (date: string): EventInput => ({
  title: "", description: "", date, start: "09:00", end: "10:00", recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [],
});

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const inputFromEvent = (e: CalendarEvent): EventInput => ({
  title: e.title, description: e.description ?? "", date: e.date, start: hhmm(e.startMinute), end: hhmm(e.endMinute),
  recurrence: e.recurrence, overlapPolicy: e.overlapPolicy, categoryIds: e.categoryIds, tagIds: e.tagIds,
});

/** Field name -> message. An empty object means the input is valid. */
export function validateEvent(i: EventInput): Record<string, string> {
  const e: Record<string, string> = {};
  const start = parseTime(i.start);
  const end = parseTime(i.end);
  if (!i.title.trim()) e.title = "Enter a title.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date)) e.date = "Choose a date.";
  if (start === null) e.start = "Choose a start time.";
  if (end === null) e.end = "Choose an end time.";
  else if (start !== null && end <= start) e.end = "The end has to be after the start (events stay within one day).";
  if (i.categoryIds.length > MAX_CATEGORIES) e.categories = `Choose at most ${MAX_CATEGORIES} categories.`;
  if (i.tagIds.length > MAX_TAGS) e.tags = `Choose at most ${MAX_TAGS} tags.`;
  return e;
}

/** A new event, or the edited copy of `existing` (same id and creation time, next revision). */
export function buildEvent(i: EventInput, at: Date, existing?: CalendarEvent): CalendarEvent {
  const now = at.toISOString();
  return {
    id: existing?.id ?? crypto.randomUUID(),
    title: i.title.trim(),
    description: i.description.trim() || undefined,
    date: i.date,
    startMinute: parseTime(i.start) ?? 0,
    endMinute: parseTime(i.end) ?? 0,
    recurrence: i.recurrence,
    overlapPolicy: i.overlapPolicy,
    categoryIds: i.categoryIds,
    tagIds: i.tagIds,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    revision: (existing?.revision ?? 0) + 1,
  };
}

/**
 * Timebox entries from `from` onward that an EXCLUSIVE event would overlap on any of its occurrences, earliest first.
 * Events that allow parallel work never conflict.
 */
export function eventConflicts(e: Pick<CalendarEvent, "date" | "recurrence" | "startMinute" | "endMinute" | "overlapPolicy">, entries: TimeboxEntry[], from: string): TimeboxEntry[] {
  if (e.overlapPolicy !== "exclusive") return [];
  return entries
    .filter((t) => t.date >= from && occursOn(e, t.date) && t.startMinute < e.endMinute && e.startMinute < t.endMinute)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
}
