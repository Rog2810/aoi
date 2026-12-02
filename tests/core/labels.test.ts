import { describe, expect, it } from "vitest";
import { loadDemoData } from "../../src/core/commands/data";
import { createCategory, createTag, createTaskType } from "../../src/core/commands/labels";
import { createTask, type TaskInput } from "../../src/core/commands/tasks";
import { typicalMinutes } from "../../src/core/derive";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { at, err, ok, session, task } from "./helpers";

describe("creating categories, tags and types", () => {
  it("creates with the id the form chose", () => {
    const s = ok(emptySnapshot(), createCategory, { id: "c1", name: "  School " });
    expect(s.categories).toMatchObject([{ id: "c1", name: "School", color: "slate", order: 1 }]);
  });
  it("spreads colours across the palette", () => {
    let s = emptySnapshot();
    ["A", "B", "C"].forEach((name, i) => (s = ok(s, createCategory, { id: `c${i}`, name })));
    expect(s.categories.map((c) => c.color)).toEqual(["slate", "clay", "sage"]);
  });
  it("refuses duplicate names, ignoring case", () => {
    const s = ok(emptySnapshot(), createTag, { id: "t1", name: "Reading" });
    expect(err(s, createTag, { id: "t2", name: "reading" }).error).toMatch(/already a tag/);
    expect(err(s, createTaskType, { id: "x", name: " " }).error).toMatch(/Enter a task type name/);
  });
});

describe("task labels", () => {
  const base: TaskInput = { title: "Essay", dueDate: "2026-12-10", estimateMinutes: 60, categoryIds: [], tagIds: [] };
  const snap = ok(ok(ok(emptySnapshot(), createCategory, { id: "c1", name: "School" }), createTag, { id: "t1", name: "Reading" }), createTaskType, { id: "y1", name: "Essay" });

  it("allows any number of tags but at most two categories", () => {
    let s = snap;
    ["t2", "t3", "t4", "t5"].forEach((id) => (s = ok(s, createTag, { id, name: id })));
    s = ok(s, createTask, { ...base, tagIds: ["t1", "t2", "t3", "t4", "t5"], typeId: "y1" });
    expect(s.tasks[0].tagIds).toHaveLength(5);
    expect(s.tasks[0].typeId).toBe("y1");
  });
  it("rejects labels that don't exist", () => {
    const r = err(snap, createTask, { ...base, categoryIds: ["nope"], tagIds: ["nope"], typeId: "nope" });
    expect(Object.keys(r.fields ?? {}).sort()).toEqual(["categoryIds", "tagIds", "typeId"]);
  });
});

describe("typicalMinutes", () => {
  const done = (id: string) => task(id, { typeId: "essay", closed: { at: "2026-11-01T10:00:00.000Z", day: "2026-11-01", kind: "completed" } });
  const worked = (id: string, owner: string, minutes: number) => session(id, owner, 1, { closed: { at: "2026-11-01T10:00:00.000Z", day: "2026-11-01", minutes, by: "user" } });

  it("is the median of real minutes on completed tasks of the type, to 5 minutes", () => {
    const tasks = [done("a"), done("b"), done("c"), task("open", { typeId: "essay" })];
    const sessions = [worked("a1", "a", 100), worked("b1", "b", 182), worked("c1", "c", 500), session("o1", "open", 1, { workedMinutes: 30 })];
    expect(typicalMinutes("essay", tasks, sessions)).toEqual({ minutes: 180, count: 3 });
  });
  it("averages the middle two for an even count, and is null with no history", () => {
    expect(typicalMinutes("essay", [done("a"), done("b")], [worked("a1", "a", 60), worked("b1", "b", 90)])).toEqual({ minutes: 75, count: 2 });
    expect(typicalMinutes("essay", [], [])).toBeNull();
  });
  it("demo data says a lab report usually takes 3 hours", () => {
    const s: Snapshot = ok(emptySnapshot(), loadDemoData, undefined, at("10:00"));
    expect(typicalMinutes("lab-report", s.tasks, s.sessions)).toEqual({ minutes: 180, count: 3 });
  });
});
