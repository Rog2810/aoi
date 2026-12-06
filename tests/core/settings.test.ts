// tests/core/settings.test.ts
import { describe, expect, it } from "vitest";
import { brokenLinks, removeBrokenLinks } from "../../src/core/commands/data";
import { createCategory, createTag, createTaskType, deleteLabel, labelUses, mergeLabels, recolorCategory, renameLabel, reorderLabels, restoreLabel, setLabelNotes } from "../../src/core/commands/labels";
import { updateSettings } from "../../src/core/commands/settings";
import type { CalendarEvent } from "../../src/core/model";
import { emptySnapshot, readSettings, type Snapshot } from "../../src/core/snapshot";
import { err, ok, task } from "./helpers";

const stamp = { createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", rev: 1 };
const event = (id: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, ...stamp, title: id, date: "2026-12-01", startMinute: 540, endMinute: 600, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});

/** Two categories, two tags, two types, and some tasks and events using them. */
function labelled(): Snapshot {
  let s = emptySnapshot();
  s = ok(s, createCategory, { id: "school", name: "School" });
  s = ok(s, createCategory, { id: "work", name: "Work" });
  s = ok(s, createTag, { id: "reading", name: "Reading" });
  s = ok(s, createTag, { id: "lab", name: "Lab" });
  s = ok(s, createTaskType, { id: "essay", name: "Essay" });
  s = ok(s, createTaskType, { id: "report", name: "Report" });
  return {
    ...s,
    tasks: [
      task("a", { categoryIds: ["school"], tagIds: ["reading"], typeId: "essay" }),
      task("b", { categoryIds: ["school", "work"], tagIds: ["reading", "lab"] }),
    ],
    events: [event("lecture", { categoryIds: ["school"], tagIds: ["lab"] })],
  };
}

describe("managing labels", () => {
  it("counts where a label is used", () => {
    const s = labelled();
    expect(labelUses(s, "category", "school")).toEqual({ tasks: 2, events: 1, projects: 0 });
    expect(labelUses(s, "type", "essay")).toEqual({ tasks: 1, events: 0, projects: 0 });
  });
  it("renames, allowing a change of capitals but not another label's name", () => {
    const s = labelled();
    expect(ok(s, renameLabel, { kind: "category", id: "school", name: "SCHOOL" }).categories[0].name).toBe("SCHOOL");
    expect(err(s, renameLabel, { kind: "category", id: "school", name: "work" }).fields?.name).toMatch(/already a category/);
  });
  it("recolours categories from the palette only", () => {
    const s = labelled();
    expect(ok(s, recolorCategory, { id: "work", color: "plum" }).categories[1].color).toBe("plum");
    expect(err(s, recolorCategory, { id: "work", color: "neon" as never }).error).toMatch(/palette/);
  });
  it("keeps notes, and clears them when emptied", () => {
    let s = ok(labelled(), setLabelNotes, { kind: "tag", id: "lab", notes: " Bring goggles " });
    expect(s.tags[1].notes).toBe("Bring goggles");
    s = ok(s, setLabelNotes, { kind: "tag", id: "lab", notes: "  " });
    expect(s.tags[1].notes).toBeUndefined();
  });
  it("reorders, refusing a list that doesn't match", () => {
    const s = ok(labelled(), reorderLabels, { kind: "tag", ids: ["lab", "reading"] });
    expect([...s.tags].sort((a, b) => a.order - b.order).map((t) => t.id)).toEqual(["lab", "reading"]);
    expect(err(s, reorderLabels, { kind: "tag", ids: ["lab"] }).error).toMatch(/changed/);
  });
  it("merges: everything moves over, no doubles, and the old one goes", () => {
    const s = ok(labelled(), mergeLabels, { kind: "category", fromId: "work", intoId: "school" });
    expect(s.categories.map((c) => c.id)).toEqual(["school"]);
    expect(s.tasks.find((t) => t.id === "b")!.categoryIds).toEqual(["school"]); // had both: just loses Work
    const types = ok(labelled(), mergeLabels, { kind: "type", fromId: "essay", intoId: "report" });
    expect(types.tasks.find((t) => t.id === "a")!.typeId).toBe("report");
    expect(err(labelled(), mergeLabels, { kind: "tag", fromId: "lab", intoId: "lab" }).error).toMatch(/different/);
  });
  it("deletes: takes the label off everything that had it", () => {
    const s = ok(labelled(), deleteLabel, { kind: "tag", id: "lab" });
    expect(s.tags.map((t) => t.id)).toEqual(["reading"]);
    expect(s.tasks.find((t) => t.id === "b")!.tagIds).toEqual(["reading"]);
    expect(s.events[0].tagIds).toEqual([]);
    expect(ok(labelled(), deleteLabel, { kind: "type", id: "essay" }).tasks[0].typeId).toBeUndefined();
  });
  it("puts back a label deleted by mistake", () => {
    const s = labelled();
    const gone = ok(s, deleteLabel, { kind: "type", id: "report" });
    expect(ok(gone, restoreLabel, { kind: "type", record: s.taskTypes[1] }).taskTypes.map((t) => t.id)).toEqual(["essay", "report"]);
  });
});

describe("broken links", () => {
  it("finds and removes links to labels that no longer exist", () => {
    const s: Snapshot = { ...labelled(), events: [event("old", { categoryIds: ["deleted", "school"] })], tasks: [task("t", { typeId: "gone" }), task("fine", { categoryIds: ["school"] })] };
    expect(brokenLinks(s)).toEqual({ tasks: 1, events: 1, projects: 0 });
    const fixed = ok(s, removeBrokenLinks, undefined);
    expect(brokenLinks(fixed)).toEqual({ tasks: 0, events: 0, projects: 0 });
    expect(fixed.events[0].categoryIds).toEqual(["school"]);
    expect(fixed.tasks.find((t) => t.id === "fine")!.rev).toBe(1); // untouched
  });
});

describe("settings", () => {
  it("keeps the day end between midnight and noon", () => {
    expect(ok(emptySnapshot(), updateSettings, { dayEndMinute: 0 }).settings.dayEndMinute).toBe(0);
    expect(err(emptySnapshot(), updateSettings, { dayEndMinute: 13 * 60 }).fields?.dayEndMinute).toBeTruthy();
  });
  it("saves a theme and a mode separately, and refuses unknown modes or malformed theme ids", () => {
    const s = ok(emptySnapshot(), updateSettings, { theme: "quiet", mode: "dark" });
    expect(s.settings).toMatchObject({ theme: "quiet", mode: "dark" });
    expect(err(s, updateSettings, { mode: "dim" as "dark" }).error).toMatch(/light, dark/);
    expect(err(s, updateSettings, { theme: "" }).error).toMatch(/theme/);
  });
  it("reads settings saved before themes, when `theme` held light or dark", () => {
    expect(readSettings({ id: "settings", theme: "dark" } as never)).toMatchObject({ theme: "original", mode: "dark" });
    expect(readSettings({ id: "settings", theme: "constellation", mode: "light" } as never)).toMatchObject({ theme: "constellation", mode: "light" });
    expect(readSettings(undefined)).toMatchObject({ theme: "original", mode: "system" });
  });
});
