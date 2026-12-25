/**
 * The grade maths. Everything here is worked out from the marks and weights of a class, and nothing is saved.
 *
 * The rules:
 *  - Work without a grade never counts as zero. The average is what the graded work is worth so far.
 *  - A part's assignments share its weight evenly. Its lowest grades are dropped as they come in, but one always counts.
 *  - A part can let another replace its lowest grade that counts ("the final replaces the midterm if it's higher").
 *    It never lowers anything, it waits for a grade to replace, and it goes by the other part's own grades.
 *  - Weights are divided by their real total, so a class whose weights don't add up to 100 still gets a fair average.
 *  - Excused work is left out. If a whole part is excused, its weight goes to the other parts.
 *  - Predictions expect the rest to go like the work so far.
 */
import type { Assignment, ClassPart, ID, SchoolClass } from "./model";
import type { Snapshot } from "./snapshot";

export interface BookPart extends ClassPart {
  assignments: Assignment[];
}
/** A class with its assignments sorted into its parts. */
export interface Gradebook extends Omit<SchoolClass, "parts"> {
  parts: BookPart[];
}

export const gradebook = (c: SchoolClass, assignments: Assignment[]): Gradebook => ({
  ...c,
  parts: c.parts.map((p) => ({ ...p, assignments: assignments.filter((a) => a.classId === c.id && a.partId === p.id) })),
});
export const gradebooks = (snap: Snapshot): Gradebook[] => snap.classes.map((c) => gradebook(c, snap.assignments));

/** What a prediction expects when there are no grades and no goal to go by. */
export const NO_IDEA_PERCENT = 75;

export const percentOf = (a: Assignment): number | null => (a.grade ? (a.grade.score / a.grade.outOf) * 100 : null);

/** The assignments that can count: all but the excused ones. */
export const countable = (p: BookPart): Assignment[] => p.assignments.filter((a) => !a.excused);

const isPercent = (v: number | null): v is number => v !== null;
/** How many of a part's grades count once its lowest are dropped. */
const kept = (count: number, dropLowest: number) => Math.max(1, count - dropLowest);

/**
 * The average of the best grades, after dropping the lowest. Null with no grades. `standIn` takes the place of the
 * lowest one that counts, if it is higher.
 */
function bestAverage(percents: number[], dropLowest: number, standIn: number | null = null): number | null {
  if (!percents.length) return null;
  const n = kept(percents.length, dropLowest);
  return [...percents, ...(standIn === null ? [] : [standIn])].sort((a, b) => b - a).slice(0, n).reduce((sum, v) => sum + v, 0) / n;
}

/** What each assignment gets. Null leaves one out. */
type GradeFor = (a: Assignment, p: BookPart) => number | null;
const gradesIn = (p: BookPart, gradeFor: GradeFor) => countable(p).map((a) => gradeFor(a, p)).filter(isPercent);

/** The part whose average can replace a grade in this one. */
export const replacerOf = (book: Gradebook, p: BookPart): BookPart | undefined =>
  p.replacedBy === undefined ? undefined : book.parts.find((x) => x.id === p.replacedBy && x.id !== p.id);

/** What a part brings to the class grade, after dropping and replacing. */
function counted(book: Gradebook, p: BookPart, gradeFor: GradeFor): number | null {
  const by = replacerOf(book, p);
  return bestAverage(gradesIn(p, gradeFor), p.dropLowest, by ? bestAverage(gradesIn(by, gradeFor), by.dropLowest) : null);
}

/** A part's average from its own grades. */
export const partAverage = (p: BookPart): number | null => bestAverage(gradesIn(p, percentOf), p.dropLowest);
/** A part's average as it counts in the class, with the grade another part replaces. */
export const countedAverage = (book: Gradebook, p: BookPart): number | null => counted(book, p, percentOf);

/** The class grade when each assignment gets what `gradeFor` says. Null leaves one out. */
function combine(book: Gradebook, gradeFor: GradeFor): number | null {
  let weights = 0;
  let sum = 0;
  for (const p of book.parts) {
    const average = counted(book, p, gradeFor);
    if (average === null) continue;
    weights += p.weight;
    sum += p.weight * average;
  }
  return weights ? sum / weights : null;
}

/** The average so far, from graded work only. Null before the first grade. */
export const average = (book: Gradebook): number | null => combine(book, percentOf);

/** What an ungraded assignment is expected to get: its part's average so far, else the class's, else the goal. */
export const expected = (book: Gradebook, p: BookPart): number => partAverage(p) ?? average(book) ?? book.goal ?? NO_IDEA_PERCENT;

/** Percentages to try out for ungraded assignments, by assignment id. Never saved. */
export type Tries = Record<ID, number>;

/** The final grade if ungraded work gets what `tries` says, and otherwise goes as expected. */
export const finalWith = (book: Gradebook, tries: Tries = {}): number | null =>
  combine(book, (a, p) => percentOf(a) ?? tries[a.id] ?? expected(book, p));

/** The final grade if every ungraded assignment gets the same percentage. */
export const finalIfAll = (book: Gradebook, percent: number): number | null => combine(book, (a) => percentOf(a) ?? percent);

