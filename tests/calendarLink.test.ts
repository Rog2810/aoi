import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { saveEvent } from "../src/core/commands/events";
import type { Command } from "../src/core/command";
import { CalendarLink, type CalendarFiles } from "../src/store/calendarLink";
import { AoiStore, run } from "../src/store/db";

/** The online files, in memory. */
class Files implements CalendarFiles {
  all = new Map<string, string>();
  writes = 0;
  failCreate = false;
  find = async () => [...this.all.keys()][0] ?? null;
  async create(name: string, text: string) {
    if (this.failCreate) throw new Error("offline");
    this.writes++;
    this.all.set(name, text);
  }
  async replace(name: string, text: string) {
    if (!this.all.has(name)) return false;
    this.writes++;
    this.all.set(name, text);
    return true;
  }
  clear = async () => this.all.clear();
  address = (name: string) => `https://example.test/${name}`;
  get text() {
    return [...this.all.values()][0];
  }
}
const addEvent: Command<string> = (ctx, title) =>
  saveEvent(ctx, { title, date: "2030-12-10", startMinute: 540, endMinute: 600, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [] });

let db: AoiStore;
let files: Files;
let link: CalendarLink;
beforeEach(async () => {
  db = new AoiStore(`aoi-calendar-${Math.random()}`);
  await db.open();
  files = new Files();
  link = new CalendarLink(db, files, () => "America/Toronto");
});

describe("the calendar link", () => {
  it("puts nothing online until it is turned on", async () => {
    await run(db, addEvent, "Lecture");
    expect(await link.update()).toBeNull();
    expect(files.all.size).toBe(0);
  });

  it("holds the events once it is on, and is sent again only when they change", async () => {
    await run(db, addEvent, "Lecture");
    const address = await link.turnOn();
    expect(files.text).toContain("SUMMARY:Lecture");
    expect(await link.turnOn()).toBe(address);
    expect(await link.update()).toBeUndefined();
    expect(files.writes).toBe(1);
    await run(db, addEvent, "Seminar");
    expect(await link.update()).toBe(address);
    expect(files.text).toContain("SUMMARY:Seminar");
  });

  it("is updated by a device that was open before another one turned it on", async () => {
    const other = new CalendarLink(db, files, () => "America/Toronto");
    await other.update();
    const address = await link.turnOn();
    await run(db, addEvent, "Later");
    expect(await other.update()).toBe(address);
    expect(files.text).toContain("SUMMARY:Later");
  });

  it("gets a new address, and the old file is gone", async () => {
    const old = await link.turnOn();
    const next = await link.renew();
    expect(next).not.toBe(old);
    expect(files.all.size).toBe(1);
    expect(await link.look()).toBe(next);
  });

  it("is off, not back on the old address, when making a new one fails", async () => {
    await link.turnOn();
    files.failCreate = true;
    await expect(link.renew()).rejects.toThrow();
    expect(await link.look()).toBeNull();
  });

  it("never brings back a file that was removed while sending", async () => {
    await link.turnOn();
    await run(db, addEvent, "Lecture");
    const find = files.find;
    files.find = async () => { const name = await find(); files.all.clear(); return name; };
    expect(await link.update()).toBeNull();
    expect(files.all.size).toBe(0);
  });
});
