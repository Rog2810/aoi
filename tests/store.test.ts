import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { ChangeBuilder } from "../src/core/changeset";
import { done, type Command } from "../src/core/command";
import { createTask } from "../src/core/commands/tasks";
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
});
