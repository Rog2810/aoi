import { describe, expect, it } from "vitest";
import type { CalendarEvent, TimeboxEntry } from "../src/domain/types";
import { buildEvent, emptyEventInput, eventConflicts, validateEvent } from "../src/lib/eventForm";
import { groupByCategory, listEvents, type EventFilters } from "../src/lib/eventList";
import { nextOccurrence } from "../src/lib/events";

const stamp = "2026-11-01T00:00:00.000Z";
const TODAY = "2026-11-29"; // a Sunday
const ev = (id: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title: id, date: "2026-12-05", startMinute: 600, endMinute: 660, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], createdAt: stamp, updatedAt: stamp, revision: 1, ...extra });
const entry = (date: string, start: number, end: number): TimeboxEntry => ({ id: `${date}-${start}`, date, startMinute: start, endMinute: end, sourceType: "session", sourceId: "s", manual: true, createdAt: stamp, updatedAt: stamp });
const all: EventFilters = { category: "all", recurrence: "all", showPast: false };
const titles = (l: { event: CalendarEvent }[]) => l.map((x) => x.event.title);

describe("nextOccurrence", () => {
  it("handles one-off events", () => {
    expect(nextOccurrence(ev("a", { date: "2026-12-05" }), TODAY)).toBe("2026-12-05");
    expect(nextOccurrence(ev("a", { date: TODAY }), TODAY)).toBe(TODAY);
    expect(nextOccurrence(ev("a", { date: "2026-11-01" }), TODAY)).toBeNull();
  });
  it("handles daily and weekly repeats", () => {
    expect(nextOccurrence(ev("a", { date: "2026-10-01", recurrence: "daily" }), TODAY)).toBe(TODAY);
    expect(nextOccurrence(ev("a", { date: "2026-12-10", recurrence: "daily" }), TODAY)).toBe("2026-12-10");
    expect(nextOccurrence(ev("a", { date: "2026-11-02", recurrence: "weekly" }), TODAY)).toBe("2026-11-30");
  });
  it("skips months that lack the day for monthly repeats", () => {
    expect(nextOccurrence(ev("a", { date: "2026-10-31", recurrence: "monthly" }), TODAY)).toBe("2026-12-31");
    expect(nextOccurrence(ev("a", { date: "2026-11-15", recurrence: "monthly" }), TODAY)).toBe("2026-12-15");
  });
});

describe("listEvents", () => {
  const events = [
    ev("Dentist", { date: "2026-12-05", startMinute: 600, categoryIds: ["school"] }),
    ev("Lecture", { date: "2026-11-02", recurrence: "weekly", startMinute: 540, categoryIds: ["school"] }),
    ev("Old", { date: "2026-11-01" }),
    ev("Standup", { date: "2026-10-01", recurrence: "daily", startMinute: 930 }),
  ];
  it("lists upcoming events soonest first and hides past ones by default", () => {
    expect(titles(listEvents(events, TODAY, all, "date"))).toEqual(["Standup", "Lecture", "Dentist"]);
  });
  it("can show past events after the upcoming ones", () => {
    expect(titles(listEvents(events, TODAY, { ...all, showPast: true }, "date"))).toEqual(["Standup", "Lecture", "Dentist", "Old"]);
  });
  it("filters by category (including none) and by repeat type", () => {
    expect(titles(listEvents(events, TODAY, { ...all, category: "school" }, "date"))).toEqual(["Lecture", "Dentist"]);
    expect(titles(listEvents(events, TODAY, { ...all, category: "none" }, "date"))).toEqual(["Standup"]);
    expect(titles(listEvents(events, TODAY, { ...all, recurrence: "weekly" }, "date"))).toEqual(["Lecture"]);
  });
  it("sorts by time of day and by title", () => {
    expect(titles(listEvents(events, TODAY, all, "time"))).toEqual(["Lecture", "Dentist", "Standup"]);
    expect(titles(listEvents(events, TODAY, all, "title"))).toEqual(["Dentist", "Lecture", "Standup"]);
  });
});

describe("groupByCategory", () => {
  it("uses the first category and puts the rest under No category", () => {
    const list = listEvents([ev("A", { categoryIds: ["school", "personal"] }), ev("B"), ev("C", { categoryIds: ["personal"] })], TODAY, all, "title");
    const groups = groupByCategory(list, [{ id: "school", name: "School" }, { id: "personal", name: "Personal" }]);
    expect(groups.map((g) => [g.name, titles(g.items)])).toEqual([["School", ["A"]], ["Personal", ["C"]], ["No category", ["B"]]]);
  });
});

describe("validateEvent / buildEvent", () => {
  const input = (extra = {}) => ({ ...emptyEventInput("2026-12-01"), title: "Study", ...extra });
  it("accepts a valid event", () => expect(validateEvent(input())).toEqual({}));
  it("flags a missing title, bad times and too many categories or tags", () => {
    const e = validateEvent(input({ title: " ", start: "10:00", end: "09:00", categoryIds: ["a", "b", "c"], tagIds: ["a", "b", "c", "d"] }));
    expect(Object.keys(e).sort()).toEqual(["categories", "end", "tags", "title"]);
    expect(validateEvent(input({ start: "", end: "x" }))).toMatchObject({ start: expect.any(String), end: expect.any(String) });
  });
  it("builds a new event in minutes from midnight and keeps identity when editing", () => {
    const made = buildEvent(input({ start: "09:05", end: "10:30", description: " notes " }), new Date(2026, 10, 29));
    expect(made).toMatchObject({ title: "Study", startMinute: 545, endMinute: 630, description: "notes", revision: 1 });
    const edited = buildEvent(input({ title: "Study hard", description: "" }), new Date(2026, 10, 30), made);
    expect(edited).toMatchObject({ id: made.id, createdAt: made.createdAt, revision: 2, description: undefined });
  });
});

describe("eventConflicts", () => {
  const daily = ev("d", { date: "2026-12-01", recurrence: "daily", startMinute: 540, endMinute: 600 });
  it("finds sessions an exclusive event would overlap, earliest first, but not touching edges", () => {
    const entries = [entry("2026-12-03", 570, 615), entry("2026-12-02", 540, 585), entry("2026-12-02", 600, 645)];
    expect(eventConflicts(daily, entries, TODAY).map((e) => e.date)).toEqual(["2026-12-02", "2026-12-03"]);
  });
  it("ignores earlier entries, days the event does not happen, and events that allow parallel work", () => {
    expect(eventConflicts(daily, [entry("2026-11-20", 540, 600)], TODAY)).toEqual([]);
    expect(eventConflicts(ev("w", { date: "2026-12-07", recurrence: "weekly", startMinute: 540, endMinute: 600 }), [entry("2026-12-08", 540, 600)], TODAY)).toEqual([]);
    expect(eventConflicts({ ...daily, overlapPolicy: "allows-parallel-work" }, [entry("2026-12-02", 540, 600)], TODAY)).toEqual([]);
  });
});
