import { describe, expect, it } from "vitest";
import { makeBackup, readBackup } from "../../src/core/commands/backup";
import { allEvents, classEvents } from "../../src/core/classTimes";
import { createClass, deleteClass, updateClass, type ClassInput, type MeetingInput } from "../../src/core/commands/classes";
import { scheduleSession } from "../../src/core/commands/schedule";
import { googleEvents } from "../../src/core/googleEvents";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { eventsOn } from "../../src/features/calendar/view";
import { eventLabel, filterOptions, FROM_CLASS, NO_CATEGORY, upcoming } from "../../src/features/events/view";
import { meetingInput, meetingRows, meetingText, termDays } from "../../src/features/classes/view";
import { occursOn } from "../../src/lib/events";
import { at, err, ok, session, slot, task } from "./helpers";

const lecture: MeetingInput = { kind: "lecture", weekday: 3, startMinute: 600, endMinute: 680, place: " Hall 101 " };
const input = (extra: Partial<ClassInput> = {}): ClassInput => ({
  name: "Biology", color: "sage", parts: [{ name: "Final exam", weight: 100, count: 1, dropLowest: 0 }],
  meetings: [{ ...lecture, weekday: 1 }, lecture], firstDay: "2026-12-01", lastDay: "2026-12-16", ...extra,
});
const start = (extra: Partial<ClassInput> = {}, from: Snapshot = emptySnapshot()) => ok(from, createClass, { id: "bio", ...input(extra) });
/** The class as its form would save it again. */
const again = (s: Snapshot, extra: Partial<ClassInput> = {}) => {
  const c = s.classes[0];
  return { id: c.id, name: c.name, color: c.color, meetings: meetingRows(c.meetings).map(meetingInput), firstDay: c.firstDay, lastDay: c.lastDay, parts: [{ id: c.parts[0].id, name: "Final exam", weight: 100, count: 1, dropLowest: 0 }], ...extra };
};
/** A task's session on Wednesday December 2, 10:30 to 11:00. */
const planned = (): Snapshot => ({ ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1)], slots: [slot("a", "2026-12-02", 630, 660)] });

