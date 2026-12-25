import "fake-indexeddb/auto";
import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { ChangeBuilder } from "../src/core/changeset";
import { done, type Command } from "../src/core/command";
import { createClass } from "../src/core/commands/classes";
import { resizeSession, scheduleSession } from "../src/core/commands/schedule";
import { createTask } from "../src/core/commands/tasks";
import { minutesWorked } from "../src/core/worked";
import { AoiStore, readSnapshot, run } from "../src/store/db";

let db: AoiStore;
beforeEach(async () => {
  db = new AoiStore(`aoi-test-${Math.random()}`);
  await db.open();
});

const stamp = { createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", rev: 1 };

describe("store", () => {
  it("runs a command and saves all of its changes", async () => {
    const r = await run(db, createTask, { title: "Lab", dueDate: "2026-12-10", estimateMinutes: 90, preferredSessionMinutes: 45, categoryIds: [], tagIds: [] });
    expect(r.ok).toBe(true);
    const s = await readSnapshot(db);
    expect(s.tasks).toHaveLength(1);
    expect(s.sessions).toHaveLength(2);
  });

  it("saves nothing when a command fails", async () => {
    const r = await run(db, createTask, { title: "", dueDate: "", estimateMinutes: 0, categoryIds: [], tagIds: [] });
    expect(r.ok).toBe(false);
    expect((await readSnapshot(db)).tasks).toHaveLength(0);
  });

  it("saves nothing at all when one write breaks a rule (one slot per session)", async () => {
    const twoSlots: Command<void> = () =>
      done(
        new ChangeBuilder()
          .put("tasks", { id: "t", ...stamp, title: "t", dueDate: "2026-12-10", categoryIds: [], tagIds: [] })
          .put("slots", { id: "a", ...stamp, sessionId: "s", date: "2026-12-01", startMinute: 60, endMinute: 90 })
          .put("slots", { id: "b", ...stamp, sessionId: "s", date: "2026-12-01", startMinute: 120, endMinute: 150 }),
      );
    await expect(run(db, twoSlots, undefined)).rejects.toThrow();
    const s = await readSnapshot(db);
    expect(s.tasks).toHaveLength(0);
    expect(s.slots).toHaveLength(0);
  });

  it("fills in default settings, timer and queue", async () => {
    const s = await readSnapshot(db);
    expect(s.settings.dayEndMinute).toBe(240);
    expect(s.timer.sessionId).toBeNull();
    expect(s.queue.skipped).toEqual([]);
  });

  it("sessions saved before minutes were kept per day stay on their day when edited later", async () => {
    const worked = new Date(2026, 11, 1, 15).toISOString();
    await db.tasks.put({ id: "t", ...stamp, title: "Lab", dueDate: "2026-12-10", categoryIds: [], tagIds: [] });
    await db.sessions.put({ id: "s", ...stamp, updatedAt: worked, ownerType: "task", ownerId: "t", seq: 1, plannedMinutes: 60, workedMinutes: 20 });
    const now = new Date(2026, 11, 2, 9);
    expect((await run(db, scheduleSession, { sessionId: "s", date: "2026-12-02", startMinute: 600 }, now)).ok).toBe(true);
    expect((await run(db, resizeSession, { sessionId: "s", startMinute: 600, endMinute: 690 }, now)).ok).toBe(true); // saves the session itself
    expect((await db.sessions.get("s"))!.workedByDay).toEqual({ "2026-12-01": 20 });
    expect(minutesWorked(await readSnapshot(db), "2026-12-02", 1)).toBe(0);
  });

  it("opens data saved before layouts existed, with everything still there", async () => {
    const name = `aoi-old-${Math.random()}`;
    const old = new Dexie(name);
    old.version(1).stores({ tasks: "id, parentId, projectId", sessions: "id, ownerId", slots: "id, &sessionId, date", events: "id, date", projects: "id", reminders: "id", missed: "id, date", meta: "id" });
    old.version(2).stores({ categories: "id", tags: "id", taskTypes: "id" });
    await old.table("tasks").put({ id: "t", ...stamp, title: "Lab", dueDate: "2026-12-10", categoryIds: [], tagIds: [] });
    await old.table("meta").put({ id: "settings", dayEndMinute: 120, weekStart: 0, theme: "quiet", mode: "dark", sound: false });
    old.close();

    const s = await readSnapshot(new AoiStore(name));
    expect(s.tasks.map((t) => t.title)).toEqual(["Lab"]);
    expect(s.settings).toMatchObject({ dayEndMinute: 120, theme: "quiet", layoutId: null });
    expect(s.layouts).toEqual([]);
  });

  it("opens data saved before classes existed, and can save a class next to it", async () => {
    const name = `aoi-old-${Math.random()}`;
    const old = new Dexie(name);
    old.version(1).stores({ tasks: "id, parentId, projectId", sessions: "id, ownerId", slots: "id, &sessionId, date", events: "id, date", projects: "id", reminders: "id", missed: "id, date", meta: "id" });
    old.version(2).stores({ categories: "id", tags: "id", taskTypes: "id" });
    old.version(3).stores({ layouts: "id" });
    await old.table("tasks").put({ id: "t", ...stamp, title: "Lab", dueDate: "2026-12-10", categoryIds: [], tagIds: [] });
    await old.table("layouts").put({ id: "l", ...stamp, name: "Focus", order: 1, widgets: [] });
    await old.table("meta").put({ id: "settings", dayEndMinute: 120, weekStart: 0, theme: "quiet", mode: "dark", sound: false, layoutId: "l" });
    old.close();

    const store = new AoiStore(name);
    const r = await run(store, createClass, { id: "c", name: "Cell Biology", color: "sage", parts: [{ name: "Labs", weight: 100, count: 2, dropLowest: 0 }] });
    expect(r.ok).toBe(true);
    const s = await readSnapshot(store);
    expect(s.tasks.map((t) => t.title)).toEqual(["Lab"]);
    expect(s.layouts.map((l) => l.name)).toEqual(["Focus"]);
    expect(s.settings).toMatchObject({ dayEndMinute: 120, theme: "quiet", layoutId: "l", showClasses: true });
    expect(s.assignments.map((a) => a.title)).toEqual(["Lab 1", "Lab 2"]);
  });
});
