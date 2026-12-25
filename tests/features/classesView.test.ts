import { describe, expect, it } from "vitest";
import { createClass, saveAssignment, setExcused, setGrade } from "../../src/core/commands/classes";
import { average, gradebooks } from "../../src/core/grades";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { compareByTime, dayAxis, gradeAxis, gradePoints, timeAxis, type Point } from "../../src/features/classes/chart";
import { comingUp, decimal, findAssignment, goalNote, inSentence, nextClassColor, numberOf, roughDuration, taskNote, titleList, waitingForGrades, weightNote } from "../../src/features/classes/view";
import { ok, session, task } from "../core/helpers";

const today = "2026-12-01";
const idOf = (s: Snapshot, title: string) => s.assignments.find((a) => a.title === title)!.id;
const due = (s: Snapshot, title: string, dueDate: string) => {
  const a = s.assignments.find((x) => x.title === title)!;
  return ok(s, saveAssignment, { id: a.id, classId: a.classId, partId: a.partId, title, dueDate });
};
/** Two classes: Biology (two labs, a final) and History (an essay). */
const start = () => {
  let s = ok(emptySnapshot(), createClass, { id: "bio", name: "Biology", color: "slate", goal: 80, parts: [{ name: "Labs", weight: 50, count: 2, dropLowest: 0 }, { name: "Final exam", weight: 50, count: 1, dropLowest: 0 }] });
  s = ok(s, createClass, { id: "his", name: "History", color: "clay", parts: [{ name: "Essay", weight: 100, count: 1, dropLowest: 0 }] });
  return s;
};

describe("the lists on the Classes page", () => {
  it("sorts dated work into coming up and waiting for a grade", () => {
    let s = due(due(due(start(), "Lab 1", "2026-11-20"), "Final exam", "2026-12-15"), "Essay", today);
    expect(comingUp(gradebooks(s), today).map((x) => x.assignment.title)).toEqual(["Essay", "Final exam"]); // Lab 2 has no date
    expect(waitingForGrades(s, gradebooks(s), today).map((x) => x.assignment.title)).toEqual(["Lab 1"]);
    s = ok(s, setGrade, { id: idOf(s, "Lab 1"), marks: { score: 9, outOf: 10 } });
    s = ok(s, setExcused, { id: idOf(s, "Essay"), excused: true });
    expect(waitingForGrades(s, gradebooks(s), today)).toEqual([]);
    expect(comingUp(gradebooks(s), today).map((x) => x.assignment.title)).toEqual(["Final exam"]);
  });
  it("finds an assignment with its part and class", () => {
    const s = start();
    expect(findAssignment(s, idOf(s, "Lab 2"))).toMatchObject({ part: { name: "Labs" }, book: { name: "Biology" } });
    expect(findAssignment(s, "gone")).toBeUndefined();
  });
  it("says what a class's goal asks of the biggest thing left", () => {
    let s = start();
    const note = (n = 0) => { const b = gradebooks(s)[n]; return goalNote(b, average(b)); };
    expect(note()).toEqual({ kind: "no-grades" });
    s = ok(s, setGrade, { id: idOf(s, "Lab 1"), marks: { score: 70, outOf: 100 } });
    expect(note()).toEqual({ kind: "need", percent: 90, on: "final exam" });
    s = ok(s, setGrade, { id: idOf(s, "Essay"), marks: { score: 70, outOf: 100 } });
    expect(note(1)).toEqual({ kind: "no-goal" });
    for (const title of ["Lab 2", "Final exam"]) s = ok(s, setGrade, { id: idOf(s, title), marks: { score: 70, outOf: 100 } });
    expect(note()).toEqual({ kind: "all-graded" });
  });
  it("counts the tasks behind an assignment", () => {
    const s = start();
    const lab = s.assignments.find((a) => a.title === "Lab 1")!;
    const link = { classId: "bio", assignmentId: lab.id };
    expect([[], [task("a", link)], [task("a", link), task("b", link)]].map((tasks) => taskNote({ ...s, tasks }, lab))).toEqual(["no task yet", "has a task", "has 2 tasks"]);
  });
});