describe("when a class meets", () => {
  it("is saved with the class", () => {
    const c = start().classes[0];
    expect(c).toMatchObject({ firstDay: "2026-12-01", lastDay: "2026-12-16", meetings: [{ kind: "lecture", weekday: 1, place: "Hall 101" }, { weekday: 3 }] });
    expect(meetingText(c.meetings![0])).toBe("Mon 10:00–11:20");
  });
  it("shows as weekly events from the first day to the last, without saving any", () => {
    const s = start();
    expect(s.events).toEqual([]);
    const [mon, wed] = allEvents(s);
    expect([mon.title, mon.date, wed.date]).toEqual(["Biology lecture", "2026-12-07", "2026-12-02"]);
    const days = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`).filter((d) => allEvents(s).some((e) => occursOn(e, d)));
    expect(days).toEqual(["2026-12-02", "2026-12-07", "2026-12-09", "2026-12-14", "2026-12-16"]);
    expect(eventsOn(s, "2026-12-09").map((e) => e.title)).toEqual(["Biology lecture"]);
  });
  it("skips a weekday that doesn't come up between those days", () => {
    expect(allEvents(start({ firstDay: "2026-12-01", lastDay: "2026-12-02" })).map((e) => e.date)).toEqual(["2026-12-02"]);
  });
  it("keeps the same event ids when the class, the day or the time changes, so Google moves events instead of making new ones", () => {
    const s = start();
    const next = ok(s, updateClass, again(s, { name: "Cell Biology", meetings: s.classes[0].meetings!.map((m) => ({ ...m, weekday: m.weekday + 1, startMinute: 610 })) }));
    expect(googleEvents(allEvents(next), "America/Toronto").map((e) => e.id)).toEqual(googleEvents(allEvents(s), "America/Toronto").map((e) => e.id));
    expect(googleEvents(allEvents(next), "America/Toronto")[0].body).toMatchObject({ summary: "Cell Biology lecture", description: "", location: "Hall 101", start: { dateTime: "2026-12-01T10:10:00" }, recurrence: ["RRULE:FREQ=WEEKLY;COUNT=3"] });
  });
  it("goes with the class, and with its last time", () => {
    const s = start();
    expect(allEvents(ok(s, deleteClass, { id: "bio" }))).toEqual([]);
    const none = ok(s, updateClass, again(s, { meetings: [] })).classes[0];
    expect([none.meetings, none.firstDay, none.lastDay]).toEqual([undefined, undefined, undefined]);
    expect(classEvents(none)).toEqual([]);
  });
  it("is hidden along with Classes, and kept", () => {
    const s = start();
    expect(allEvents({ ...s, settings: { ...s.settings, showClasses: false } })).toEqual([]);
    expect(s.classes[0].meetings).toHaveLength(2);
  });
  it("explains what is wrong", () => {
    const fields = (i: Partial<ClassInput>) => err(emptySnapshot(), createClass, { id: "x", ...input(i) }).fields;
    const one = (m: Partial<MeetingInput>) => fields({ meetings: [{ ...lecture, ...m }] })?.meetings;
    expect(one({ weekday: NaN })).toMatch(/choose a day/);
    expect(one({ weekday: 7 })).toMatch(/choose a day/);
    expect(one({ startMinute: NaN })).toMatch(/start time/);
    expect(one({ endMinute: NaN })).toMatch(/end time/);
    expect(one({ endMinute: 600 })).toMatch(/after the start/);
    expect(one({ place: "x".repeat(61) })).toMatch(/60 characters/);
    expect(fields({ firstDay: undefined, lastDay: undefined })).toMatchObject({ firstDay: expect.any(String), lastDay: expect.any(String) });
    expect(fields({ lastDay: "2026-11-30" })).toHaveProperty("lastDay");
    expect(ok(emptySnapshot(), createClass, { id: "x", ...input({ meetings: undefined, firstDay: undefined, lastDay: undefined }) }).classes).toHaveLength(1);
  });
});

describe("class times and the timebox", () => {
  it("block sessions", () => {
    const s = { ...start(), tasks: [task("t")], sessions: [session("a", "t", 1)] };
    expect(err(s, scheduleSession, { sessionId: "a", date: "2026-12-02", startMinute: 630 }).error).toMatch(/Biology lecture/);
    expect(ok(s, scheduleSession, { sessionId: "a", date: "2026-12-02", startMinute: 680 }).slots).toHaveLength(1);
  });
  it("can't cover sessions that are already placed", () => {
    expect(err(planned(), createClass, { id: "bio", ...input() }).fields?.meetings).toMatch(/cover a session you placed on 2026-12-02/);
    expect(start({ meetings: [{ ...lecture, weekday: 1 }] }, planned()).classes).toHaveLength(1);
  });
  it("never stop another change to the class", () => {
    const s = { ...start(), ...{ tasks: planned().tasks, sessions: planned().sessions, slots: planned().slots } }; // both from different devices
    expect(ok(s, updateClass, again(s, { name: "Cell Biology" })).classes[0].name).toBe("Cell Biology");
    expect(err(s, updateClass, again(s, { lastDay: "2026-12-18" })).fields?.meetings).toMatch(/Move it first/);
  });
});

describe("class times elsewhere", () => {
  it("are on the Events page, under a filter of their own", () => {
    const s = start();
    expect(upcoming(s, "2026-12-01", 0).flatMap((d) => d.items)).toHaveLength(4);
    expect(filterOptions(s).map((o) => o.id)).toEqual([FROM_CLASS]);
    expect(upcoming(s, "2026-12-01", 0, [FROM_CLASS]).flatMap((d) => d.items)).toHaveLength(4);
    expect(upcoming(s, "2026-12-01", 0, [NO_CATEGORY]).flatMap((d) => d.items)).toHaveLength(0);
    expect(eventLabel(allEvents(s)[0], s)).toBe("Class");
  });
  it("start a new class off with the first and last day of the same semester", () => {
    const s = start({ semester: { season: "fall", year: 2026 } });
    expect(termDays(s, "2026-fall")).toEqual({ firstDay: "2026-12-01", lastDay: "2026-12-16" });
    expect(termDays(s, "2027-winter")).toEqual({ firstDay: "", lastDay: "" });
    expect(termDays(s, "")).toEqual({ firstDay: "", lastDay: "" });
  });
  it("survive a backup, and a damaged one is refused", () => {
    const file = makeBackup(start(), at());
    const back = readBackup(file);
    expect(back.ok && back.backup.snap.classes[0].meetings).toEqual(start().classes[0].meetings);
    expect(readBackup(file.replace('"lecture"', '"party"')).ok).toBe(false);
  });
});
