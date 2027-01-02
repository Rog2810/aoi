import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { nextOccurrences, occursOn } from "../../src/lib/events";
import { allEvents, comingUp, filterOptions, kindOf, NO_CATEGORY, ruleText, upcoming } from "../../src/features/events/view";

const today = "2026-12-01"; // a Tuesday
const now = 15 * 60 + 15; // 15:15
const stamp = { createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1 };
const ev = (id: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, ...stamp, title: id, date: today, startMinute: 540, endMinute: 600, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
const snap = (events: CalendarEvent[], extra: Partial<Snapshot> = {}): Snapshot => ({ ...emptySnapshot(), events, ...extra });

describe("repeat end date", () => {
  const lab = ev("lab", { date: "2026-11-05", recurrence: "weekly", repeatUntil: "2026-12-10" });
  it("stops occurring after its last day (inclusive)", () => {
    expect(occursOn(lab, "2026-12-10")).toBe(true);
    expect(occursOn(lab, "2026-12-17")).toBe(false);
    expect(nextOccurrences(lab, today, 5)).toEqual(["2026-12-03", "2026-12-10"]);
  });
  it("is ignored for one-off events", () => {
    expect(occursOn(ev("x", { repeatUntil: "2026-11-01" }), today)).toBe(true);
  });
  it("shows in the rule", () => {
    expect(ruleText(lab)).toMatch(/^Every Thursday until /);
    expect(ruleText(ev("m", { date: "2026-10-22", recurrence: "monthly" }))).toBe("Monthly on the 22nd");
    expect(ruleText(ev("m", { date: "2026-10-11", recurrence: "monthly" }))).toBe("Monthly on the 11th");
  });
});

describe("upcoming", () => {
  it("groups the next 14 days by day; today's finished ones stay", () => {
    const s = snap([
      ev("standup", { date: "2026-11-16", recurrence: "daily", startMinute: 930, endMinute: 960 }),
      ev("morning", { startMinute: 540, endMinute: 600 }), // today, already over
      ev("dentist", { date: "2026-12-09" }),
      ev("far", { date: "2026-12-20" }), // past the 14 days
    ]);
    const days = upcoming(s, today, now);
    expect(days).toHaveLength(14);
    expect(days[0].items.map((o) => [o.event.id, o.ended, o.now])).toEqual([["morning", true, false], ["standup", false, false]]);
    expect(days.find((d) => d.date === "2026-12-09")!.items.map((o) => o.event.id)).toEqual(["dentist", "standup"]);
  });
  it("marks one that's going on now", () => {
    const days = upcoming(snap([ev("now", { startMinute: 900, endMinute: 960 })]), today, now);
    expect(days[0].items[0].now).toBe(true);
  });
  it("says how long until the next one today, leaving out cancelled ones", () => {
    const s = snap([ev("off", { startMinute: 930, endMinute: 960, cancelled: [today] }), ev("next", { startMinute: 960, endMinute: 990 }), ev("last", { startMinute: 1000, endMinute: 1030 })]);
    expect(upcoming(s, today, now)[0].items.map((o) => [o.event.id, o.startsIn])).toEqual([["off", undefined], ["next", 45], ["last", undefined]]);
  });
  it("treats a category that no longer exists as no category", () => {
    const cats = [{ id: "c1", ...stamp, name: "School", color: "slate" as const, order: 0 }];
    const s = snap([ev("ghost", { categoryIds: ["deleted"] }), ev("school", { categoryIds: ["c1"] })], { categories: cats });
    expect(upcoming(s, today, 0, [NO_CATEGORY])[0].items.map((o) => o.event.id)).toEqual(["ghost"]);
    expect(upcoming(s, today, 0, ["c1"])[0].items.map((o) => o.event.id)).toEqual(["school"]);
    expect(filterOptions(s).map((c) => c.id)).toEqual(["c1", NO_CATEGORY]);
  });
  it("filters by category, with None for events without one", () => {
    const s = snap([ev("school", { categoryIds: ["c1"] }), ev("bare")], { categories: [{ id: "c1", ...stamp, name: "School", color: "slate", order: 0 }] });
    expect(upcoming(s, today, 0, ["c1"])[0].items.map((o) => o.event.id)).toEqual(["school"]);
    expect(upcoming(s, today, 0, [NO_CATEGORY])[0].items.map((o) => o.event.id)).toEqual(["bare"]);
  });
});

describe("all events", () => {
  it("lists repeating, then one-off (soonest first), and past ones apart", () => {
    const s = snap([
      ev("gym", { date: "2026-11-07", recurrence: "weekly" }), // Saturdays
      ev("lecture", { date: "2026-11-03", recurrence: "weekly" }), // Tuesdays, already over today
      ev("dentist", { date: "2026-12-09" }),
      ev("study", { startMinute: 780, endMinute: 840 }), // today, over
      ev("orientation", { date: "2026-11-20" }),
      ev("term", { date: "2026-09-01", recurrence: "weekly", repeatUntil: "2026-11-24" }),
    ]);
    const all = allEvents(s, today, now);
    expect(all.repeating.map((x) => [x.event.id, x.next])).toEqual([["gym", "2026-12-05"], ["lecture", "2026-12-08"]]);
    expect(all.oneOff.map((x) => [x.event.id, x.next, x.endedToday])).toEqual([["study", null, true], ["dentist", "2026-12-09", false]]);
    expect(all.past.map((x) => x.event.id)).toEqual(["term", "orientation"]);
  });
  it("lists the times of a class under it, soonest first, and apart from the user's own events", () => {
    const meeting = (id: string, weekday: number, kind: "lecture" | "lab") => ({ id, kind, weekday, startMinute: 600, endMinute: 660 });
    const s = snap([ev("gym", { recurrence: "weekly" })], { classes: [{ id: "bio", ...stamp, name: "Biology", color: "sage", goal: 80, order: 1, semester: { season: "fall", year: 2026 }, parts: [], firstDay: "2026-11-02", lastDay: "2026-12-18", meetings: [meeting("m1", 5, "lab"), meeting("m2", 3, "lecture")] }] });
    const all = allEvents(s, today, now);
    expect(all.repeating.map((x) => x.event.id)).toEqual(["gym"]);
    expect(all.classes.map((c) => [c.name, c.times.map((x) => [kindOf(x.event, c.name), x.next])])).toEqual([["Biology", [["Lecture", "2026-12-02"], ["Lab", "2026-12-04"]]]]);
    expect(allEvents(s, "2026-12-20", now).past).toHaveLength(2);
  });
  it("gives the next few dates for the details panel", () => {
    expect(comingUp(ev("d", { recurrence: "daily" }), today, now, 3)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04"]);
  });
  it("offers None as a filter only when some event has no category", () => {
    const cats = [{ id: "c1", ...stamp, name: "School", color: "slate" as const, order: 0 }];
    expect(filterOptions(snap([ev("a", { categoryIds: ["c1"] })], { categories: cats })).map((c) => c.id)).toEqual(["c1"]);
    expect(filterOptions(snap([ev("a")], { categories: cats })).map((c) => c.id)).toEqual(["c1", NO_CATEGORY]);
  });
});