/** The lowest and highest final grade still possible. */
export const range = (book: Gradebook): { min: number; max: number } => ({ min: finalIfAll(book, 0) ?? 0, max: finalIfAll(book, 100) ?? 100 });

/** What the weights add up to, without the rounding dust of adding decimals (33.3 + 33.3 + 33.4). */
export const weightTotal = (parts: { weight: number }[]): number => Math.round(parts.reduce((n, p) => n + p.weight, 0) * 100) / 100;

/** What one assignment of a part is worth, in percent: its share of the weight, plus what excused parts gave up. */
export function worthEach(book: Gradebook, p: BookPart): number {
  const count = countable(p).length;
  if (!count) return 0;
  const live = weightTotal(book.parts.filter((x) => countable(x).length));
  return (p.weight * (weightTotal(book.parts) / live)) / kept(count, p.dropLowest);
}

export interface Placed { assignment: Assignment; part: BookPart }
export const placed = (book: Gradebook): Placed[] => book.parts.flatMap((part) => part.assignments.map((assignment) => ({ assignment, part })));

/** What is still to be graded, in the class's own order. */
export const ungraded = (book: Gradebook): Placed[] => placed(book).filter(({ assignment: a }) => !a.grade && !a.excused);

/** The ungraded assignment worth the most (the last of them on a tie): usually the final. */
export const biggestLeft = (book: Gradebook): Placed | null =>
  ungraded(book).reduce<Placed | null>((best, x) => (!best || worthEach(book, x.part) >= worthEach(book, best.part) ? x : best), null);

/** A part's graded work from the lowest grade up, split into what is dropped and what counts. */
function split(p: BookPart): { dropped: Assignment[]; counts: Assignment[] } {
  const graded = countable(p).filter((a) => a.grade).sort((a, b) => percentOf(a)! - percentOf(b)!);
  const at = graded.length ? graded.length - kept(graded.length, p.dropLowest) : 0;
  return { dropped: graded.slice(0, at), counts: graded.slice(at) };
}

/** Grades that don't count right now because their part drops its lowest. */
export const droppedIds = (book: Gradebook): Set<ID> => new Set(book.parts.flatMap((p) => split(p).dropped.map((a) => a.id)));

/** Grades that don't count right now because another part's average is higher, with that part and its average. */
export function replacedGrades(book: Gradebook): Map<ID, { by: BookPart; percent: number }> {
  const out = new Map<ID, { by: BookPart; percent: number }>();
  for (const p of book.parts) {
    const by = replacerOf(book, p);
    const percent = by ? partAverage(by) : null;
    const lowest = split(p).counts[0];
    if (by && percent !== null && lowest && percent > percentOf(lowest)!) out.set(lowest.id, { by, percent });
  }
  return out;
}

/** What a goal asks for: a percentage, nothing (it is safe whatever happens), or more than 100% can give. */
export type Need = { kind: "need"; percent: number } | { kind: "safe" } | { kind: "out"; best: number };

/** Room for the tiny errors of decimal numbers. */
const DUST = 1e-6;

/** The lowest whole percentage that takes `final` to the goal. A higher grade never lowers a final one, so halving finds it. */
function solve(final: (percent: number) => number, goal: number): Need {
  if (final(0) >= goal - DUST) return { kind: "safe" };
  if (final(100) < goal - DUST) return { kind: "out", best: final(100) };
  let low = 0;
  let high = 100;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (final(middle) >= goal) high = middle;
    else low = middle;
  }
  return { kind: "need", percent: Math.min(100, Math.ceil(high - DUST)) };
}

/** What one assignment has to get for the class to finish on `goal`, while the rest goes as in `finalWith`. */
export const neededOn = (book: Gradebook, assignmentId: ID, goal: number, tries: Tries = {}): Need =>
  solve((percent) => finalWith(book, { ...tries, [assignmentId]: percent }) ?? 0, goal);

/** What everything that is left has to get. */
export const neededOnAll = (book: Gradebook, goal: number): Need => solve((percent) => finalIfAll(book, percent) ?? 0, goal);

/** Bonus marks can take a grade over 100%, but more than this is a typo. */
const MOST_PERCENT = 150;

export interface Marks { score: number; outOf: number }
export const areMarks = ({ score, outOf }: Marks): boolean =>
  Number.isFinite(score) && Number.isFinite(outOf) && score >= 0 && outOf > 0 && (score / outOf) * 100 <= MOST_PERCENT;

/** Reads "18/20", "90" or "90%". Null when it isn't a grade. */
export function parseMarks(text: string): Marks | null {
  const m = text.trim().replaceAll(",", ".").match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?)|%)?$/);
  if (!m) return null;
  const marks = { score: Number(m[1]), outOf: m[2] ? Number(m[2]) : 100 };
  return areMarks(marks) ? marks : null;
}
/** The other way round, for the grade box. */
export const marksText = ({ score, outOf }: Marks): string => (outOf === 100 ? String(score) : `${score}/${outOf}`);
