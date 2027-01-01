import { describe, expect, it } from "vitest";
import { makeBackup, readBackup } from "../../src/core/commands/backup";
import { allEvents } from "../../src/core/classTimes";
import { createClass, updateClass } from "../../src/core/commands/classes";
import { saveEvent, setAttendance, setCancelled } from "../../src/core/commands/events";
import type { Arrival, CalendarEvent } from "../../src/core/model";
import { applyToSnapshot, emptySnapshot, toRecords, type Snapshot } from "../../src/core/snapshot";
import { changesSince, mergeIncoming, shared } from "../../src/core/sync";
import { arrivalOn, attendanceShares, canMark } from "../../src/features/events/view";
import { at, err, ok } from "./helpers";

const today = "2026-12-01"; // a Tuesday
const gym: CalendarEvent = {
  id: "gym", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1, title: "Gym", date: "2026-11-10",
  startMinute: 600, endMinute: 660, recurrence: "weekly", overlapPolicy: "exclusive", categoryIds: [], tagIds: [],
};
const start = (): Snapshot => ({ ...emptySnapshot(), events: [gym] });
const mark = (s: Snapshot, date: string, how: Arrival | null, id = "gym", now = at()) => ok(s, setAttendance, { id, date, how }, now);
const withClass = () => ok(emptySnapshot(), createClass, {
  id: "bio", name: "Biology", color: "sage", parts: [], firstDay: "2026-11-10", lastDay: "2026-12-16",
  meetings: [{ kind: "lecture", weekday: 2, startMinute: 600, endMinute: 680 }, { kind: "lab", weekday: 2, startMinute: 800, endMinute: 900 }],
});

describe("marking a day early, late or missed", () => {
  it("keeps one mark a day, which can be changed and taken away", () => {
    const s = mark(mark(mark(start(), today, "early"), "2026-11-10", "missed"), today, "late");
    expect(s.events[0].attendance).toEqual([{ date: "2026-11-10", how: "missed" }, { date: today, how: "late" }]);
    expect(arrivalOn(s.events[0], today)).toBe("late");
    expect(mark(s, today, "late").events[0].rev).toBe(s.events[0].rev);
    expect(mark(mark(s, today, null), "2026-11-10", null).events[0].attendance).toBeUndefined();
  });
  it("refuses days to come, other days and cancelled ones", () => {
    const refused = (s: Snapshot, date: string) => err(s, setAttendance, { id: "gym", date, how: "late" }).error;
    expect(refused(start(), "2026-12-08")).toMatch(/hasn’t come/);
    expect(refused(start(), "2026-11-11")).toMatch(/isn’t on that day/);
    expect(refused(ok(start(), setCancelled, { id: "gym", date: today, cancelled: true }), today)).toMatch(/was cancelled/);
  });
  it("reaches past midnight, while it is still today for the user", () => {
    expect([canMark("2026-12-02", today, 1439), canMark("2026-12-02", today, 1470)]).toEqual([false, true]);
    const s = { ...emptySnapshot(), events: [{ ...gym, date: "2026-12-02", startMinute: 15, endMinute: 60 }] };
    expect(mark(s, "2026-12-02", "early", "gym", at("00:30", "2026-12-02")).events[0].attendance).toHaveLength(1);
  });
  it("stays when the event is edited", () => {
    const { id, createdAt: _c, updatedAt: _u, rev: _r, ...form } = gym;
    expect(ok(mark(start(), today, "early"), saveEvent, { id, ...form, title: "Swim" }).events[0]).toMatchObject({ title: "Swim", attendance: [{ date: today, how: "early" }] });
  });
  it("marks only that time of a class, and survives an edit of the class", () => {
    const made = withClass();
    const [lecture, lab] = allEvents(made);
    const s = mark(mark(made, today, "late", lecture.id), today, "missed", lab.id);
    expect(allEvents(s).map((e) => e.attendance)).toEqual([[{ date: today, how: "late" }], [{ date: today, how: "missed" }]]);
    const c = s.classes[0];
    const edit = { id: "bio", name: "Bio", color: c.color, parts: [], firstDay: c.firstDay, lastDay: c.lastDay };
    expect(ok(s, updateClass, { ...edit, meetings: c.meetings }).classes[0].attendance).toHaveLength(2);
    expect(ok(s, updateClass, { ...edit, meetings: [c.meetings![1]] }).classes[0].attendance).toEqual([{ meetingId: lab.fromClass!.meetingId, date: today, how: "missed" }]);
  });
});

describe("how often", () => {
  it("is counted out of the marked days, without cancelled ones", () => {
    expect(attendanceShares(gym)).toBeNull();
    const s = mark(mark(mark(mark(start(), "2026-11-10", "early"), "2026-11-17", "early"), "2026-11-24", "late"), today, "missed");
    expect(attendanceShares(s.events[0])).toEqual({ total: 4, shares: [{ how: "early", count: 2, percent: 50 }, { how: "late", count: 1, percent: 25 }, { how: "missed", count: 1, percent: 25 }] });
    const off = ok(s, setCancelled, { id: "gym", date: today, cancelled: true });
    expect(attendanceShares(off.events[0])?.total).toBe(3);
    expect(attendanceShares(ok(off, setCancelled, { id: "gym", date: today, cancelled: false }).events[0])?.total).toBe(4);
  });
});

describe("marks elsewhere", () => {
  it("survive a backup, and a damaged one is refused", () => {
    const made = withClass();
    const s = mark(mark({ ...made, events: [gym] }, today, "late"), today, "missed", allEvents(made)[0].id);
    const file = makeBackup(s, at());
    const back = readBackup(file);
    expect(back.ok && [back.backup.snap.events[0].attendance, back.backup.snap.classes[0].attendance]).toEqual([s.events[0].attendance, s.classes[0].attendance]);
    expect(readBackup(file.replace('"late"', '"asleep"')).ok).toBe(false);
  });
  it("from two devices are all kept, and the later one counts for the same day", () => {
    const base = mark(mark(start(), "2026-11-10", "early"), "2026-11-17", "early");
    const mine = mark(mark(mark(base, "2026-11-24", "late", "gym", at("13:00")), today, "early", "gym", at("13:00")), "2026-11-10", "missed", "gym", at("13:00"));
    const theirs = mark(mark(base, today, "late", "gym", at("14:00")), "2026-11-17", null, "gym", at("14:00"));
    const receive = (here: Snapshot, other: Snapshot) => {
      const b = shared(toRecords(base));
      return applyToSnapshot(here, mergeIncoming(toRecords(here), b, changesSince(b, shared(toRecords(other))), at("15:00")).changes).events[0].attendance;
    };
    const all = [{ date: "2026-11-10", how: "missed" }, { date: "2026-11-24", how: "late" }, { date: today, how: "late" }];
    expect(receive(mine, theirs)).toEqual(all);
    expect(receive(theirs, mine)).toEqual(all);
  });
});
