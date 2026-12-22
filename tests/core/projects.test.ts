import { describe, expect, it } from "vitest";
import { archiveProject, restoreProject, saveProject, type ProjectInput } from "../../src/core/commands/projects";
import { scheduleProjectSession } from "../../src/core/commands/schedule";
import type { Project } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { projectCards } from "../../src/features/timebox/view";
import { at, err, ok, session, slot, task } from "./helpers";

const today = "2026-12-01";
const input = (extra: Partial<ProjectInput> = {}): ProjectInput => ({ title: "Portfolio", categoryIds: [], tagIds: [], ...extra });
const project = (extra: Partial<Project> = {}): Project => ({
  id: "p1", createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", rev: 1, title: "Portfolio", categoryIds: [], tagIds: [], status: "active", ...extra,
});
const snap = (parts: Partial<Snapshot>): Snapshot => ({ ...emptySnapshot(), ...parts });
const own = (id: string, seq: number, extra = {}) => session(id, "p1", seq, { ownerType: "project", ...extra });

describe("creating and editing a project", () => {
  it("creates an active project that can be planned straight away", () => {
    const s = ok(emptySnapshot(), saveProject, input({ title: "  Portfolio ", weeklyTargetMinutes: 150 }));
    expect(s.projects[0]).toMatchObject({ title: "Portfolio", status: "active", weeklyTargetMinutes: 150 });
    const planned = ok(s, scheduleProjectSession, { projectId: s.projects[0].id, date: today, startMinute: 14 * 60 });
    expect(planned.sessions).toHaveLength(1);
  });

  it("explains what is wrong, field by field", () => {
    expect(err(emptySnapshot(), saveProject, input({ title: " " })).fields).toHaveProperty("title");
    for (const bad of [NaN, 0, -60, 169 * 60]) expect(err(emptySnapshot(), saveProject, input({ weeklyTargetMinutes: bad })).fields).toHaveProperty("weeklyTargetMinutes");
    expect(err(emptySnapshot(), saveProject, input({ categoryIds: ["gone"] })).fields).toHaveProperty("categoryIds");
    expect(err(emptySnapshot(), saveProject, input({ tagIds: ["gone"] })).fields).toHaveProperty("tagIds");
  });

  it("edits in place, and clears a target that was removed", () => {
    const s = ok(snap({ projects: [project({ weeklyTargetMinutes: 240 })] }), saveProject, { id: "p1", ...input({ title: "Website" }) });
    expect(s.projects).toHaveLength(1);
    expect(s.projects[0]).toMatchObject({ id: "p1", title: "Website", status: "active", rev: 2 });
    expect(s.projects[0].weeklyTargetMinutes).toBeUndefined();
    expect(err(s, saveProject, { id: "nope", ...input() }).error).toMatch(/no longer exists/);
  });
});

describe("archiving a project", () => {
  const start = () => snap({
    projects: [project()],
    tasks: [task("t1", { projectId: "p1" })],
    sessions: [
      own("finished", 1, { workedMinutes: 60, closed: { at: "2026-11-30T12:00:00.000Z", day: "2026-11-30", minutes: 60, by: "user" } }),
      own("partly", 2, { workedMinutes: 20 }),
      own("planned", 3),
      session("other", "t1", 1),
    ],
    slots: [slot("finished", "2026-11-30", 600, 660), slot("partly", today, 600, 660), slot("planned", today, 700, 760), slot("other", today, 800, 830)],
  });

  it("frees its planned time, keeps worked minutes, and leaves tasks and history alone", () => {
    const s = ok(start(), archiveProject, { id: "p1" });
    expect(s.projects[0].status).toBe("archived");
    expect(s.sessions.map((x) => x.id).sort()).toEqual(["finished", "other", "partly"]);
    expect(s.sessions.find((x) => x.id === "partly")!.closed).toMatchObject({ minutes: 20, day: today });
    expect(s.slots.map((x) => x.sessionId).sort()).toEqual(["finished", "other"]);
    expect(s.tasks[0].projectId).toBe("p1");
    expect(projectCards(s, today)).toEqual([]);
  });

  it("waits for the timer to leave its session", () => {
    const s = start();
    const timed = { ...s, timer: { ...s.timer, sessionId: "partly" } };
    expect(err(timed, archiveProject, { id: "p1" }).error).toMatch(/current session/);
  });

  it("can be restored, with its worked time still counted", () => {
    const s = ok(ok(start(), archiveProject, { id: "p1" }), restoreProject, { id: "p1" }, at("13:00"));
    expect(projectCards(s, today)[0]).toMatchObject({ weekMinutes: 80, next: 3, openTasks: 1 });
    expect(err(s, restoreProject, { id: "p1" }).error).toMatch(/isn't archived/);
  });
});
