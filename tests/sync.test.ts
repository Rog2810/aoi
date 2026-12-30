import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { clearAllData, loadDemoData } from "../src/core/commands/data";
import { createTask as create, deleteTask } from "../src/core/commands/tasks";
import type { Command } from "../src/core/command";
import { shared, canonical, type Change } from "../src/core/sync";
import { AoiStore, readRecords, readSnapshot, run } from "../src/store/db";
import { disown, emptyDevice, forgetSync, OtherOwner, SyncProblem, syncOnce, type Remote } from "../src/store/sync";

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

describe("two people on one browser", () => {
  const ro = { id: "1", email: "ro@example.com" };
  const sam = { id: "2", email: "sam@example.com" };
  const keysOf = (copy: Copy) => [...copy.records.keys()].filter((k) => k.startsWith("tasks/"));

  it("never combines them, also after signing out", async () => {
    const [ros, sams, a] = [new Copy(), new Copy(), await device()];
    await run(a, createTask, "Ro's");
    await syncOnce(a, ros, ro);
    await expect(syncOnce(a, sams, sam)).rejects.toMatchObject({ email: "ro@example.com" });
    await forgetSync(a);
    await expect(syncOnce(a, sams, sam)).rejects.toThrow(OtherOwner);
    expect(sams.version).toBe(0);
    expect(await titles(a)).toEqual(["Ro's"]);
    await syncOnce(a, ros, ro);
    expect(await titles(a)).toEqual(["Ro's"]);
  });

  it("knows a device that synced before owners were kept", async () => {
    const [ros, a] = [new Copy(), await device()];
    await run(a, createTask, "Ro's");
    await syncOnce(a, ros, ro);
    await a.owner.clear();
    await expect(syncOnce(a, new Copy(), sam)).rejects.toMatchObject({ email: "" });
    await syncOnce(a, ros, ro);
    expect(await a.owner.get("owner")).toMatchObject({ account: "1", email: "ro@example.com" });
  });

  it("loads the second person's data once the first's is removed, which deletes nothing online", async () => {
    const [ros, sams, a, b] = [new Copy(), new Copy(), await device(), await device()];
    await run(a, createTask, "Ro's");
    await syncOnce(a, ros, ro);
    await run(b, createTask, "Sam's");
    await syncOnce(b, sams, sam);
    await emptyDevice(a);
    await syncOnce(a, sams, sam);
    expect(await titles(a)).toEqual(["Sam's"]);
    expect(keysOf(sams)).toHaveLength(1);
    await emptyDevice(a);
    await syncOnce(a, ros, ro);
    expect(await titles(a)).toEqual(["Ro's"]);
  });

  it("takes in data from before any account, and lets anyone use an empty device", async () => {
    const [copy, a, b] = [new Copy(), await device(), await device()];
    await run(a, createTask, "Before");
    await syncOnce(a, copy, sam);
    expect(keysOf(copy)).toHaveLength(1);
    await syncOnce(b, new Copy(), ro);
    await syncOnce(b, copy, sam);
    expect(await titles(b)).toEqual(["Before"]);
  });

  it("keeps the data for a new account after the old one was deleted", async () => {
    const [a, b, fresh] = [await device(), await device(), new Copy()];
    const old = new Copy();
    await run(a, createTask, "Mine");
    for (const db of [a, b]) await syncOnce(db, old, sam);
    await disown(a);
    await syncOnce(a, fresh, { id: "3", email: "other@example.com" });
    expect(keysOf(fresh)).toHaveLength(1);
    // Another device still knows the old account, but the email is the same.
    const again = new Copy();
    await syncOnce(b, again, { id: "4", email: sam.email });
    expect(keysOf(again)).toHaveLength(1);
  });
});
