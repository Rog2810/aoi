/**
 * Events as an iCalendar file (RFC 5545), which Google Calendar and other calendar apps can subscribe to.
 * The same events always give the same text, so it only has to be sent again when it differs.
 */
import { addDays, daysBetween } from "../lib/dates";
import { fallsOn, nextOccurrences } from "../lib/events";
import type { CalendarEvent, DateKey, Iso } from "./model";

/**
 * All events, at the times shown in Aoi in `timeZone` (an IANA name such as "America/Toronto"). Calendar apps know
 * these names, so the zone's own rules aren't written out.
 */
export function calendarFile(events: CalendarEvent[], timeZone: string): string {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Aoi//Events//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Aoi", `X-WR-TIMEZONE:${timeZone}`,
    // How often to look for changes. A request: Google keeps its own pace.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ...events.filter(everHappens).sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap((e) => eventLines(e, timeZone)),
    "END:VCALENDAR",
  ];
  return lines.map((l) => `${fold(l)}\r\n`).join("");
}

function eventLines(e: CalendarEvent, timeZone: string): string[] {
  const rule = repeatRule(e);
  const skipped = skippedDays(e, timeZone);
  return [
    "BEGIN:VEVENT",
    `UID:${e.id}@aoi`,
    `DTSTAMP:${utc(e.updatedAt)}`,
    `SEQUENCE:${e.rev}`,
    `DTSTART;TZID=${timeZone}:${local(e.date, e.startMinute)}`,
    `DTEND;TZID=${timeZone}:${local(e.date, e.endMinute)}`,
    ...(rule ? [rule] : []),
    ...(skipped ? [skipped] : []),
    `SUMMARY:${escape(e.title)}`,
    ...(e.place ? [`LOCATION:${escape(e.place)}`] : []),
    ...(e.notes ? [`DESCRIPTION:${escape(e.notes)}`] : []),
    // Shown as busy, or as free when other work can go alongside it.
    `TRANSP:${e.overlapPolicy === "exclusive" ? "OPAQUE" : "TRANSPARENT"}`,
    "END:VEVENT",
  ];
}

/** False for a one-off event that was cancelled, and a repeating one with every day cancelled. Those are left out of other calendars. */
export const everHappens = (e: CalendarEvent): boolean => nextOccurrences(e, e.date, 1).length > 0;

/** The cancelled days of a repeating event, as an EXDATE. They name the times it would have started. */
export function skippedDays(e: CalendarEvent, timeZone: string): string | null {
  const days = e.recurrence === "never" ? [] : (e.cancelled ?? []).filter((d) => fallsOn(e, d));
  return days.length ? `EXDATE;TZID=${timeZone}:${days.map((d) => local(d, e.startMinute)).join(",")}` : null;
}

/** How an event repeats, as an RRULE. A monthly rule skips months without that day (the 31st), just as Aoi does. */
export function repeatRule(e: CalendarEvent): string | null {
  if (e.recurrence === "never") return null;
  const rule = `RRULE:FREQ=${e.recurrence.toUpperCase()}`;
  if (!e.repeatUntil) return rule;
  // As a number of times, cancelled ones included: an end date would have to be converted to UTC.
  const days = daysBetween(e.date, e.repeatUntil);
  const times = e.recurrence === "daily" ? days + 1 : e.recurrence === "weekly" ? Math.floor(days / 7) + 1 : nextOccurrences({ ...e, cancelled: undefined }, e.date, Math.floor(days / 28) + 1).length;
  return `${rule};COUNT=${times}`;
}

/** "20261201T093000". Minute 1440 is midnight at the end of the day. */
function local(date: DateKey, minute: number): string {
  const day = addDays(date, Math.floor(minute / 1440)).replaceAll("-", "");
  const two = (n: number) => String(n).padStart(2, "0");
  return `${day}T${two(Math.floor((minute % 1440) / 60))}${two(minute % 60)}00`;
}

const utc = (at: Iso): string => `${new Date(at).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;

const escape = (text: string): string =>
  text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

/** Lines are at most 75 bytes long; the rest goes on lines that start with a space. Never cuts through a character. */
function fold(line: string): string {
  const size = (c: string) => new TextEncoder().encode(c).length;
  let out = "";
  let used = 0;
  for (const c of line) {
    if (used + size(c) > 75) {
      out += "\r\n ";
      used = 1;
    }
    out += c;
    used += size(c);
  }
  return out;
}
