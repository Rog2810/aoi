import { describe, expect, it } from "vitest";
import { createClass, saveAssignment, setCompleted, setExcused, setGrade } from "../../src/core/commands/classes";
import { createTask, updateTask } from "../../src/core/commands/tasks";
import { average, gradebooks } from "../../src/core/grades";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { compareByTime, dayAxis, gradeAxis, gradePoints, timeAxis, type Point } from "../../src/features/classes/chart";
import { activeGroups, choiceOf, classAttendance, classChoices, classGroups, classUrl, comingUp, countChoices, decimal, fillFrom, findAssignment, goalNote, inSentence, linkFrom, nextClassColor, nextSemester, numberOf, ownWeightsNote, roughDuration, semesterChoices, semesterFrom, semesterValue, standingNote, taskNote, taskStart, titleList, waitingForGrades, weightNote } from "../../src/features/classes/view";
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

describe("the note under single weights", () => {
  it("says what the typed ones leave for the others", () => {
    expect(ownWeightsNote(70, 9, 0, [])).toMatch(/^7\.8% each/);
    expect(ownWeightsNote(70, 9, 0, [9.8, 9.8, 8.4])).toBe("The other 6 get 7% each.");
    expect(ownWeightsNote(70, 10, 1, [9.8, 9.8, 8.4])).toBe("The other 7 get 7% each.");
    expect(ownWeightsNote(70, 2, 0, [30])).toBe("The other one gets 40%.");
    expect(ownWeightsNote(70, 3, 0, [30, 40])).toBe("Nothing is left for the other one.");
  });
  it("says when they don't fit", () => {
    expect(ownWeightsNote(70, 2, 0, [30, 40])).toBe("They add up to 70%.");
    expect(ownWeightsNote(40, 3, 0, [13.3, 13.3, 13.3])).toBe("They add up to 39.9%, near enough to 40%.");
    expect(ownWeightsNote(40, 2, 0, [20, 18])).toBe("They add up to 38%, not 40%. Empty one to let it take the rest.");
    expect(ownWeightsNote(40, 3, 1, [20, 20, 20])).toBe("They fit the part’s 40%.");
    for (const bad of [0, 98, NaN]) expect(ownWeightsNote(70, 9, 0, [bad])).toBe("Use weights above 0, up to 70%.");
    expect(ownWeightsNote(NaN, 9, 0, [5])).toMatch(/whole part a weight first/);
  });
});

