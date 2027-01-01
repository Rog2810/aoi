import { describe, expect, it } from "vitest";
import { assignmentMinutes, assignmentTasks, assignmentType, classMinutes, partType, usualMinutes } from "../../src/core/classWork";
import {
  createClass, deleteAssignment, deleteClass, deletedBy, newTitles, restoreAssignment, saveAssignment, setCompleted, setExcused, setGrade, slotsOf, updateClass, type ClassInput, type PartInput,
} from "../../src/core/commands/classes";
import { brokenLinks, clearAllData, isEmptyData, removeBrokenLinks } from "../../src/core/commands/data";
import { createTask, deleteTask, updateTask, type TaskEdit, type TaskInput } from "../../src/core/commands/tasks";
import { gradebooks, isArchived, isWaitingForGrade, standing } from "../../src/core/grades";
import type { SchoolClass } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { at, err, ok, session, task } from "./helpers";

const part = (name: string, weight: number, count: number, extra: Partial<PartInput> = {}): PartInput => ({ name, weight, count, dropLowest: 0, ...extra });
const input = (extra: Partial<ClassInput> = {}): ClassInput => ({ name: "Cell Biology", color: "sage", parts: [part("Quizzes", 40, 3), part("Final exam", 60, 1)], ...extra });
const start = (): Snapshot => ok(emptySnapshot(), createClass, { id: "bio", ...input({ code: " BIOL 205 ", goal: 85 }) });

const emptyClass = (): Snapshot => ok(emptySnapshot(), createClass, { id: "bio", ...input({ parts: [] }) });

const titles = (s: Snapshot, partName: string) => gradebooks(s)[0].parts.find((p) => p.name === partName)!.assignments.map((a) => a.title);
const idOf = (s: Snapshot, title: string) => s.assignments.find((a) => a.title === title)!.id;
/** A class's own form values, to change one thing and save it again. */
const edited = (s: Snapshot, change: (parts: PartInput[]) => PartInput[] = (p) => p, extra: Partial<ClassInput> = {}) => {
  const c = s.classes[0];
  const parts = c.parts.map((p) => ({ id: p.id, name: p.name, weight: p.weight, dropLowest: p.dropLowest, count: s.assignments.filter((a) => a.partId === p.id).length }));
  return { id: c.id, name: c.name, code: c.code, color: c.color, goal: c.goal, ...extra, parts: change(parts) };
};
/** The class with a graded quiz and two tasks counting for the final. */
const busy = (): Snapshot => {
  let s = start();
  s = ok(s, setGrade, { id: idOf(s, "Quiz 1"), marks: { score: 8, outOf: 10 } });
  const link = { classId: "bio", assignmentId: idOf(s, "Final exam") };
  return {
    ...s,
    tasks: [task("study", { ...link, typeId: "exam" }), task("practice", link), task("notes", { parentId: "study" }), task("reading", { classId: "bio" }), task("laundry")],
    sessions: [session("a", "study", 1, { workedMinutes: 40 }), session("b", "practice", 1, { workedMinutes: 25 }), session("c", "notes", 1, { workedMinutes: 10 }), session("d", "reading", 1, { workedMinutes: 5 }), session("e", "laundry", 1, { workedMinutes: 99 })],
    taskTypes: [{ id: "exam", createdAt: "", updatedAt: "", rev: 1, name: "Exam study" }],
  };
};

