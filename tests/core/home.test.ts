import { describe, expect, it } from "vitest";
import { claimMission, createReminder, deleteReminder, doneReminder, undoReminder, updateReminder } from "../../src/core/commands/home";
import { claimIsCurrent, minutesWorked, missions } from "../../src/core/missions";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { at, err, ok, session, slot, task } from "./helpers";

const today = "2026-12-01"; // a Tuesday; the week (Monday start) began 2026-11-30
const closed = (day: string, minutes: number, by: "user" | "task" | "idle" = "user") => ({ closed: { at: `${day}T15:00:00.000Z`, day, minutes, by } });
const find = (s: Snapshot, id: string) => missions(s, today).find((m) => m.id === id)!;

describe("mission progress", () => {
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
    expect(find(s, "daily-session").have).toBe(1);
    expect(minutesWorked(s, today, 1)).toBe(65);
    expect(find(s, "daily-minutes")).toMatchObject({ have: 65, need: 120, claimable: false });
    expect(minutesWorked(s, "2026-11-30", 7)).toBe(125);
  });
  it("plan-for-tomorrow counts slots on tomorrow's date", () => {
    const s: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1)], slots: [slot("a", "2026-12-02", 600, 630)] };
    expect(find(s, "daily-plan")).toMatchObject({ have: 1, claimable: true });
  });
  it("weekly: a subtask done before its due date, and an overdue task cleared", () => {
    const done = (day: string) => ({ closed: { at: `${day}T15:00:00.000Z`, day, kind: "completed" as const } });
    const s: Snapshot = {
      ...emptySnapshot(),
      tasks: [task("p"), task("sub", { parentId: "p", dueDate: "2026-12-05", ...done(today) }), task("late", { dueDate: "2026-11-28", ...done("2026-11-30") })],
    };
    expect(find(s, "weekly-subtask").claimable).toBe(true);
    expect(find(s, "weekly-overdue").claimable).toBe(true);
    expect(find(s, "daily-task").have).toBe(1);
  });
  it("progress never shows more than the goal", () => {
    const s: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1, closed(today, 300))] };
    expect(find(s, "daily-minutes")).toMatchObject({ have: 120, claimable: true });
  });
});

describe("claiming missions", () => {
  const reached: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1, closed(today, 30))] };
  it("claims a reached mission once", () => {
    const key = find(reached, "daily-session").key;
    expect(key).toBe("daily-session@2026-12-01");
    const s = ok(reached, claimMission, { key }, at());
    expect(find(s, "daily-session")).toMatchObject({ claimed: true, claimable: false });
    expect(err(s, claimMission, { key }).error).toMatch(/already/);
  });
  it("refuses a mission not reached yet, or from another day", () => {
    expect(err(reached, claimMission, { key: "daily-plan@2026-12-01" }).error).toMatch(/isn't reached/);
    expect(err(reached, claimMission, { key: "daily-session@2026-11-30" }).error).toMatch(/no longer/);
  });
  it("drops claims from past periods when claiming", () => {
    const old = { ...reached, missions: { id: "missions" as const, claimed: ["daily-session@2026-11-29", "weekly-hours@2026-11-30"] } };
    const s = ok(old, claimMission, { key: "daily-session@2026-12-01" }, at());
    expect(s.missions.claimed).toEqual(["weekly-hours@2026-11-30", "daily-session@2026-12-01"]);
  });
  it("claimIsCurrent knows today and this week", () => {
    expect(claimIsCurrent("x@2026-12-01", today, 1)).toBe(true);
    expect(claimIsCurrent("x@2026-11-30", today, 1)).toBe(true);
    expect(claimIsCurrent("x@2026-11-29", today, 0)).toBe(true); // Sunday start
    expect(claimIsCurrent("x@2026-11-23", today, 1)).toBe(false);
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
