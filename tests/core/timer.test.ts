import { describe, expect, it } from "vitest";
import { finishSession, keepWorking, pauseTimer, skipSession, startTimer, stopAtTimeUp, tidyUp } from "../../src/core/commands/timer";
import { estimateMinutes, sessionsOf } from "../../src/core/derive";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { currentItem, timerFace, todaysQueue } from "../../src/core/timer";
import { minutesWorked } from "../../src/core/worked";
import { at, err, ok, session, slot, task } from "./helpers";

const today = "2026-12-01";
const base: Snapshot = {
  ...emptySnapshot(),
  tasks: [task("t", { title: "Lab report" }), task("u", { title: "Essay" })],
  sessions: [
    session("a", "t", 1, { plannedMinutes: 45, defaultMinutes: 45 }),
    session("b", "t", 2, { plannedMinutes: 45, defaultMinutes: 45 }),
    session("c", "u", 1, { plannedMinutes: 60, defaultMinutes: 60 }),
  ],
  slots: [slot("a", today, 600, 645), slot("c", today, 540, 600)],
};

describe("running the clock", () => {
  it("starts, counts from the start moment, and pauses with whole minutes saved", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    expect(timerFace(s, at("10:12")).seconds).toBe(12 * 60);
    s = ok(s, pauseTimer, undefined, at("10:12"));
    expect(s.sessions.find((x) => x.id === "a")!.workedMinutes).toBe(12);
    expect(timerFace(s, at("11:00")).seconds).toBe(12 * 60); // paused: no change
    s = ok(s, startTimer, { sessionId: "a" }, at("11:00"));
    expect(timerFace(s, at("11:05")).seconds).toBe(17 * 60);
  });
  it("switching sessions saves the first one's time", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(s, startTimer, { sessionId: "c" }, at("10:20"));
    expect(s.sessions.find((x) => x.id === "a")!.workedMinutes).toBe(20);
    expect(s.timer.sessionId).toBe("c");
  });
  it("stops exactly at the planned time, even if nobody was looking", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    expect(timerFace(s, at("11:30")).due).toBe(true);
    s = ok(s, stopAtTimeUp, undefined, at("11:30"));
    expect(s.timer).toMatchObject({ runningSince: null, bankedSeconds: 45 * 60 });
    expect(s.timer.lastActiveAt).toBe(at("10:45").toISOString());
    expect(err(s, startTimer, { sessionId: "a" }, at("11:31")).error).toMatch(/time is up/i);
  });
  it("keep working adds 15 minutes to the session, the task and its slot", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(ok(s, stopAtTimeUp, undefined, at("10:50")), keepWorking, {}, at("10:51"));
    expect(s.sessions.find((x) => x.id === "a")!.plannedMinutes).toBe(60);
    expect(estimateMinutes(sessionsOf("t", s.sessions))).toBe(105);
    expect(s.slots.find((x) => x.sessionId === "a")!.endMinute).toBe(660);
    expect(timerFace(s, at("11:00")).running).toBe(true);
  });
});

describe("finishing", () => {
  it("keeps the signed-off minutes, and the timer's own figure when different", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(s, finishSession, { sessionId: "a", minutes: 40 }, at("10:30"));
    const a = s.sessions.find((x) => x.id === "a")!;
    expect(a.closed).toMatchObject({ minutes: 40, timerMinutes: 30, by: "user", day: today });
    expect(s.timer.sessionId).toBeNull();
    expect(s.slots.find((x) => x.sessionId === "a")).toMatchObject({ startMinute: 600, endMinute: 640 }); // fitted to 40 min
  });
  it("pins the next session of the same task when asked", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(s, finishSession, { sessionId: "a", minutes: 45, nextId: "b" }, at("10:45"));
    expect(currentItem(s, today)?.session.id).toBe("b");
  });
  it("only accepts 1 to 1440 minutes", () => {
    expect(err(base, finishSession, { sessionId: "a", minutes: 0 }).fields?.minutes).toBeDefined();
  });
});

describe("skipping", () => {
  it("sends an untouched session to the back of today's queue", () => {
    const s = ok(base, skipSession, { sessionId: "c" }, at("08:00"));
    expect(todaysQueue(s, today).map((i) => i.session.id)).toEqual(["a", "c"]);
  });
  it("with time worked, keeps the worked part and leaves the rest waiting", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(s, skipSession, { sessionId: "a", minutes: 20 }, at("10:20"));
    const own = sessionsOf("t", s.sessions);
    expect(own.find((x) => x.id === "a")).toMatchObject({ plannedMinutes: 20, closed: { minutes: 20 } });
    expect(own.find((x) => x.seq === 3)).toMatchObject({ plannedMinutes: 25, workedMinutes: 0 });
    expect(estimateMinutes(own)).toBe(90);
  });
});