describe("the lists on the Classes page", () => {
  it("sorts dated work into coming up and waiting for a grade", () => {
    let s = due(due(due(start(), "Lab 1", "2026-11-20"), "Final exam", "2026-12-15"), "Essay", today);
    expect(comingUp(gradebooks(s)).map((x) => x.assignment.title)).toEqual(["Lab 1", "Essay", "Final exam"]); // Lab 2 has no date
    expect(waitingForGrades(gradebooks(s))).toEqual([]);
    s = ok(s, setCompleted, { id: idOf(s, "Lab 1"), completed: true });
    expect(comingUp(gradebooks(s)).map((x) => x.assignment.title)).toEqual(["Essay", "Final exam"]);
    expect(waitingForGrades(gradebooks(s)).map((x) => x.assignment.title)).toEqual(["Lab 1"]);
    s = ok(s, setGrade, { id: idOf(s, "Lab 1"), marks: { score: 9, outOf: 10 } });
    s = ok(s, setExcused, { id: idOf(s, "Essay"), excused: true });
    expect(waitingForGrades(gradebooks(s))).toEqual([]);
    expect(comingUp(gradebooks(s)).map((x) => x.assignment.title)).toEqual(["Final exam"]);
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

describe("attendance over a whole class", () => {
  const time = { weekday: 2, startMinute: 600, endMinute: 660 } as const;
  const meetings = [{ ...time, id: "a", kind: "lecture" }, { ...time, id: "b", kind: "lecture" }, { ...time, id: "c", kind: "lab" }] as const;
  const attendance = [{ meetingId: "a", date: today, how: "early" }, { meetingId: "b", date: today, how: "late" }, { meetingId: "b", date: "2026-11-24", how: "early" }, { meetingId: "c", date: today, how: "missed" }] as const;
  it("adds up every time of the class, and splits them by kind", () => {
    expect(classAttendance({ meetings: [...meetings], attendance: [...attendance] })).toEqual({
      total: 4,
      shares: [{ how: "early", count: 2, percent: 50 }, { how: "late", count: 1, percent: 25 }, { how: "missed", count: 1, percent: 25 }],
      kinds: [{ kind: "lecture", text: "2 early · 1 late" }, { kind: "lab", text: "1 missed" }],
    });
  });
  it("leaves out a cancelled day of that time only", () => {
    const r = classAttendance({ meetings: [...meetings], attendance: [...attendance], cancelled: [{ meetingId: "a", date: today }] });
    expect([r?.total, r?.kinds[0].text]).toEqual([3, "1 early · 1 late"]);
  });
  it("has no split with one kind, and nothing without marks", () => {
    expect(classAttendance({ meetings: [meetings[0]], attendance: [attendance[0]] })).toMatchObject({ total: 1, kinds: [] });
    expect(classAttendance({ meetings: [...meetings] })).toBeNull();
    expect(classAttendance({ meetings: [...meetings], attendance: [attendance[0]], cancelled: [{ meetingId: "a", date: today }] })).toBeNull();
  });
});

describe("semesters and the archive", () => {
  /** History has its only grade, so it is archived. */
  const graded = () => ok(start(), setGrade, { id: idOf(start(), "Essay"), marks: { score: 7, outOf: 10 } });
  const add = (s: Snapshot, id: string, season: "winter" | "fall", year: number) => ok(s, createClass, { id, name: id, color: "sage", semester: { season, year }, parts: [{ name: "Exam", weight: 100, count: 1, dropLowest: 0 }] });
  const labels = (s: Snapshot, by: "semester" | "year") => classGroups(gradebooks(s), by).map((g) => [g.label, g.books.map((b) => b.id)]);

  it("groups classes by semester or year, the latest first", () => {
    const s = add(add(add(graded(), "a", "winter", 2026), "b", "fall", 2026), "c", "fall", 2025);
    expect(labels(s, "semester")).toEqual([["Fall 2026", ["b"]], ["Winter 2026", ["a"]], ["Fall 2025", ["c"]], ["No semester yet", ["bio", "his"]]]);
    expect(labels(s, "year")).toEqual([["2026", ["b", "a"]], ["2025", ["c"]], ["No semester yet", ["bio", "his"]]]);
  });
  it("puts archived classes after the others of their semester", () => {
    let s = add(add(emptySnapshot(), "a", "fall", 2026), "b", "fall", 2026);
    s = ok(s, setGrade, { id: s.assignments.find((a) => a.classId === "a")!.id, marks: { score: 7, outOf: 10 } });
    expect(labels(s, "semester")).toEqual([["Fall 2026", ["b", "a"]]]);
    expect(nextSemester(s)).toEqual({ season: "fall", year: 2026 });
    expect(nextSemester(graded())).toBeUndefined();
  });
  it("offers semesters around today, and keeps an older one that was chosen", () => {
    const old = { season: "spring", year: 2010 } as const;
    expect(semesterChoices(today).slice(0, 2)).toEqual([{ value: "", label: "None" }, { value: "2027-fall", label: "Fall 2027" }]);
    expect(semesterChoices(today, old).at(-1)).toEqual({ value: "2010-spring", label: "Spring 2010" });
    expect(semesterFrom(semesterValue(old))).toEqual(old);
    expect(semesterFrom(semesterValue(undefined))).toBeUndefined();
  });
  it("says when a grade archives a class, and when it comes back", () => {
    const [before, after] = [start(), graded()];
    const his = (s: Snapshot) => gradebooks(s).find((b) => b.id === "his")!;
    expect(standingNote(his(before), after)).toBe("That was the last grade, so History is archived with 70%.");
    expect(standingNote(his(after), before)).toBe("History is active again.");
    expect(standingNote(his(after), after)).toBeNull();
  });
  it("lists the classes that only wait for grades under their own heading", () => {
    const before = start();
    const after = ok(before, setCompleted, { id: idOf(before, "Essay"), completed: true });
    const shown = (s: Snapshot) => activeGroups(gradebooks(s)).map((g) => [g.label, ...g.books.map((b) => b.name)]);
    expect(shown(before)).toEqual([["Active", "Biology", "History"]]);
    expect(shown(after)).toEqual([["Active", "Biology"], ["Grades pending", "History"]]);
    expect(shown(graded())).toEqual([["Active", "Biology"]]);
    const his = (s: Snapshot) => gradebooks(s).find((b) => b.id === "his")!;
    expect(standingNote(his(before), after)).toBe("Nothing is left to do in History, so it moves to Grades pending.");
    expect(standingNote(his(graded()), after)).toBe("History is back in Grades pending.");
    expect(standingNote(his(after), before)).toBe("History is active again.");
  });
  it("offers a task only classes that aren't archived, besides the one it has", () => {
    expect(classChoices(graded()).map((c) => c.label)).toEqual(["None", "Biology"]);
    expect(classChoices(graded(), undefined, "his").map((c) => c.label)).toEqual(["None", "Biology", "History"]);
  });
});

describe("the class boxes in the task forms", () => {
  const partId = (s: Snapshot, name: string) => s.classes.flatMap((c) => c.parts).find((p) => p.name === name)!.id;

  it("offers ungraded work, a new one in each part, then what is graded or excused", () => {
    let s = ok(start(), setGrade, { id: idOf(start(), "Lab 1"), marks: { score: 9, outOf: 10 } });
    expect(countChoices(s, "bio").map((c) => [c.label, c.hint])).toEqual([
      ["Not graded", undefined], ["Lab 2", "25%"], ["Final exam", "50%"], ["New one in Labs", undefined], ["New one in Final exam", undefined], ["Lab 1", "Graded 90%"],
    ]);
    s = ok(s, setExcused, { id: idOf(s, "Lab 2"), excused: true });
    expect(countChoices(s, "bio").find((c) => c.label === "Lab 2")?.hint).toBe("Excused");
    expect(countChoices(s, "gone")).toHaveLength(1);
  });
  it("says which class a subtask gets from its parent", () => {
    const s = start();
    expect(classChoices(s).map((c) => c.label)).toEqual(["None", "Biology", "History"]);
    expect(classChoices(s, task("p", { classId: "his" }))[0].label).toBe("Same as parent (History)");
    expect(classChoices(s, task("p"))[0].label).toBe("None");
  });
  it("turns the boxes into a link and back", () => {
    expect(linkFrom({ classId: "", countsFor: "x" })).toEqual({});
    expect(linkFrom({ classId: "bio", countsFor: "" })).toEqual({ classId: "bio", assignmentId: undefined });
    expect(linkFrom({ classId: "bio", countsFor: "a1" })).toEqual({ classId: "bio", assignmentId: "a1" });
    expect(linkFrom({ classId: "bio", countsFor: countChoices(start(), "bio").find((c) => c.label === "New one in Labs")!.value })).toEqual({ classId: "bio", newIn: partId(start(), "Labs") });
    expect(choiceOf(task("t"))).toEqual({ classId: "", countsFor: "" });
  });
  it("saves the same link again when a task is edited while Classes is hidden", () => {
    let s = start();
    const lab = idOf(s, "Lab 1");
    s = { ...s, settings: { ...s.settings, showClasses: false }, tasks: [task("t", { classId: "bio", assignmentId: lab }), task("sub", { parentId: "t" })] };
    for (const t of s.tasks) {
      // What the Edit form sends: every field from the task, its hidden boxes included.
      const next = ok(s, updateTask, { taskId: t.id, title: "New", dueDate: t.dueDate, categoryIds: [], tagIds: [], parentId: t.parentId, link: linkFrom(choiceOf(t)) });
      expect(next.tasks.find((x) => x.id === t.id)).toMatchObject({ title: "New", classId: t.classId, assignmentId: t.assignmentId });
    }
  });
  it("starts a task from an assignment", () => {
    let s = due(due(start(), "Lab 1", "2026-11-20"), "Lab 2", "2026-12-08");
    s = { ...s, tasks: [task("a", { classId: "bio", assignmentId: idOf(s, "Lab 1"), typeId: "report" })] };
    const from = (title: string) => taskStart(s, s.assignments.find((a) => a.title === title)!, today);
    expect(from("Lab 2")).toEqual({ title: "Lab 2", classId: "bio", countsFor: idOf(s, "Lab 2"), dueDate: "2026-12-08", typeId: "report" });
    expect(from("Lab 1").dueDate).toBeUndefined(); // already past
    expect(from("Final exam").title).toBe("Study for final exam");
    expect(fillFrom(s, `new:${partId(s, "Labs")}`, today)).toEqual({ dueDate: undefined, typeId: "report" });
    expect(fillFrom(s, "", today)).toEqual({ dueDate: undefined, typeId: undefined });
    const { title, classId, countsFor } = from("Final exam");
    const made = ok(s, createTask, { title, dueDate: today, estimateMinutes: 60, categoryIds: [], tagIds: [], link: linkFrom({ classId, countsFor }) });
    expect(made.tasks.at(-1)).toMatchObject({ classId: "bio", assignmentId: idOf(s, "Final exam") });
  });
  it("links to a class, or to one of its assignments", () => {
    expect(classUrl("bio")).toBe("/classes?class=bio");
    expect(classUrl("bio", "a&1")).toBe("/classes?class=bio&assignment=a%261");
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
