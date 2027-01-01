import { addDays, hm } from "../lib/dates";
import { everHappens, repeatRule, skippedDays } from "./calendarFile";
import type { CalendarEvent, DateKey } from "./model";

/** An event in the form Google Calendar's API takes. */
export interface GoogleEvent {
  id: string;
  body: Record<string, unknown>;
}

/** All events for Google Calendar, at the times shown in Aoi in `timeZone`. The same events always give the same result. */
export const googleEvents = (events: CalendarEvent[], timeZone: string): GoogleEvent[] =>
  events.filter(everHappens).sort((a, b) => (a.id < b.id ? -1 : 1)).map((e) => {
    const rule = repeatRule(e);
    const at = (date: DateKey, minute: number) => ({ dateTime: `${addDays(date, Math.floor(minute / 1440))}T${hm(minute)}:00`, timeZone });
    return {
      id: googleId(e.id),
      body: {
        summary: e.title,
        description: e.notes ?? "",
        location: e.place ?? "",
        start: at(e.date, e.startMinute),
        end: at(e.date, e.endMinute),
        recurrence: [rule, skippedDays(e, timeZone)].filter((x) => x !== null),
        // Shown as busy, or as free when other work can go alongside it.
        transparency: e.overlapPolicy === "exclusive" ? "opaque" : "transparent",
        status: "confirmed", // brings back one that was deleted there
      },
    };
  });

/** Google allows only 0-9 and a-v in ids, so Aoi's id is written out in hexadecimal. At least 5 long, hence the start. */
const googleId = (id: string): string => `aoi${[...new TextEncoder().encode(id)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
