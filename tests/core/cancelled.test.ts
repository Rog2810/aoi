import { describe, expect, it } from "vitest";
import { makeBackup, readBackup } from "../../src/core/commands/backup";
import { calendarFile } from "../../src/core/calendarFile";
import { allEvents } from "../../src/core/classTimes";
import { createClass, updateClass } from "../../src/core/commands/classes";
import { saveEvent, setCancelled } from "../../src/core/commands/events";
import { scheduleSession } from "../../src/core/commands/schedule";
import { googleEvents } from "../../src/core/googleEvents";
import type { CalendarEvent } from "../../src/core/model";
import { applyToSnapshot, emptySnapshot, toRecords, type Snapshot } from "../../src/core/snapshot";
import { changesSince, mergeIncoming, shared } from "../../src/core/sync";
import { dayDetail, monthCounts } from "../../src/features/calendar/view";
import { allEvents as listed, calledOff, comingUp, panelDates, upcoming } from "../../src/features/events/view";
import { eventsInDay } from "../../src/features/timebox/view";
import { earlierDates, nextOccurrences } from "../../src/lib/events";
import { at, err, ok, session, task } from "./helpers";

const today = "2026-12-01"; // a Tuesday
const ev = (extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "gym", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1, title: "Gym", date: "2026-11-24",
  startMinute: 600, endMinute: 660, recurrence: "weekly", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
const withEvent = (extra: Partial<CalendarEvent> = {}): Snapshot => ({ ...emptySnapshot(), events: [ev(extra)], tasks: [task("t")], sessions: [session("a", "t", 1)] });
const cancel = (s: Snapshot, date: string, id = "gym", cancelled = true, now = at()) => ok(s, setCancelled, { id, date, cancelled }, now);
const withClass = () => ok(emptySnapshot(), createClass, {
  id: "bio", name: "Biology", color: "sage", parts: [], firstDay: "2026-11-24", lastDay: "2026-12-16",
  meetings: [{ kind: "lecture", weekday: 3, startMinute: 600, endMinute: 680 }, { kind: "lab", weekday: 3, startMinute: 800, endMinute: 900 }],
});

describe("cancelling one day of an event", () => {
  it("works for a past and a coming day, and can be undone", () => {
    const s = cancel(cancel(withEvent(), "2026-12-08"), "2026-11-24");
    expect(s.events[0].cancelled).toEqual(["2026-11-24", "2026-12-08"]);
    expect(nextOccurrences(s.events[0], "2026-11-20", 2)).toEqual(["2026-12-01", "2026-12-15"]);
    const back = cancel(cancel(s, "2026-12-08", "gym", false), "2026-11-24", "gym", false);
    expect(back.events[0].cancelled).toBeUndefined();
  });
  it("refuses a day the event isn't on, and changes nothing when it is cancelled already", () => {
    expect(err(withEvent(), setCancelled, { id: "gym", date: "2026-12-09", cancelled: true }).error).toMatch(/isn’t on that day/);
    expect(err(withEvent(), setCancelled, { id: "nope", date: today, cancelled: true }).error).toMatch(/no longer exists/);
    const s = cancel(withEvent(), today);
    expect(cancel(s, today).events[0].rev).toBe(s.events[0].rev);
  });
  it("frees the time, and can't be undone once a session is there", () => {
    const place = { sessionId: "a", date: "2026-12-08", startMinute: 600 };
    expect(err(withEvent(), scheduleSession, place).error).toMatch(/Gym/);
    const s = ok(cancel(withEvent(), "2026-12-08"), scheduleSession, place);
    expect(err(s, setCancelled, { id: "gym", date: "2026-12-08", cancelled: false }).error).toMatch(/You placed a session at that time/);
    const { id, createdAt: _c, updatedAt: _u, rev: _r, cancelled: _x, ...form } = s.events[0];
    expect(ok(s, saveEvent, { id, ...form, title: "Swim" }).events[0]).toMatchObject({ title: "Swim", cancelled: ["2026-12-08"] });
  });
  it("lets a one-off event be moved to another day", () => {
    const s = cancel(withEvent({ recurrence: "never", date: "2026-12-08" }), "2026-12-08");
    expect(nextOccurrences({ ...s.events[0], date: "2026-12-10" }, today, 1)).toEqual(["2026-12-10"]);
  });
});

describe("cancelling a class", () => {
  it("cancels only that lecture, and survives an edit of the class", () => {
    const made = withClass();
    const [lecture, lab] = allEvents(made);
    const s = cancel(made, "2026-12-02", lecture.id);
    expect(s.classes[0].cancelled).toEqual([{ meetingId: lecture.fromClass!.meetingId, date: "2026-12-02" }]);
    expect(eventsInDay(s, "2026-12-02").map((e) => e.eventId)).toEqual([lab.id]);
    const c = s.classes[0];
    const edit = { id: "bio", name: "Bio", color: c.color, parts: [], firstDay: c.firstDay, lastDay: c.lastDay };
    expect(ok(s, updateClass, { ...edit, meetings: c.meetings }).classes[0].cancelled).toHaveLength(1);
    expect(ok(s, updateClass, { ...edit, meetings: [c.meetings![1]] }).classes[0].cancelled).toBeUndefined();
    expect(cancel(s, "2026-12-02", lecture.id, false).classes[0].cancelled).toBeUndefined();
  });
});

describe("where a cancelled day shows", () => {
  it("is crossed out", () => {
    const s = cancel(withEvent(), "2026-12-08");
    const up = upcoming(s, today, 0);
    expect(up.map((d) => [d.date, d.items[0].cancelled])).toEqual([[today, false], ["2026-12-08", true]]);
    expect(up.flatMap((d) => d.items).filter((o) => !o.cancelled)).toHaveLength(1);
    expect(monthCounts(s, "2026-12").events).toBe(4);
    const d = dayDetail(s, "2026-12-08", today);
    expect([d.events.length, d.cancelled.length]).toEqual([0, 1]);
  });
  it("is listed in the details with the days around it", () => {
    const s = cancel(withEvent({ date: "2026-11-10" }), "2026-12-08");
    expect(comingUp(s.events[0], today, 0, 2)).toEqual([today, "2026-12-15"]);
    expect(panelDates(s.events[0], today, 2, 2)).toEqual({ dates: ["2026-11-17", "2026-11-24", today, "2026-12-08"], more: { earlier: true, later: true } });
    expect(earlierDates(ev({ repeatUntil: "2026-11-24" }), "2027-06-01", 5)).toEqual(["2026-11-24"]);
  });
  it("keeps a cancelled one-off event among the current ones until its day is over", () => {
    const s = cancel(withEvent({ recurrence: "never", date: "2026-12-08" }), "2026-12-08");
    expect(listed(s, today, 0).oneOff[0]).toMatchObject({ next: null, cancelled: "2026-12-08" });
    expect(listed(s, "2026-12-09", 0).past[0]).toMatchObject({ cancelled: "2026-12-08" });
    expect(calledOff(ev(), today)).toBeNull();
  });
});

describe("cancelled days elsewhere", () => {
  const tz = "America/Toronto";
  it("are left out of Google Calendar and the calendar link", () => {
    const s = cancel(withEvent({ repeatUntil: "2026-12-15" }), "2026-12-08");
    const skip = "EXDATE;TZID=America/Toronto:20261208T100000";
    expect(googleEvents(s.events, tz)[0].body.recurrence).toEqual(["RRULE:FREQ=WEEKLY;COUNT=4", skip]);
    expect(calendarFile(s.events, tz)).toContain(`\r\n${skip}\r\n`);
    const monthly = ev({ date: "2026-10-31", recurrence: "monthly", repeatUntil: "2027-01-31", cancelled: ["2026-12-31"] });
    expect(googleEvents([monthly], tz)[0].body.recurrence).toEqual(["RRULE:FREQ=MONTHLY;COUNT=3", "EXDATE;TZID=America/Toronto:20261231T100000"]);
  });
  it("take a one-off event, or one with no days left, out altogether", () => {
    for (const e of [ev({ recurrence: "never", cancelled: ["2026-11-24"] }), ev({ repeatUntil: "2026-12-01", cancelled: ["2026-11-24", "2026-12-01"] })]) {
      expect(googleEvents([e], tz)).toEqual([]);
      expect(calendarFile([e], tz)).not.toContain("VEVENT");
    }
  });
  it("survive a backup, and a damaged one is refused", () => {
    const made = withClass();
    const s = cancel(cancel({ ...made, events: [ev()] }, "2026-12-08"), "2026-12-02", allEvents(made)[0].id);
    const file = makeBackup(s, at());
    const back = readBackup(file);
    expect(back.ok && [back.backup.snap.events[0].cancelled, back.backup.snap.classes[0].cancelled]).toEqual([s.events[0].cancelled, s.classes[0].cancelled]);
    expect(readBackup(file.replace('"2026-12-08"', '"soon"')).ok).toBe(false);
  });
  it("from two devices are all kept, and a restored one stays restored", () => {
    const base = cancel(withEvent(), "2026-12-15");
    const mine = cancel(base, "2026-12-08", "gym", true, at("13:00"));
    const theirs = cancel(cancel(base, "2026-12-15", "gym", false, at("14:00")), "2026-12-22", "gym", true, at("14:00"));
    const receive = (here: Snapshot, other: Snapshot) => {
      const b = shared(toRecords(base));
      return applyToSnapshot(here, mergeIncoming(toRecords(here), b, changesSince(b, shared(toRecords(other))), at("15:00")).changes).events[0].cancelled;
    };
    expect(receive(mine, theirs)).toEqual(["2026-12-08", "2026-12-22"]);
    expect(receive(theirs, mine)).toEqual(["2026-12-08", "2026-12-22"]);
  });
});