describe("adding a class", () => {
  it("creates its parts and the assignments in them", () => {
    const s = start();
    expect(s.classes[0]).toMatchObject({ id: "bio", name: "Cell Biology", code: "BIOL 205", goal: 85 });
    expect(titles(s, "Quizzes")).toEqual(["Quiz 1", "Quiz 2", "Quiz 3"]);
    expect(titles(s, "Final exam")).toEqual(["Final exam"]);
    expect(isEmptyData(s)).toBe(false);
  });
  it("saves weights that don't add up to 100", () => {
    expect(ok(emptySnapshot(), createClass, { id: "x", ...input({ parts: [part("Essays", 95, 2)] }) }).classes).toHaveLength(1);
  });
  it("can wait for how it's graded", () => {
    let s = ok(emptySnapshot(), createClass, { id: "bio", ...input({ parts: [] }) });
    expect(s.classes[0].parts).toEqual([]);
    expect(s.assignments).toEqual([]);
    expect(isArchived(gradebooks(s)[0])).toBe(false);
    s = ok(s, updateClass, edited(s, () => [part("Labs", 100, 2)]));
    expect(titles(s, "Labs")).toEqual(["Lab 1", "Lab 2"]);
    // And back to nothing, unless something has a grade.
    expect(ok(s, updateClass, edited(s, () => [])).assignments).toEqual([]);
    s = ok(s, setGrade, { id: idOf(s, "Lab 1"), marks: { score: 8, outOf: 10 } });
    expect(err(s, updateClass, edited(s, () => [])).fields?.parts).toMatch(/has grades/);
  });
  it("explains what is wrong", () => {
    const fields = (i: Partial<ClassInput>, s = emptySnapshot()) => err(s, createClass, { id: "x", ...input(i) }).fields;
    expect(fields({ name: " " })).toHaveProperty("name");
    expect(fields({ name: "cell biology" }, start())).toHaveProperty("name");
    for (const goal of [0, 101, NaN]) expect(fields({ goal })).toHaveProperty("goal");
    expect(fields({ parts: [part("Labs", 50, 2), part("labs ", 50, 2)] })?.parts).toMatch(/two parts called/);
    for (const weight of [0, -5, 101, NaN]) expect(fields({ parts: [part("Labs", weight, 2)] })?.parts).toMatch(/weight/);
    for (const count of [0, 1.5, 41, NaN]) expect(fields({ parts: [part("Labs", 100, count)] })?.parts).toMatch(/how many/);
    expect(fields({ parts: [part("Labs", 100, 3, { dropLowest: 3 })] })?.parts).toMatch(/drop 2 at most/);
    for (const replacedBy of [0, 5, -1]) expect(fields({ parts: [part("Midterm", 40, 1, { replacedBy }), part("Final", 60, 1)] })?.parts).toMatch(/choose another part/);
  });
  it("saves which part can replace another, also when both are new", () => {
    const s = ok(emptySnapshot(), createClass, { id: "x", ...input({ parts: [part("Midterm", 40, 1, { replacedBy: 1 }), part("Final exam", 60, 1)] }) });
    const [midterm, final] = s.classes[0].parts;
    expect(midterm.replacedBy).toBe(final.id);
    expect(final).not.toHaveProperty("replacedBy");
    // Reordering keeps it on the same part, and leaving it out turns it off.
    const moved = ok(s, updateClass, edited(s, ([m, f]) => [f, { ...m, replacedBy: 0 }]));
    expect(moved.classes[0].parts[1]).toMatchObject({ name: "Midterm", replacedBy: final.id });
    expect(ok(moved, updateClass, edited(moved)).classes[0].parts[1]).not.toHaveProperty("replacedBy");
  });
  it("names assignments after their part, without repeating a name", () => {
    expect(newTitles("Lab reports", 2, [])).toEqual(["Lab report 1", "Lab report 2"]);
    expect(newTitles("Essays", 1, [])).toEqual(["Essays"]);
    expect(newTitles("Quizzes", 2, ["Quiz 1", "Quiz 3", "Quiz 4"])).toEqual(["Quiz 5", "Quiz 6"]);
    expect(newTitles("Quizzes", 1, ["Quiz 1", "quiz 3"])).toEqual(["Quiz 4"]);
    expect(["Classes", "Activities", "Thesis", "Syllabus"].map((n) => newTitles(n, 2, [])[0])).toEqual(["Class 1", "Activity 1", "Thesis 1", "Syllabus 1"]);
  });
});

