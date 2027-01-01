import { describe, expect, it } from "vitest";
import { calendarFile } from "../../src/core/calendarFile";
import type { CalendarEvent } from "../../src/core/model";

const event = (extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1", createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-21T08:30:15.123Z", rev: 3, title: "Lecture", date: "2026-12-01",
  startMinute: 570, endMinute: 650, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
const file = (...events: CalendarEvent[]) => calendarFile(events, "America/Toronto");
/** The lines as a calendar app reads them, with folded ones joined. */
const lines = (text: string) => text.replaceAll("\r\n ", "").split("\r\n");
const rule = (extra: Partial<CalendarEvent>) => lines(file(event(extra))).find((l) => l.startsWith("RRULE"));

describe("calendarFile", () => {
  it("has each event at its own time, in the time zone given", () => {
    const l = lines(file(event()));
    expect(l).toEqual(expect.arrayContaining(["UID:e1@aoi", "DTSTAMP:20261121T083015Z", "SEQUENCE:3", "DTSTART;TZID=America/Toronto:20261201T093000", "DTEND;TZID=America/Toronto:20261201T105000", "SUMMARY:Lecture", "TRANSP:OPAQUE"]));
    expect(l[0]).toBe("BEGIN:VCALENDAR");
    expect(l.slice(-2)).toEqual(["END:VCALENDAR", ""]);
    expect(rule({})).toBeUndefined();
  });

  it("ends at midnight on the next date", () => {
    expect(file(event({ date: "2026-12-31", endMinute: 1440 }))).toContain("DTEND;TZID=America/Toronto:20270101T000000");
  });

  it("marks events that allow other work as free", () => {
    expect(file(event({ overlapPolicy: "allows-parallel-work" }))).toContain("TRANSP:TRANSPARENT");
  });

  it("repeats forever, or as many times as there are days up to and including the last one", () => {
    expect(rule({ recurrence: "weekly" })).toBe("RRULE:FREQ=WEEKLY");
    expect(rule({ recurrence: "daily", repeatUntil: "2026-12-05" })).toBe("RRULE:FREQ=DAILY;COUNT=5");
    expect(rule({ recurrence: "weekly", repeatUntil: "2026-12-15" })).toBe("RRULE:FREQ=WEEKLY;COUNT=3");
    expect(rule({ recurrence: "weekly", repeatUntil: "2026-12-14" })).toBe("RRULE:FREQ=WEEKLY;COUNT=2");
    expect(rule({ recurrence: "monthly", repeatUntil: "2027-03-01" })).toBe("RRULE:FREQ=MONTHLY;COUNT=4");
    // February, April and June have no 31st.
    expect(rule({ recurrence: "monthly", date: "2027-01-31", repeatUntil: "2027-07-31" })).toBe("RRULE:FREQ=MONTHLY;COUNT=4");
  });

  it("keeps commas, line breaks and made-up lines inside the text they belong to", () => {
    const l = lines(file(event({ title: "Lab; room 1, 2 \\ 3", notes: "Bring:\r\ncoat\nEND:VEVENT", place: "1 Main St, Toronto" })));
    expect(l).toContain("LOCATION:1 Main St\\, Toronto");
    expect(l).toContain("SUMMARY:Lab\\; room 1\\, 2 \\\\ 3");
    expect(l).toContain("DESCRIPTION:Bring:\\ncoat\\nEND:VEVENT");
    expect(l.filter((x) => x === "END:VEVENT")).toHaveLength(1);
  });

  it("folds long lines at 75 bytes without breaking a character", () => {
    const title = "Présentation 📚 青い ".repeat(12).trim();
    const text = file(event({ title }));
    for (const l of text.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(lines(text)).toContain(`SUMMARY:${title}`);
  });

  it("is the same text whatever order the events are in", () => {
    const [a, b] = [event({ id: "a" }), event({ id: "b" })];
    expect(file(a, b)).toBe(file(b, a));
  });
});
