import { describe, expect, it } from "vitest";
import {
  average, biggestLeft, countedAverage, droppedIds, expected, finalIfAll, finalWith, gradebook, marksText, neededOn, neededOnAll, ownWeightsFit, parseMarks, partAverage, range, replacedGrades, ungraded, weightTotal, worth,
  type Gradebook,
} from "../../src/core/grades";
import type { Assignment, SchoolClass } from "../../src/core/model";

const stamp = { createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", rev: 1 };

/** A class from [part name, weight, how many lowest are dropped, marks]. Marks: "18/20", null = not graded, "x" = excused. */
function book(goal: number | undefined, parts: [string, number, number, (string | null)[]][]): Gradebook {
  const c: SchoolClass = { id: "c", ...stamp, name: "Class", color: "sage", goal, order: 1, parts: parts.map(([name, weight, dropLowest]) => ({ id: name, name, weight, dropLowest })) };
  const assignments = parts.flatMap(([name, , , marks]) => marks.map((m, i): Assignment => {
    const read = m && m !== "x" ? parseMarks(m)! : null;
    return { id: `${name}${i + 1}`, ...stamp, classId: "c", partId: name, title: `${name} ${i + 1}`, order: i + 1, excused: m === "x" || undefined, grade: read ? { ...read, day: "2026-12-01" } : undefined };
  }));
  return gradebook(c, assignments);
}

const biology = () => book(85, [
  ["Labs", 25, 1, ["39/50", "41/50", "44/50", null, null]],
  ["Quizzes", 15, 1, ["7/10", "8/10", "9/10", "6/10", null, null]],
  ["Midterm", 25, 0, ["62/80"]],
  ["Final", 35, 0, [null]],
]);

describe("the average so far", () => {
  it("counts only graded work, by weight, after dropping the lowest of each part", () => {
    // Labs: 82 and 88 count (85). Quizzes: 70, 80 and 90 (80). Midterm: 77.5.
    const b = biology();
    expect(partAverage(b.parts[0])).toBeCloseTo(85);
    expect(partAverage(b.parts[1])).toBeCloseTo(80);
    expect(average(b)).toBeCloseTo((25 * 85 + 15 * 80 + 25 * 77.5) / 65);
    expect([...droppedIds(b)].sort()).toEqual(["Labs1", "Quizzes4"]);
  });
  it("is empty before the first grade, not zero", () => {
    expect(average(book(80, [["Final", 100, 0, [null]]]))).toBeNull();
  });
  it("always counts at least one grade, even when more are dropped than are in", () => {
    const b = book(undefined, [["Quizzes", 100, 2, ["6/10", null, null]]]);
    expect(average(b)).toBeCloseTo(60);
    expect(droppedIds(b).size).toBe(0);
  });
  it("divides by the real total when the weights don't add up to 100", () => {
    const b = book(undefined, [["Essays", 40, 0, ["84"]], ["Final", 55, 0, ["70"]]]);
    expect(weightTotal(b.parts)).toBe(95);
    expect(average(b)).toBeCloseTo((40 * 84 + 55 * 70) / 95);
    expect(weightTotal([{ weight: 33.3 }, { weight: 33.3 }, { weight: 33.4 }])).toBe(100);
  });
});

describe("excused work", () => {
  it("shares its weight within its part, or with the other parts when the whole part is excused", () => {
    const some = book(undefined, [["Labs", 40, 0, ["80", "x", null]], ["Final", 60, 0, [null]]]);
    expect(worth(some, some.parts[0], some.parts[0].assignments[0])).toBeCloseTo(20);
    expect(worth(some, some.parts[1], some.parts[1].assignments[0])).toBeCloseTo(60);
    const whole = book(undefined, [["Labs", 40, 0, ["80"]], ["Midterm", 20, 0, ["x"]], ["Final", 40, 0, [null]]]);
    expect(worth(whole, whole.parts[1], whole.parts[1].assignments[0])).toBe(0);
    expect(worth(whole, whole.parts[2], whole.parts[2].assignments[0])).toBeCloseTo(50);
    expect(finalWith(whole, { Final1: 60 })).toBeCloseTo(70);
    expect(ungraded(whole).map((x) => x.assignment.id)).toEqual(["Final1"]);
  });
  it("leaves everything alone when nothing is left to count", () => {
    const b = book(80, [["Final", 100, 0, ["x"]]]);
    expect(average(b)).toBeNull();
    expect(finalWith(b)).toBeNull();
    expect(biggestLeft(b)).toBeNull();
    expect(range(b)).toEqual({ min: 0, max: 100 });
  });
});

describe("weights of single assignments", () => {
  /** The class with own weights, by assignment id. */
  const own = (b: Gradebook, weights: Record<string, number>): Gradebook => ({ ...b, parts: b.parts.map((p) => ({ ...p, assignments: p.assignments.map((a) => ({ ...a, weight: weights[a.id] })) })) });
  const worths = (b: Gradebook, i = 0) => b.parts[i].assignments.map((a) => Math.round(worth(b, b.parts[i], a) * 100) / 100);
  const labs = (marks: (string | null)[], drop = 0) => book(80, [["Labs", 70, drop, marks], ["Final", 30, 0, [null]]]);
  const nine = { Labs7: 9.8, Labs8: 9.8, Labs9: 8.4 };

  it("lets the others share what is left: 9 labs for 70%, two of 9.8% and one of 8.4%, leave 7% for each of the other six", () => {
    const b = own(labs(["100", "100", "100", "100", "100", "100", "50", "50", "0"]), nine);
    expect(worths(b)).toEqual([7, 7, 7, 7, 7, 7, 9.8, 9.8, 8.4]);
    expect(worths(b, 1)).toEqual([30]);
    expect(partAverage(b.parts[0])).toBeCloseTo((42 + 9.8) / 0.7);
    expect(finalWith(b, { Final1: 100 })).toBeCloseTo(42 + 9.8 + 30);
  });
  it("gives the same as typing all nine", () => {
    const marks = ["91", "72", "85", null, "60", "77", "88", "64", null];
    const all = { Labs1: 7, Labs2: 7, Labs3: 7, Labs4: 7, Labs5: 7, Labs6: 7, ...nine };
    expect(average(own(labs(marks), all))).toBeCloseTo(average(own(labs(marks), nine))!);
  });
  it("keeps the part's weight when own weights don't add up to it, or leave nothing for the others", () => {
    expect(worths(own(book(80, [["Labs", 60, 0, [null, null]], ["Final", 40, 0, [null]]]), { Labs1: 10, Labs2: 20 }))).toEqual([20, 40]);
    expect(worths(own(book(80, [["Labs", 60, 0, [null, null, null]], ["Final", 40, 0, [null]]]), { Labs1: 30, Labs2: 30 }))).toEqual([20, 20, 20]);
  });
  it("shares an excused one's weight in proportion", () => {
    const b = own(book(80, [["Labs", 60, 0, ["x", null, null]], ["Final", 40, 0, [null]]]), { Labs3: 30 });
    expect(worths(b)).toEqual([0, 20, 40]);
  });
  it("drops the grade that lowers the average the most, and shows the weights as they were typed", () => {
    const b = own(labs(["90", "90", "90", "90", "90", "90", "55", "60", "90", "90"], 1), { Labs8: 9.8, Labs9: 9.8, Labs10: 8.4 });
    expect(worths(b)).toEqual([7, 7, 7, 7, 7, 7, 7, 9.8, 9.8, 8.4]);
    expect([...droppedIds(b)]).toEqual(["Labs8"]); // 60% of a heavy lab costs more than 55% of a light one
    expect(partAverage(b.parts[0])).toBeCloseTo((60.2 * 90 + 7 * 55) / 67.2);
  });
  it("finds the best ones to drop, like trying every pair", () => {
    const marks = ["62", "71", "48", "90", "55", "83"];
    const weights = { Labs1: 12, Labs2: 4, Labs3: 5, Labs4: 20, Labs5: 9, Labs6: 20 };
    const all = Object.values(weights).map((w, i) => ({ w, p: Number(marks[i]) }));
    const averages = all.flatMap((x, i) => all.slice(i + 1).map((y) => {
      const rest = all.filter((g) => g !== x && g !== y);
      return rest.reduce((n, g) => n + g.w * g.p, 0) / rest.reduce((n, g) => n + g.w, 0);
    }));
    const b = own(labs(marks, 2), weights);
    expect(partAverage(b.parts[0])).toBeCloseTo(Math.max(...averages));
    expect(droppedIds(b).size).toBe(2);
  });
  it("knows when a full set of own weights fits the part", () => {
    expect([[30, 40], [30, 39], [30, 41]].map((o) => ownWeightsFit(70, o, 0))).toEqual([true, false, false]);
    expect(ownWeightsFit(40, [13.3, 13.3, 13.3], 0)).toBe(true);
    expect([[20, 20, 20], [20, 20, 10], [30, 20, 10], [10, 10, 10]].map((o) => ownWeightsFit(40, o, 1))).toEqual([true, true, true, false]);
  });
  it("lets a higher grade take over the weight of the one it replaces", () => {
    const b = own(book(80, [["Tests", 60, 0, ["50", "80"]], ["Final", 40, 0, ["90"]]]), { Tests1: 45 });
    const swapped = { ...b, parts: b.parts.map((p) => (p.id === "Tests" ? { ...p, replacedBy: "Final" } : p)) };
    expect(average(swapped)).toBeCloseTo(45 * 0.9 + 15 * 0.8 + 40 * 0.9);
    expect([...replacedGrades(swapped).keys()]).toEqual(["Tests1"]);
  });
  it("never asks for less than what is needed when it can also replace what is dropped", () => {
    const b = own(book(80, [["Labs", 100, 1, ["60", "90", null]]]), { Labs1: 10, Labs3: 60 });
    expect(neededOn(b, "Labs3", 82)).toEqual({ kind: "safe" }); // the bad one would be dropped
    const need = neededOn(b, "Labs3", 85);
    expect(need).toEqual({ kind: "need", percent: 83 });
    expect(finalWith(b, { Labs3: 83 })).toBeGreaterThanOrEqual(85);
    expect(finalWith(b, { Labs3: 82 })).toBeLessThan(85);
  });
  it("picks the heaviest one as the biggest left", () => {
    expect(biggestLeft(own(book(80, [["Labs", 70, 0, [null, null, null]], ["Final", 30, 0, [null]]]), { Labs2: 50 }))?.assignment.id).toBe("Labs2");
  });
});

describe("one grade replacing another", () => {
  /** The same class, with `part`'s lowest grade replaced by `by`'s average when that is higher. */
  const swap = (b: Gradebook, part: string, by: string): Gradebook => ({ ...b, parts: b.parts.map((p) => (p.id === part ? { ...p, replacedBy: by } : p)) });
  const exams = (midterm: string | null, final: string | null) =>
    swap(book(80, [["Labs", 30, 0, ["80"]], ["Midterm", 30, 0, [midterm]], ["Final", 40, 0, [final]]]), "Midterm", "Final");

  it("counts the final for the midterm too when it is higher", () => {
    const b = exams("60", "90");
    expect(average(b)).toBeCloseTo(0.3 * 80 + 0.7 * 90);
    expect(countedAverage(b, b.parts[1])).toBeCloseTo(90);
    expect(partAverage(b.parts[1])).toBeCloseTo(60);
    expect(replacedGrades(b).get("Midterm1")).toMatchObject({ by: { id: "Final" }, percent: 90 });
  });
  it("changes nothing when the final is lower, the same or not graded", () => {
    expect(average(exams("60", "50"))).toBeCloseTo(0.3 * 80 + 0.3 * 60 + 0.4 * 50);
    for (const final of ["50", "60", null, "x"]) expect(replacedGrades(exams("60", final)).size).toBe(0);
    expect(average(exams("60", null))).toBeCloseTo(70);
  });
  it("needs a grade to replace: an ungraded or excused midterm stays out", () => {
    for (const midterm of [null, "x"]) expect(average(exams(midterm, "90"))).toBeCloseTo((30 * 80 + 40 * 90) / 70);
  });
  it("replaces only the lowest grade that counts, after the dropped ones", () => {
    const b = swap(book(undefined, [["Tests", 50, 1, ["40", "60", "80"]], ["Final", 50, 0, ["90"]]]), "Tests", "Final");
    expect(countedAverage(b, b.parts[0])).toBeCloseTo(85);
    expect([...droppedIds(b)]).toEqual(["Tests1"]);
    expect([...replacedGrades(b).keys()]).toEqual(["Tests2"]);
  });
  it("goes by each part's own grades, so two parts can replace each other", () => {
    const b = swap(exams("60", "90"), "Final", "Midterm");
    expect(average(b)).toBeCloseTo(0.3 * 80 + 0.7 * 90);
    expect([...replacedGrades(b).keys()]).toEqual(["Midterm1"]);
  });
  it("ignores a part that is gone", () => {
    expect(average(swap(exams("60", "90"), "Midterm", "gone"))).toBeCloseTo(0.3 * 80 + 0.3 * 60 + 0.4 * 90);
  });
  it("is part of what you need, and of what can still be reached", () => {
    const b = exams("60", null);
    // 24 from the labs, so the final has to bring 56 of the 70 it can count for.
    expect(neededOn(b, "Final1", 80)).toEqual({ kind: "need", percent: 80 });
    expect(range(b).max).toBeCloseTo(94);
    expect(range(b).min).toBeCloseTo(42);
  });
});

describe("predicting the final grade", () => {
  it("expects ungraded work to go like the work so far, so the average is also the prediction", () => {
    const b = biology();
    expect(expected(b, b.parts[0])).toBeCloseTo(85);
    expect(expected(b, b.parts[3])).toBeCloseTo(average(b)!);
    expect(finalWith(b)).toBeCloseTo(average(b)!);
  });
  it("goes by the goal before any grade, then by a plain guess", () => {
    expect(finalWith(book(88, [["Final", 100, 0, [null]]]))).toBe(88);
    expect(finalWith(book(undefined, [["Final", 100, 0, [null]]]))).toBe(75);
  });
  it("knows what is earned and what can still be reached", () => {
    const b = book(80, [["Midterm", 40, 0, ["50"]], ["Final", 60, 0, [null]]]);
    expect(range(b).min).toBeCloseTo(20);
    expect(range(b).max).toBeCloseTo(80);
  });
});

describe("what do I need on the final", () => {
  it("gives the lowest whole percentage that reaches the goal", () => {
    const b = biology();
    expect(biggestLeft(b)?.assignment.id).toBe("Final1");
    expect(neededOn(b, "Final1", 85)).toEqual({ kind: "need", percent: 93 });
    expect(finalWith(b, { Final1: 93 })).toBeGreaterThanOrEqual(85);
    expect(finalWith(b, { Final1: 92 })).toBeLessThan(85);
  });
  it("lands exactly on a whole number without rounding up past it", () => {
    const b = book(80, [["Midterm", 50, 0, ["70"]], ["Final", 50, 0, [null]]]);
    expect(neededOn(b, "Final1", 80)).toEqual({ kind: "need", percent: 90 });
    expect(neededOn(b, "Final1", 85)).toEqual({ kind: "need", percent: 100 });
  });
  it("says when the goal is safe, and when it is out of reach", () => {
    const b = book(80, [["Midterm", 60, 0, ["90"]], ["Final", 40, 0, [null]]]);
    expect(neededOn(b, "Final1", 54)).toEqual({ kind: "safe" });
    const out = neededOn(b, "Final1", 95);
    expect(out).toMatchObject({ kind: "out" });
    expect(out.kind === "out" && out.best).toBeCloseTo(94);
  });
  it("follows the numbers being tried for the other work, and can ask it of everything left", () => {
    const b = book(80, [["Assignments", 30, 0, ["29/50", "32/50", "35.5/50", null, null]], ["Midterm", 30, 0, ["22/40"]], ["Final", 40, 0, [null]]]);
    expect(neededOn(b, "Final1", 80)).toMatchObject({ kind: "out" });
    expect(neededOnAll(b, 80)).toEqual({ kind: "need", percent: 100 });
    expect(finalIfAll(b, 100)).toBeGreaterThanOrEqual(80);
    expect(neededOn(b, "Final1", 70, { Assignments4: 100, Assignments5: 100 })).toMatchObject({ kind: "need" });
  });
});

describe("reading a grade", () => {
  it("takes marks or a percentage", () => {
    expect(parseMarks("18/20")).toEqual({ score: 18, outOf: 20 });
    expect(parseMarks(" 22,5 / 25 ")).toEqual({ score: 22.5, outOf: 25 });
    expect(parseMarks("90%")).toEqual({ score: 90, outOf: 100 });
    expect(parseMarks("0")).toEqual({ score: 0, outOf: 100 });
    for (const bad of ["", "abc", "5/0", "200", "-4", "18/", "1/2/3"]) expect(parseMarks(bad)).toBeNull();
  });
  it("writes it back the way it was typed", () => {
    for (const text of ["18/20", "90", "22.5/25"]) expect(marksText(parseMarks(text)!)).toBe(text);
  });
});
