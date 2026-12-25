import { describe, expect, it } from "vitest";
import {
  average, biggestLeft, droppedIds, expected, finalIfAll, finalWith, gradebook, marksText, neededOn, neededOnAll, parseMarks, partAverage, range, ungraded, weightTotal, worthEach,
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
    expect(worthEach(some, some.parts[0])).toBeCloseTo(20);
    expect(worthEach(some, some.parts[1])).toBeCloseTo(60);
    const whole = book(undefined, [["Labs", 40, 0, ["80"]], ["Midterm", 20, 0, ["x"]], ["Final", 40, 0, [null]]]);
    expect(worthEach(whole, whole.parts[1])).toBe(0);
    expect(worthEach(whole, whole.parts[2])).toBeCloseTo(50);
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