describe("words and numbers", () => {
  it("writes grades with at most one decimal, and reads typed ones", () => {
    expect([80.96, 86.25, 90, 0].map(decimal)).toEqual(["81", "86.3", "90", "0"]);
    expect(numberOf(" 12,5 ")).toBe(12.5);
    expect(numberOf(" ")).toBeNaN();
    expect(numberOf("ten")).toBeNaN();
    expect(["Final exam", "GIS project", "essay"].map(inSentence)).toEqual(["final exam", "GIS project", "essay"]);
    expect([45, 160, 875].map(roughDuration)).toEqual(["45 min", "2 h 40 min", "15 h"]);
  });
  it("explains weights that don't add up", () => {
    expect(weightNote(100)).toBe("Adds up to 100%.");
    expect(weightNote(95)).toMatch(/^5% is missing.*worked out of 95\.$/);
    expect(weightNote(112.5)).toMatch(/^That’s 12\.5% too much.*worked out of 112\.5\.$/);
  });
  it("lists a few names, then how many more", () => {
    const all = start().assignments;
    const list = (n: number) => titleList(Array.from({ length: n }, (_, i) => ({ ...all[0], title: `Q${i + 1}` })));
    expect([1, 2, 4, 6].map(list)).toEqual(["Q1", "Q1 and Q2", "Q1, Q2, Q3 and Q4", "Q1, Q2, Q3 and 3 more"]);
  });
  it("gives a new class a colour no other class has", () => {
    expect(nextClassColor(emptySnapshot())).toBe("slate");
    expect(nextClassColor(start())).toBe("sage");
  });
});

describe("the chart", () => {
  it("draws every graded assignment that counts, with the time on it", () => {
    let s = due(start(), "Lab 1", "2026-11-20");
    for (const title of ["Lab 1", "Lab 2", "Essay"]) s = ok(s, setGrade, { id: idOf(s, title), marks: { score: 8, outOf: 10 } });
    s = ok(s, setExcused, { id: idOf(s, "Lab 2"), excused: true });
    s = { ...s, tasks: [task("write", { classId: "bio", assignmentId: idOf(s, "Lab 1"), typeId: "lab" })], sessions: [session("a", "write", 1, { workedMinutes: 90 })] };
    expect(gradePoints(s)).toMatchObject([{ title: "Lab 1", classId: "bio", typeId: "lab", minutes: 90, percent: 80, day: "2026-11-20" }, { title: "Essay", classId: "his", minutes: 0, day: today }]);
  });
  it("keeps every grade and the goal inside the scale", () => {
    expect(gradeAxis([78, 92], 85)).toMatchObject({ from: 70, to: 100 });
    expect(gradeAxis([55, 92], 85)).toMatchObject({ from: 50, to: 100 });
    const low = gradeAxis([3, 104]);
    expect(low).toMatchObject({ from: 0, to: 110 });
    expect(low.ticks.map((t) => t.at)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(gradeAxis([])).toMatchObject({ from: 70, to: 100 });
  });
  it("picks round steps for hours, and covers the longest", () => {
    expect(timeAxis([30]).ticks.map((t) => t.label)).toEqual(["0", "0.5", "1"]);
    expect(timeAxis([190, 560]).to).toBe(10);
    for (const minutes of [0, 61, 400, 4000, 50000]) {
      const a = timeAxis([minutes]);
      expect(a.to * 60).toBeGreaterThanOrEqual(minutes);
      expect(a.ticks.length).toBeLessThanOrEqual(10);
    }
    expect(dayAxis([today], today)).toMatchObject({ from: -3, to: 3 });
  });
  it("compares the longer half with the shorter half, once there are enough", () => {
    const p = (minutes: number, percent: number): Point => ({ id: `${minutes}`, title: "", classId: "c", className: "", minutes, percent, day: today });
    expect(compareByTime([p(10, 50), p(20, 60), p(30, 70)])).toBeNull();
    expect(compareByTime([p(10, 50), p(20, 60), p(30, 70), p(40, 90), p(0, 10)])).toEqual({ minutes: 25, longer: { average: 80, count: 2 }, shorter: { average: 55, count: 2 } });
    expect(compareByTime([p(20, 50), p(20, 60), p(20, 70), p(20, 90)])).toBeNull(); // all the same length
  });
});