describe("tidyUp", () => {
  it("ends a session paused for an hour, keeping the worked part", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(s, pauseTimer, undefined, at("10:30"));
    expect(ok(s, tidyUp, undefined, at("11:00")).timer.sessionId).toBe("a"); // 30 min paused: still fine
    s = ok(s, tidyUp, undefined, at("11:31"));
    expect(s.timer.sessionId).toBeNull();
    expect(s.sessions.find((x) => x.id === "a")!.closed).toMatchObject({ minutes: 30, by: "idle" });
  });
  it("releases never-started sessions once their day has ended, with a missed record", () => {
    const s = ok(base, tidyUp, undefined, at("05:00", "2026-12-02"));
    expect(s.slots).toHaveLength(0);
    expect(s.missed.map((m) => m.sessionId).sort()).toEqual(["a", "c"]);
  });
  it("waits until 4 AM, and while something was active in the last hour", () => {
    expect(ok(base, tidyUp, undefined, at("03:00", "2026-12-02")).slots).toHaveLength(2); // still Dec 1
    let s = ok(base, startTimer, { sessionId: "c" }, at("04:30", "2026-12-02"));
    s = ok(s, pauseTimer, undefined, at("04:40", "2026-12-02"));
    expect(ok(s, tidyUp, undefined, at("05:00", "2026-12-02")).slots).toHaveLength(2);
    expect(ok(s, tidyUp, undefined, at("05:41", "2026-12-02")).missed.map((m) => m.sessionId)).toEqual(["a"]); // c was started
  });
});

describe("which day the work counts for", () => {
  const next = "2026-12-02";
  /** Minutes worked on Dec 1 and on Dec 2. */
  const perDay = (s: Snapshot) => [minutesWorked(s, today, 1), minutesWorked(s, next, 1)];

  it("a session left paused overnight counts, and ended, when it was paused", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("21:20"));
    s = ok(s, pauseTimer, undefined, at("22:00"));
    s = ok(s, tidyUp, undefined, at("09:00", next));
    expect(perDay(s)).toEqual([40, 0]);
    expect(s.sessions.find((x) => x.id === "a")!.closed).toMatchObject({ by: "idle", minutes: 40, day: today, at: at("22:00").toISOString() });
  });
  it("a session that ran out while Aoi was closed counts when its time was up", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("21:00"));
    s = ok(s, stopAtTimeUp, undefined, at("09:00", next));
    expect(perDay(s)).toEqual([45, 0]);
    expect(perDay(ok(s, tidyUp, undefined, at("09:00", next)))).toEqual([45, 0]);
    expect(perDay(ok(s, finishSession, { sessionId: "a", minutes: 40 }, at("09:05", next)))).toEqual([40, 0]);
  });
  it("carrying a session over keeps each day's own minutes", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(s, startTimer, { sessionId: "c" }, at("10:20")); // saves 20 min on a
    s = ok(s, pauseTimer, undefined, at("10:21"));
    s = ok(s, startTimer, { sessionId: "a" }, at("10:00", next));
    s = ok(s, pauseTimer, undefined, at("10:05", next));
    expect(s.sessions.find((x) => x.id === "a")!.workedMinutes).toBe(25);
    expect(perDay(s)).toEqual([21, 5]);
    expect(perDay(ok(s, finishSession, { sessionId: "a", minutes: 30 }, at("10:06", next)))).toEqual([21, 10]);
    expect(perDay(ok(s, finishSession, { sessionId: "a", minutes: 12 }, at("10:06", next)))).toEqual([13, 0]); // the latest day gives way first
    expect(perDay(ok(s, skipSession, { sessionId: "a", minutes: 25 }, at("10:06", next)))).toEqual([21, 5]);
  });
  it("work past midnight, before the day ends, still counts for the day it started on", () => {
    let s = ok(base, startTimer, { sessionId: "a" }, at("23:50"));
    s = ok(s, pauseTimer, undefined, at("00:20", next));
    expect(perDay(s)).toEqual([30, 0]);
  });
});

describe("today's queue", () => {
  it("puts the timer's session first, then today's by time", () => {
    expect(todaysQueue(base, today).map((i) => i.session.id)).toEqual(["c", "a"]);
    const s = ok(base, startTimer, { sessionId: "a" }, at("08:00"));
    expect(todaysQueue(s, today).map((i) => i.session.id)).toEqual(["a", "c"]);
  });
  it("leaves out sessions of completed tasks", () => {
    const s: Snapshot = { ...base, tasks: base.tasks.map((t) => (t.id === "u" ? { ...t, closed: { at: "x", day: today, kind: "completed" as const } } : t)) };
    expect(todaysQueue(s, today).map((i) => i.session.id)).toEqual(["a"]);
  });
});
