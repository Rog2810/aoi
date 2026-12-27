import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { saveEvent } from "../src/core/commands/events";
import type { Command } from "../src/core/command";
import { AoiStore, run } from "../src/store/db";
import { GoogleSender, type GoogleRemote, type GoogleStatus } from "../src/store/google";

const addEvent: Command<string> = (ctx, title) =>
  saveEvent(ctx, { title, date: "2030-12-10", startMinute: 540, endMinute: 600, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [] });

class Remote implements GoogleRemote {
  now: GoogleStatus = { connected: true, lost: false, lastSentAt: null, problem: null };
  outcome: Awaited<ReturnType<GoogleRemote["send"]>> = "sent";
  fails = false;
  sends: string[][] = [];
  status = async () => this.now;
  async send(_v: number, _z: string, events: { body: Record<string, unknown> }[]) {
    if (this.fails) throw new Error("offline");
    this.sends.push(events.map((e) => String(e.body.summary)));
    return this.outcome;
  }
}
let db: AoiStore;
let remote: Remote;
let sender: GoogleSender;
beforeEach(async () => {
  db = new AoiStore(`aoi-google-${Math.random()}`);
  await db.open();
  remote = new Remote();
  sender = new GoogleSender(db, remote, () => "UTC");
  await run(db, addEvent, "Lecture");
});

describe("sending to Google", () => {
  it("sends only when connected, and only when the events changed", async () => {
    remote.now = { ...remote.now, connected: false };
    expect(await sender.update()).toMatchObject({ connected: false });
    expect(await sender.update()).toBeUndefined();
    expect(remote.sends).toEqual([]);
    remote.now = { ...remote.now, connected: true };
    await run(db, addEvent, "Seminar");
    await sender.update();
    await sender.update();
    expect(remote.sends.map((s) => s.sort())).toEqual([["Lecture", "Seminar"]]);
  });

  it.each(["behind", "busy", "more"] as const)("tries again when the answer was %s", async (outcome) => {
    remote.outcome = outcome;
    await sender.update();
    remote.outcome = "sent";
    await sender.update();
    expect(remote.sends).toHaveLength(2);
    expect(await sender.update()).toBeUndefined();
  });

  it("says so when it can't send, and tries again", async () => {
    remote.fails = true;
    expect((await sender.update())?.problem).toContain("tries again");
    remote.fails = false;
    expect((await sender.update())?.problem).toBeNull();
    expect(remote.sends).toHaveLength(1);
  });
});
