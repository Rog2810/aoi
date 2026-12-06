import { describe, expect, it } from "vitest";
import { createReminder, deleteReminder, doneReminder, undoReminder, updateReminder } from "../../src/core/commands/home";
import { minutesWorked, sessionsFinished } from "../../src/core/worked";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { at, err, ok, session, slot, task } from "./helpers";

const today = "2026-12-01"; // a Tuesday; the week (Monday start) began 2026-11-30
const closed = (day: string, minutes: number, by: "user" | "task" | "idle" = "user") => ({ closed: { at: `${day}T15:00:00.000Z`, day, minutes, by } });
describe("work done", () => {
  it("counts sessions finished today and minutes worked today, open sessions by their last save", () => {
    const s: Snapshot = {
      ...emptySnapshot(),
      tasks: [task("t")],
      sessions: [
        session("a", "t", 1, closed(today, 45)),
        session("b", "t", 2, closed("2026-11-30", 60)), // yesterday: counts for the week only
        session("c", "t", 3, { workedMinutes: 20, updatedAt: new Date(2026, 11, 1, 10).toISOString() }), // open, worked today
        session("d", "t", 4, closed(today, 0, "task")), // dropped by completing the task
      ],
    };
    expect(sessionsFinished(s, today, 1)).toBe(1);
    expect(minutesWorked(s, today, 1)).toBe(65);
    expect(minutesWorked(s, "2026-11-30", 7)).toBe(125);
  });
});

describe("reminders", () => {
  it("creates one done today, with a trimmed name", () => {
    const s = ok(emptySnapshot(), createReminder, { id: "r", title: "  Laundry ", everyDays: 7 }, at());
    expect(s.reminders[0]).toMatchObject({ title: "Laundry", lastDoneDay: today, everyDays: 7 });
    expect(err(emptySnapshot(), createReminder, { id: "r", title: " ", everyDays: 7 }).fields?.title).toBeTruthy();
  });
  it("requires how often, as whole days from 1 to 365", () => {
    for (const everyDays of [NaN, 0, 2.5, 366]) expect(err(emptySnapshot(), createReminder, { id: "r", title: "Sheets", everyDays }).fields?.everyDays).toBeTruthy();
  });
  it("Done resets the count; Undo the same day puts it back", () => {
    let s = ok(emptySnapshot(), createReminder, { id: "r", title: "Laundry", everyDays: 7 }, at("12:00", "2026-11-20"));
    s = ok(s, doneReminder, { id: "r" }, at());
    expect(s.reminders[0]).toMatchObject({ lastDoneDay: today, previousDoneDay: "2026-11-20" });
    expect(err(s, doneReminder, { id: "r" }).error).toMatch(/Already/);
    s = ok(s, undoReminder, { id: "r" }, at());
    expect(s.reminders[0].lastDoneDay).toBe("2026-11-20");
    expect(s.reminders[0].previousDoneDay).toBeUndefined();
    expect(err(s, undoReminder, { id: "r" }).error).toMatch(/nothing to undo/);
  });
  it("edits the name and interval, keeping the count", () => {
    let s = ok(emptySnapshot(), createReminder, { id: "r", title: "Laundry", everyDays: 7 }, at("12:00", "2026-11-20"));
    s = ok(s, updateReminder, { id: "r", title: " Wash sheets ", everyDays: 30 }, at());
    expect(s.reminders[0]).toMatchObject({ title: "Wash sheets", everyDays: 30, lastDoneDay: "2026-11-20" });
    expect(err(s, updateReminder, { id: "r", title: "x", everyDays: 0 }).fields?.everyDays).toBeTruthy();
    expect(err(s, updateReminder, { id: "gone", title: "x", everyDays: 3 }).error).toMatch(/no longer/);
  });
  it("deletes", () => {
    const s = ok(emptySnapshot(), createReminder, { id: "r", title: "Laundry", everyDays: 7 }, at());
    expect(ok(s, deleteReminder, { id: "r" }).reminders).toEqual([]);
  });
});
