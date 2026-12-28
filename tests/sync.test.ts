import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { clearAllData, loadDemoData } from "../src/core/commands/data";
import { createTask as create, deleteTask } from "../src/core/commands/tasks";
import type { Command } from "../src/core/command";
import { shared, canonical, type Change } from "../src/core/sync";
import { AoiStore, readRecords, readSnapshot, run } from "../src/store/db";
import { forgetSync, SyncProblem, syncOnce, type Remote } from "../src/store/sync";

const createTask: Command<string> = (ctx, title) => create(ctx, { title, dueDate: "2030-12-10", estimateMinutes: 60, categoryIds: [], tagIds: [] });

/** The synced copy, in memory, with the same rules as supabase/sync.sql. */
class Copy implements Remote {
  version = 0;
  records = new Map<string, { record: Change["record"]; version: number }>();
  beforePush?: () => Promise<void>;
  async pull(since: number) {
    return { version: this.version, changes: [...this.records].filter(([, r]) => r.version > since).map(([key, r]) => ({ key, record: structuredClone(r.record) })) };
  }
  async push(since: number, changes: Change[]) {
    const wait = this.beforePush;
    this.beforePush = undefined;
    await wait?.();
    if (since !== this.version) return null;
    this.version++;
    for (const c of changes) this.records.set(c.key, { record: JSON.parse(JSON.stringify(c.record)), version: this.version });
    return this.version;
  }
}
const device = async () => {
  const db = new AoiStore(`aoi-sync-${Math.random()}`);
  await db.open();
  return db;
};
const contents = async (db: AoiStore) => [...shared(await readRecords(db))].map(([k, r]) => k + canonical(r)).sort();
const titles = async (db: AoiStore) => (await readSnapshot(db)).tasks.map((t) => t.title).sort();

describe("syncing two devices", () => {
  it("copies everything to an empty device, and later changes both ways", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, loadDemoData, undefined);
    await syncOnce(a, copy);
    await syncOnce(b, copy);
    expect(await contents(b)).toEqual(await contents(a));

    await run(a, createTask, "From A");
    await run(b, createTask, "From B");
    await run(b, deleteTask, { taskId: "demo-t7" });
    for (const db of [a, b, a]) await syncOnce(db, copy);
    expect(await contents(b)).toEqual(await contents(a));
    expect(await titles(a)).toEqual(expect.arrayContaining(["From A", "From B"]));
    expect(await titles(a)).not.toContain("Renew library books");
  });

  it("sends nothing when nothing changed", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, loadDemoData, undefined);
    for (const db of [a, b, a, b]) await syncOnce(db, copy);
    expect(copy.version).toBe(1);
  });

  it("combines two devices that both had data before the first sync", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, createTask, "From A");
    await run(b, createTask, "From B");
    for (const db of [a, b, a]) await syncOnce(db, copy);
    expect(await titles(a)).toEqual(["From A", "From B"]);
    expect(await contents(b)).toEqual(await contents(a));
  });

  it("fetches again when another device was first, and keeps what is added while sending", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, createTask, "From A");
    await run(b, createTask, "From B");
    copy.beforePush = async () => {
      await syncOnce(b, copy);
      await run(a, createTask, "Meanwhile");
    };
    await syncOnce(a, copy);
    await syncOnce(a, copy);
    await syncOnce(b, copy);
    expect(await titles(b)).toEqual(["From A", "From B", "Meanwhile"]);
    expect(await titles(a)).toEqual(await titles(b));
  });

  it("loses nothing when the connection drops after the copy has saved a push", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, createTask, "From A");
    const push = copy.push.bind(copy);
    copy.push = async (...args) => { await push(...args); copy.push = push; throw new Error("offline"); };
    await expect(syncOnce(a, copy)).rejects.toThrow("offline");
    await syncOnce(a, copy);
    await syncOnce(b, copy);
    expect(await titles(a)).toEqual(["From A"]);
    expect(await contents(b)).toEqual(await contents(a));
  });

  it("puts everything back when the copy was emptied, instead of emptying the device", async () => {
    const [copy, a] = [new Copy(), await device()];
    await run(a, createTask, "From A");
    await syncOnce(a, copy);
    const fresh = new Copy();
    await syncOnce(a, fresh);
    expect(await titles(a)).toEqual(["From A"]);
    expect(fresh.records.size).toBe(copy.records.size);
  });

  it("changes nothing when a record can't be read, and says to update", async () => {
    const [copy, a] = [new Copy(), await device()];
    await run(a, createTask, "From A");
    copy.version = 1;
    copy.records.set("tasks/x", { record: { id: "x" }, version: 1 });
    await expect(syncOnce(a, copy)).rejects.toThrow(SyncProblem);
    expect(await titles(a)).toEqual(["From A"]);
  });

  it("signs out and in again with data left over from older versions of Aoi", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, createTask, "From A");
    // Missions were removed from Aoi, but their record stays in the database. Reminders once had no interval.
    await a.table("meta").put({ id: "missions", claimed: [] });
    await a.table("reminders").put({ id: "r", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1, title: "Laundry", lastDoneDay: "2026-11-01" });
    await syncOnce(a, copy);
    // The first version of syncing sent both as they were.
    copy.records.set("meta/missions", { record: { id: "missions", claimed: [] }, version: 1 });
    const { everyDays: _, ...old } = copy.records.get("reminders/r")!.record!;
    copy.records.set("reminders/r", { record: old as Change["record"], version: 1 });

    await forgetSync(a);
    await syncOnce(a, copy);
    await syncOnce(b, copy);
    expect(await titles(b)).toEqual(["From A"]);
    expect((await readSnapshot(b)).reminders).toMatchObject([{ title: "Laundry", everyDays: 7 }]);
    expect(await contents(b)).toEqual(await contents(a));
  });

  it("clearing one device clears the other; disconnecting first doesn't", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, createTask, "From A");
    for (const db of [a, b]) await syncOnce(db, copy);
    await forgetSync(b);
    await run(b, clearAllData, undefined);
    await syncOnce(b, copy);
    expect(await titles(b)).toEqual(["From A"]);
    await run(a, clearAllData, undefined);
    for (const db of [a, b]) await syncOnce(db, copy);
    expect(await titles(b)).toEqual([]);
  });
});