describe("editing a class", () => {
  it("changes nothing else when saved as it is", () => {
    const s = busy();
    const next = ok(s, updateClass, edited(s));
    expect(next.assignments).toEqual(s.assignments);
    expect(next.tasks).toEqual(s.tasks);
    expect(next.classes[0].parts).toEqual(s.classes[0].parts);
  });
  it("saves the parts in a new order, with their assignments and grades", () => {
    const s = busy();
    const next = ok(s, updateClass, edited(s, (p) => [p[1], p[0]]));
    expect(next.classes[0].parts).toEqual([...s.classes[0].parts].reverse());
    expect(next.assignments).toEqual(s.assignments);
    expect(next.tasks).toEqual(s.tasks);
  });
  it("adds assignments when a part grows, and a whole new part", () => {
    const s = start();
    const next = ok(s, updateClass, edited(s, (p) => [{ ...p[0], count: 5 }, p[1], part("Labs", 10, 2)]));
    expect(titles(next, "Quizzes")).toEqual(["Quiz 1", "Quiz 2", "Quiz 3", "Quiz 4", "Quiz 5"]);
    expect(titles(next, "Labs")).toEqual(["Lab 1", "Lab 2"]);
  });
  it("renames the assignments Aoi named when their part gets another name or grows", () => {
    const s = start();
    const labs = ok(s, updateClass, edited(s, (p) => [p[0], { ...p[1], name: "Labs", count: 9 }]));
    expect(titles(labs, "Labs")).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Lab ${n}`));
    expect(idOf(labs, "Lab 1")).toBe(idOf(s, "Final exam"));
    // The same in two saves: first the name, then how many.
    const one = ok(s, updateClass, edited(s, (p) => [p[0], { ...p[1], name: "Labs" }]));
    expect(titles(one, "Labs")).toEqual(["Labs"]);
    expect(titles(ok(one, updateClass, edited(one, (p) => [p[0], { ...p[1], count: 3 }])), "Labs")).toEqual(["Lab 1", "Lab 2", "Lab 3"]);
    expect(titles(ok(s, updateClass, edited(s, (p) => [{ ...p[0], name: "Essays" }, p[1]])), "Essays")).toEqual(["Essay 1", "Essay 2", "Essay 3"]);
    expect(titles(ok(s, updateClass, edited(s, (p) => [{ ...p[0], name: "Midterm", count: 1 }, p[1]])), "Midterm")).toEqual(["Midterm"]);
  });
  it("keeps names the user typed, and never makes two the same", () => {
    let s = start();
    const partId = s.classes[0].parts[0].id;
    s = ok(s, saveAssignment, { id: idOf(s, "Quiz 1"), classId: "bio", partId, title: "Cells" });
    s = ok(s, saveAssignment, { id: idOf(s, "Quiz 2"), classId: "bio", partId, title: "Lab 3" });
    expect(titles(ok(s, updateClass, edited(s, (p) => [{ ...p[0], name: "Labs" }, p[1]])), "Labs")).toEqual(["Cells", "Lab 3", "Quiz 3"]);
    s = ok(s, saveAssignment, { classId: "bio", partId: s.classes[0].parts[1].id, title: "Practice final" });
    expect(titles(ok(s, updateClass, edited(s)), "Final exam")).toEqual(["Final exam", "Practice final"]);
  });
  it("deletes blank assignments before ones with a date, and never a graded one", () => {
    let s = busy();
    s = ok(s, saveAssignment, { id: idOf(s, "Quiz 3"), classId: "bio", partId: s.classes[0].parts[0].id, title: "Quiz 3", dueDate: "2026-12-20" });
    const smaller = edited(s, (p) => [{ ...p[0], count: 2 }, p[1]]);
    expect(deletedBy(s, s.classes[0], smaller.parts).map((a) => a.title)).toEqual(["Quiz 2"]);
    expect(titles(ok(s, updateClass, smaller), "Quizzes")).toEqual(["Quiz 1", "Quiz 3"]);
    expect(deletedBy(s, s.classes[0], edited(s, (p) => [{ ...p[0], count: 1 }, p[1]]).parts).map((a) => a.title)).toEqual(["Quiz 2", "Quiz 3"]);
    s = ok(s, setGrade, { id: idOf(s, "Quiz 2"), marks: { score: 5, outOf: 10 } });
    expect(err(s, updateClass, edited(s, (p) => [{ ...p[0], count: 1 }, p[1]])).fields?.parts).toMatch(/2 already have grades/);
  });
  it("removes a part with its assignments, unless it has grades; the tasks stay", () => {
    const s = busy();
    expect(err(s, updateClass, edited(s, (p) => [p[1]])).fields?.parts).toMatch(/Quizzes has grades/);
    const next = ok(s, updateClass, edited(s, (p) => [p[0]]));
    expect(next.assignments.map((a) => a.title)).not.toContain("Final exam");
    expect(next.tasks.find((t) => t.id === "study")).toMatchObject({ classId: "bio", typeId: "exam" });
    expect(next.tasks.every((t) => !t.assignmentId)).toBe(true);
    expect(classMinutes(next, "bio")).toBe(80);
  });
  it("fails for a class or part that is gone", () => {
    const s = start();
    expect(err(s, updateClass, { ...edited(s), id: "nope" }).error).toMatch(/no longer exists/);
    expect(err(s, updateClass, edited(s, (p) => [{ ...p[0], id: "nope" }, p[1]])).error).toMatch(/parts no longer exists/);
  });
});

describe("semesters and archiving", () => {
  const archived = (s: Snapshot) => isArchived(gradebooks(s)[0]);
  const gradeAll = (s: Snapshot) => s.assignments.reduce((next, a) => ok(next, setGrade, { id: a.id, marks: { score: 8, outOf: 10 } }), s);

  it("saves the semester with the class, and can take it off again", () => {
    const fall = { season: "fall", year: 2026 } as const;
    const s = ok(emptySnapshot(), createClass, { id: "x", ...input({ semester: fall }) });
    expect(s.classes[0].semester).toEqual(fall);
    expect(ok(s, updateClass, edited(s)).classes[0].semester).toBeUndefined();
    expect(err(s, updateClass, edited(s, undefined, { semester: { season: "fall", year: NaN } })).fields).toHaveProperty("semester");
  });
  it("archives a class once everything that counts has a grade", () => {
    let s = start();
    expect(archived(s)).toBe(false);
    s = ok(gradeAll(s), setGrade, { id: idOf(s, "Quiz 2"), marks: null });
    expect(archived(s)).toBe(false);
    expect(archived(ok(s, setExcused, { id: idOf(s, "Quiz 2"), excused: true }))).toBe(true);
    // Excusing everything is not the same as grading it.
    expect(archived(start().assignments.reduce((next, a) => ok(next, setExcused, { id: a.id, excused: true }), start()))).toBe(false);
  });
  it("brings it back when work is added", () => {
    const s = gradeAll(start());
    expect(archived(s)).toBe(true);
    expect(archived(ok(s, saveAssignment, { classId: "bio", partId: s.classes[0].parts[0].id, title: "Quiz 4" }))).toBe(false);
  });
  it("is pending once everything is completed and some grades are still to come", () => {
    const where = (s: Snapshot) => standing(gradebooks(s)[0]);
    const all = (s: Snapshot) => s.assignments.reduce((next, a) => ok(next, setCompleted, { id: a.id, completed: true }), s);
    const s = all(start());
    expect([where(emptyClass()), where(start()), where(s), where(gradeAll(s))]).toEqual(["active", "active", "pending", "archived"]);
    expect(where(ok(s, setCompleted, { id: idOf(s, "Quiz 2"), completed: false }))).toBe("active");
    expect(where(ok(s, saveAssignment, { classId: "bio", partId: s.classes[0].parts[0].id, title: "Quiz 4" }))).toBe("active");
    // Graded before there was a completed mark: without its grade it waits for one again.
    expect(where(ok(gradeAll(start()), setGrade, { id: idOf(start(), "Quiz 2"), marks: null }))).toBe("pending");
  });
});

describe("weights of single assignments", () => {
  const weights = (s: Snapshot, name = "Quizzes") => gradebooks(s)[0].parts.find((p) => p.name === name)!.assignments.map((a) => a.weight);
  const withOwn = (s: Snapshot, own: Record<string, number>) => edited(s, (p) => [{ ...p[0], weights: own }, p[1]]);

  it("saves them with the class, also for assignments that are still to be made", () => {
    const s = ok(emptySnapshot(), createClass, { id: "x", ...input({ parts: [part("Labs", 70, 9, { weights: { "new-7": 9.8, "new-8": 9.8, "new-9": 8.4 } }), part("Final", 30, 1, { weights: { "new-1": 5 } })] }) });
    expect(weights(s, "Labs")).toEqual([...Array(6).fill(undefined), 9.8, 9.8, 8.4]);
    expect(weights(s, "Final")).toEqual([undefined]); // the only one always has it all
  });
  it("changes only what is different, and leaving one out makes it even again", () => {
    const s = start();
    const next = ok(s, updateClass, withOwn(s, { [idOf(s, "Quiz 2")]: 20 }));
    expect(weights(next)).toEqual([undefined, 20, undefined]);
    expect(next.assignments.filter((a) => a.title !== "Quiz 2")).toEqual(s.assignments.filter((a) => a.title !== "Quiz 2"));
    expect(weights(ok(next, updateClass, withOwn(next, {})))).toEqual([undefined, undefined, undefined]);
  });
  it("lists what a part will have when it grows or shrinks", () => {
    const s = start();
    const quizzes = { id: s.classes[0].parts[0].id, name: "Quizzes" };
    expect(slotsOf(s, { ...quizzes, count: 2 }).map((x) => x.title)).toEqual(["Quiz 1", "Quiz 2"]);
    expect(slotsOf(s, { ...quizzes, count: 4 }).at(-1)).toEqual({ key: "new-1", title: "Quiz 4" });
    const next = ok(s, updateClass, edited(s, (p) => [{ ...p[0], count: 4, weights: { "new-1": 25 } }, p[1]]));
    expect(weights(next)).toEqual([undefined, undefined, undefined, 25]);
  });
  it("explains what is wrong", () => {
    const s = start();
    const [one, two, three] = ["Quiz 1", "Quiz 2", "Quiz 3"].map((t) => idOf(s, t));
    for (const w of [0, -1, NaN, 41]) expect(err(s, updateClass, withOwn(s, { [one]: w })).fields?.parts).toMatch(/Quizzes: enter weights above 0, up to the 40%/);
    expect(err(s, updateClass, withOwn(s, { [one]: 20, [two]: 20 })).fields?.parts).toMatch(/nothing is left/);
    expect(err(s, updateClass, withOwn(s, { [one]: 10, [two]: 10, [three]: 10 })).fields?.parts).toMatch(/don’t add up to 40%/);
    expect(weights(ok(s, updateClass, withOwn(s, { [one]: 13.3, [two]: 13.3, [three]: 13.3 })))).toEqual([13.3, 13.3, 13.3]);
  });
  it("can be set on the assignment itself, and doesn't follow it to another part by itself", () => {
    let s = start();
    const [quizzes, final] = s.classes[0].parts;
    const quiz = { id: idOf(s, "Quiz 1"), classId: "bio", partId: quizzes.id, title: "Quiz 1" };
    s = ok(s, saveAssignment, { ...quiz, weight: 25 });
    expect(weights(s)).toEqual([25, undefined, undefined]);
    expect(weights(ok(s, setGrade, { id: quiz.id, marks: { score: 8, outOf: 10 } }))[0]).toBe(25);
    expect(err(s, saveAssignment, { ...quiz, weight: 40 }).fields?.weight).toMatch(/^The weights you gave take up all 40%/);
    expect(err(s, saveAssignment, { ...quiz, weight: 0 }).fields).toHaveProperty("weight");
    const full = { ...s, assignments: s.assignments.map((a) => (a.partId === quizzes.id ? { ...a, weight: 10 } : a)) };
    expect(err(full, saveAssignment, { ...quiz, weight: 12 }).fields?.weight).toMatch(/don’t add up/);
    expect(ok(full, saveAssignment, { ...quiz, title: "Renamed", weight: 10 }).assignments[0].title).toBe("Renamed");
    expect(weights(ok(s, saveAssignment, { ...quiz, partId: final.id }), "Final exam")).toEqual([undefined, undefined]);
    expect(ok(s, saveAssignment, { id: idOf(s, "Final exam"), classId: "bio", partId: final.id, title: "Final exam", weight: 10 }).assignments.at(-1)!.weight).toBeUndefined();
  });
});

describe("deleting a class", () => {
  it("takes its assignments along, and keeps the tasks and the time on them", () => {
    const s = ok(busy(), deleteClass, { id: "bio" });
    expect([s.classes.length, s.assignments.length, s.tasks.length, s.sessions.length]).toEqual([0, 0, 5, 5]);
    expect(s.tasks.every((t) => !t.classId && !t.assignmentId)).toBe(true);
  });
});

describe("assignments and grades", () => {
  it("adds one at the end of its part, and moves one to another part", () => {
    let s = start();
    const [quizzes, final] = s.classes[0].parts;
    s = ok(s, saveAssignment, { classId: "bio", partId: quizzes.id, title: " Pop quiz ", dueDate: "2026-12-12" });
    expect(titles(s, "Quizzes")).toEqual(["Quiz 1", "Quiz 2", "Quiz 3", "Pop quiz"]);
    s = ok(s, setGrade, { id: idOf(s, "Pop quiz"), marks: { score: 9, outOf: 10 } });
    s = ok(s, saveAssignment, { id: idOf(s, "Pop quiz"), classId: "bio", partId: final.id, title: "Practice final" });
    expect(titles(s, "Final exam")).toEqual(["Final exam", "Practice final"]);
    expect(s.assignments.find((a) => a.title === "Practice final")).toMatchObject({ grade: { score: 9, outOf: 10 } });
    expect(s.assignments.find((a) => a.title === "Practice final")!.dueDate).toBeUndefined();
  });
  it("explains what is wrong", () => {
    const s = start();
    const [quizzes, final] = s.classes[0].parts;
    expect(err(s, saveAssignment, { classId: "bio", partId: quizzes.id, title: " " }).fields).toHaveProperty("title");
    expect(err(s, saveAssignment, { classId: "bio", partId: "nope", title: "x" }).fields).toHaveProperty("partId");
    expect(err(s, saveAssignment, { classId: "bio", partId: quizzes.id, title: "x", dueDate: "soon" }).fields).toHaveProperty("dueDate");
    expect(err(s, saveAssignment, { id: idOf(s, "Final exam"), classId: "bio", partId: quizzes.id, title: "x" }).fields?.partId).toMatch(/only one in Final exam/);
    expect(err(s, saveAssignment, { classId: "gone", partId: final.id, title: "x" }).error).toMatch(/class no longer exists/);
  });
  it("keeps the day of a grade when it is corrected, and forgets it when it is removed", () => {
    let s = start();
    const id = idOf(s, "Quiz 1");
    s = ok(s, setGrade, { id, marks: { score: 7, outOf: 10 } }, at("12:00", "2026-12-01"));
    s = ok(s, setGrade, { id, marks: { score: 8, outOf: 10 } }, at("12:00", "2026-12-05"));
    expect(s.assignments.find((a) => a.id === id)!.grade).toEqual({ score: 8, outOf: 10, day: "2026-12-01" });
    expect(ok(s, setGrade, { id, marks: null }).assignments.find((a) => a.id === id)!.grade).toBeUndefined();
    for (const marks of [{ score: -1, outOf: 10 }, { score: 5, outOf: 0 }, { score: NaN, outOf: 10 }, { score: 40, outOf: 20 }]) expect(err(s, setGrade, { id, marks }).error).toMatch(/18\/20/);
  });
  it("excuses one and keeps its grade", () => {
    let s = busy();
    const id = idOf(s, "Quiz 1");
    s = ok(s, setExcused, { id, excused: true });
    expect(s.assignments.find((a) => a.id === id)).toMatchObject({ excused: true, grade: { score: 8 } });
    expect(ok(s, setExcused, { id, excused: false }).assignments.find((a) => a.id === id)!.excused).toBeUndefined();
  });
  it("deletes one and can put it back with its tasks linked, but keeps at least one in a part", () => {
    let s = busy();
    expect(err(s, deleteAssignment, { id: idOf(s, "Final exam") }).error).toMatch(/only one in its part/);
    s = ok(s, saveAssignment, { classId: "bio", partId: s.classes[0].parts[1].id, title: "Oral exam" });
    const assignment = s.assignments.find((a) => a.title === "Final exam")!;
    const gone = ok(s, deleteAssignment, { id: assignment.id });
    expect(gone.tasks.filter((t) => t.assignmentId)).toEqual([]);
    const back = ok(gone, restoreAssignment, { assignment, taskIds: ["study", "practice"] });
    expect(back.tasks.filter((t) => t.assignmentId === assignment.id).map((t) => t.id)).toEqual(["study", "practice"]);
    expect(err(back, restoreAssignment, { assignment, taskIds: [] }).error).toMatch(/already back/);
    expect(err(ok(gone, deleteClass, { id: "bio" }), restoreAssignment, { assignment, taskIds: [] }).error).toMatch(/no longer exists/);
  });
});

describe("time on classes", () => {
  it("adds up every task that counts, with a subtask following its parent, each once", () => {
    const s = busy();
    const final = idOf(s, "Final exam");
    expect(assignmentTasks(s, final).map((t) => t.id)).toEqual(["study", "practice", "notes"]);
    expect(assignmentMinutes(s, final)).toBe(75);
    expect(classMinutes(s, "bio")).toBe(80);
    expect(assignmentType(s, final)).toBe("exam");
  });
  it("lets a subtask count for something else than its parent", () => {
    const s = busy();
    const quiz = idOf(s, "Quiz 2");
    const moved = { ...s, tasks: s.tasks.map((t) => (t.id === "notes" ? { ...t, classId: "bio", assignmentId: quiz } : t)) };
    expect(assignmentMinutes(moved, quiz)).toBe(10);
    expect(assignmentMinutes(moved, idOf(s, "Final exam"))).toBe(65);
    expect(classMinutes(moved, "bio")).toBe(80);
  });
  it("asks for a grade once it is marked completed, whatever its due date", () => {
    let s = busy();
    const final = () => s.assignments.find((a) => a.title === "Final exam")!;
    s = ok(s, saveAssignment, { id: final().id, classId: "bio", partId: final().partId, title: "Final exam", dueDate: "2026-11-10" });
    expect(isWaitingForGrade(final())).toBe(false);
    s = ok(s, setCompleted, { id: final().id, completed: true }, at("2:00", "2026-12-05"));
    expect(final().completedDay).toBe("2026-12-04"); // before 4:00 AM is still the day before
    expect(isWaitingForGrade(final())).toBe(true);
    s = ok(s, setCompleted, { id: final().id, completed: true }, at("12:00", "2026-12-08"));
    s = ok(s, saveAssignment, { id: final().id, classId: "bio", partId: final().partId, title: "Final exam", dueDate: "2026-11-12" });
    expect(final().completedDay).toBe("2026-12-04"); // marking or editing it again keeps the day
    expect(isWaitingForGrade({ ...final(), excused: true })).toBe(false);
    s = ok(s, setCompleted, { id: final().id, completed: false });
    expect(isWaitingForGrade(final())).toBe(false);
    expect(err(s, setCompleted, { id: "gone", completed: true }).error).toMatch(/no longer exists/);
  });
  it("compares with the usual time for graded work of the same type", () => {
    let s = busy();
    const quizzes = ["Quiz 1", "Quiz 2", "Quiz 3"].map((t) => idOf(s, t));
    s = { ...s, tasks: [...s.tasks, ...quizzes.map((id, i) => task(`q${i}`, { classId: "bio", assignmentId: id, typeId: "quiz" }))], sessions: [...s.sessions, ...quizzes.map((_, i) => session(`qs${i}`, `q${i}`, 1, { workedMinutes: 30 + i * 20 }))] };
    s = ok(s, setGrade, { id: quizzes[1], marks: { score: 9, outOf: 10 } });
    expect(usualMinutes(s, "quiz", quizzes[2])).toEqual({ minutes: 40, count: 2 });
    expect(usualMinutes(s, "quiz", quizzes[0])).toEqual({ minutes: 50, count: 1 });
    expect(usualMinutes(s, "exam", quizzes[0])).toBeNull();
  });
});

describe("the class boxes on a task", () => {
  const form = (extra: Partial<TaskInput> = {}): TaskInput => ({ title: "Read chapter 9", dueDate: "2026-12-12", estimateMinutes: 60, categoryIds: [], tagIds: [], ...extra });
  const edit = (extra: Partial<TaskEdit> = {}): TaskEdit => ({ taskId: "study", title: "study", dueDate: "2026-12-10", categoryIds: [], tagIds: [], ...extra });
  const find = (s: Snapshot, title: string) => s.tasks.find((t) => t.title === title)!;

  it("saves the class, and what the task counts for", () => {
    const s = busy();
    const quiz = idOf(s, "Quiz 2");
    expect(find(ok(s, createTask, form({ link: { classId: "bio", assignmentId: quiz } })), "Read chapter 9")).toMatchObject({ classId: "bio", assignmentId: quiz });
    expect(find(ok(s, createTask, form({ link: { classId: "bio" } })), "Read chapter 9")).toMatchObject({ classId: "bio", assignmentId: undefined });
    expect(find(ok(s, createTask, form()), "Read chapter 9").classId).toBeUndefined();
    expect(find(ok(s, createTask, form({ link: { assignmentId: quiz } })), "Read chapter 9").assignmentId).toBeUndefined(); // nothing without a class
  });
  it("makes a new assignment with the task when asked, in one go", () => {
    let s = busy();
    const quizzes = s.classes[0].parts[0].id;
    s = ok(s, createTask, form({ title: " Quiz on cells ", link: { classId: "bio", newIn: quizzes } }));
    expect(titles(s, "Quizzes")).toEqual(["Quiz 1", "Quiz 2", "Quiz 3", "Quiz on cells"]);
    const made = s.assignments.find((a) => a.title === "Quiz on cells")!;
    expect(made).toMatchObject({ classId: "bio", partId: quizzes, dueDate: "2026-12-12" });
    expect(find(s, "Quiz on cells").assignmentId).toBe(made.id);
    const before = busy();
    const bad = err(before, createTask, form({ estimateMinutes: 0, link: { classId: "bio", newIn: before.classes[0].parts[0].id } }));
    expect(Object.keys(bad.fields!)).toEqual(["estimateMinutes"]); // and nothing is saved
  });
  it("explains a class, assignment or part that is gone or full", () => {
    const s = busy();
    const quizzes = s.classes[0].parts[0].id;
    const fields = (link: TaskInput["link"], extra: Partial<TaskInput> = {}, snap = s) => err(snap, createTask, form({ link, ...extra })).fields;
    expect(fields({ classId: "gone" })).toEqual({ classId: "That class no longer exists." });
    expect(fields({ classId: "bio", assignmentId: "gone" })?.assignmentId).toMatch(/no longer exists/);
    expect(fields({ classId: "bio", newIn: "gone" })?.assignmentId).toMatch(/no longer exists/);
    expect(fields({ classId: "bio", newIn: quizzes }, { title: "x".repeat(81) })?.assignmentId).toMatch(/80 characters/);
    const full = ok(s, updateClass, edited(s, (p) => [{ ...p[0], count: 40 }, p[1]]));
    expect(fields({ classId: "bio", newIn: quizzes }, {}, full)?.assignmentId).toMatch(/already has 40/);
    const other = ok(s, createClass, { id: "his", ...input({ name: "History" }) });
    expect(fields({ classId: "his", assignmentId: idOf(s, "Quiz 2") }, {}, other)?.assignmentId).toMatch(/no longer exists/);
  });
  it("changes and clears them when editing, and keeps them when the form leaves them out", () => {
    const s = busy();
    const quiz = idOf(s, "Quiz 2");
    const link = (e: Partial<TaskEdit>) => { const t = ok(s, updateTask, edit(e)).tasks.find((x) => x.id === "study")!; return [t.classId, t.assignmentId]; };
    expect(link({ link: { classId: "bio", assignmentId: quiz } })).toEqual(["bio", quiz]);
    expect(link({ link: { classId: "bio" } })).toEqual(["bio", undefined]);
    expect(link({ link: {} })).toEqual([undefined, undefined]);
    expect(link({})).toEqual(["bio", idOf(s, "Final exam")]);
  });
  it("still saves a task whose class is gone, when that isn't what changed", () => {
    const s = busy();
    const lost = { ...s, classes: [] as SchoolClass[], assignments: [] };
    expect(ok(lost, updateTask, edit({ title: "Renamed", link: { classId: "bio", assignmentId: idOf(s, "Final exam") } })).tasks[0].title).toBe("Renamed");
  });
  it("keeps a subtask's time in the class when only its parent is deleted", () => {
    const s = busy();
    const final = idOf(s, "Final exam");
    const next = ok(s, deleteTask, { taskId: "study" });
    expect(next.tasks.find((t) => t.id === "notes")).toMatchObject({ parentId: undefined, classId: "bio", assignmentId: final });
    expect(assignmentTasks(next, final).map((t) => t.id)).toEqual(["practice", "notes"]);
    const own = { ...s, tasks: s.tasks.map((t) => (t.id === "notes" ? { ...t, classId: "bio" } : t)) };
    expect(ok(own, deleteTask, { taskId: "study" }).tasks.find((t) => t.id === "notes")!.assignmentId).toBeUndefined(); // its own choice stays
  });
  it("suggests the task type that part of the class had last", () => {
    const s = busy();
    const [quizzes, final] = s.classes[0].parts.map((p) => p.id);
    expect(partType(s, final)).toBe("exam");
    expect(partType(s, quizzes)).toBeUndefined();
    const typed = { ...s, tasks: [...s.tasks, task("q1", { classId: "bio", assignmentId: idOf(s, "Quiz 1"), typeId: "old" }), task("q2", { classId: "bio", assignmentId: idOf(s, "Quiz 2"), typeId: "new" })] };
    expect(partType(typed, quizzes)).toBe("new");
  });
});

describe("the rest of Aoi", () => {
  it("keeps a task's class when the task is edited", () => {
    const s = busy();
    const { title, dueDate, categoryIds, tagIds, typeId } = s.tasks[0];
    const next = ok({ ...s, tasks: s.tasks.filter((t) => t.id !== "notes") }, updateTask, { taskId: "study", title: `${title}!`, dueDate, categoryIds, tagIds, typeId });
    expect(next.tasks.find((t) => t.id === "study")).toMatchObject({ title: "study!", classId: "bio", assignmentId: idOf(s, "Final exam") });
  });
  it("finds and removes links to classes and assignments that are gone", () => {
    const s = busy();
    expect(brokenLinks(s).tasks).toBe(0);
    const noAssignments = { ...s, assignments: [] };
    expect(brokenLinks(noAssignments).tasks).toBe(2);
    expect(ok(noAssignments, removeBrokenLinks, undefined).tasks.map((t) => [t.classId, t.assignmentId])).toEqual([["bio", undefined], ["bio", undefined], [undefined, undefined], ["bio", undefined], [undefined, undefined]]);
    const fixed = ok({ ...s, classes: [] as SchoolClass[] }, removeBrokenLinks, undefined);
    expect(fixed.tasks.every((t) => !t.classId && !t.assignmentId)).toBe(true);
    expect(fixed.tasks.find((t) => t.id === "study")!.typeId).toBe("exam");
  });
  it("clears classes with everything else", () => {
    const s = ok(busy(), clearAllData, undefined);
    expect([s.classes, s.assignments]).toEqual([[], []]);
    expect(isEmptyData(s)).toBe(true);
  });
});
