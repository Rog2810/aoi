import { describe, expect, it } from "vitest";
import { googleEvents } from "../../src/core/googleEvents";
import type { CalendarEvent } from "../../src/core/model";

const event = (extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1", createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-21T08:30:15.123Z", rev: 3, title: "Lecture", date: "2026-12-31",
  startMinute: 545, endMinute: 1440, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});

describe("googleEvents", () => {
  it("has the event's own times, ending at midnight on the next date", () => {
    expect(googleEvents([event({ notes: "Bring a coat", place: "Hall 101" })], "America/Toronto")[0].body).toEqual({
      summary: "Lecture", description: "Bring a coat", location: "Hall 101", recurrence: [], transparency: "opaque", status: "confirmed",
      start: { dateTime: "2026-12-31T09:05:00", timeZone: "America/Toronto" }, end: { dateTime: "2027-01-01T00:00:00", timeZone: "America/Toronto" },
    });
  });
  it("repeats, and is free when other work can go alongside", () => {
    const { body } = googleEvents([event({ recurrence: "weekly", repeatUntil: "2027-01-14", overlapPolicy: "allows-parallel-work" })], "UTC")[0];
    expect(body).toMatchObject({ recurrence: ["RRULE:FREQ=WEEKLY;COUNT=3"], transparency: "transparent" });
  });
  it("gives every event its own id that Google allows, the same each time", () => {
    const ids = ["demo-e4", "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90", "x", "y"].map((id) => event({ id }));
    const out = googleEvents(ids, "UTC").map((e) => e.id);
    expect(new Set(out).size).toBe(4);
    for (const id of out) expect(id).toMatch(/^[0-9a-v]{5,}$/);
    expect(googleEvents([...ids].reverse(), "UTC").map((e) => e.id)).toEqual(out);
  });
});
