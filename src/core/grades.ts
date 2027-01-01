/**
 * The grade maths. Everything here is worked out from the marks and weights of a class, and nothing is saved.
 *
 * The rules:
 *  - Work without a grade never counts as zero. The average is what the graded work is worth so far.
 *  - A part's assignments share its weight evenly, except those with a weight of their own: the others share what is left.
 *    The part as a whole always keeps its weight, so own weights are only scaled if deleting or adding
 *    work left them not adding up to it. The forms ask for ones that do.
 *  - Dropping the lowest means dropping the grades that lower the part the most, by grade and weight. It happens as they
 *    come in, but one always counts.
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

/** Room for the tiny errors of decimal numbers. */
const DUST = 1e-6;

/** What a prediction expects when there are no grades and no goal to go by. */
export const NO_IDEA_PERCENT = 75;

export const percentOf = (a: Assignment): number | null => (a.grade ? (a.grade.score / a.grade.outOf) * 100 : null);

/** The assignments that can count: all but the excused ones. */
export const countable = (p: BookPart): Assignment[] => p.assignments.filter((a) => !a.excused);

/** How many of a part's grades count once its lowest are dropped. */
const kept = (count: number, dropLowest: number) => Math.max(1, count - dropLowest);

/** What each assignment without a weight of its own gets, in percent. Null when nothing is left for them, or there are none. */
export function evenShare(weight: number, count: number, dropLowest: number, own: number[]): number | null {
  const left = weight - own.reduce((n, w) => n + w, 0);
  return left > DUST && count > own.length ? left / Math.max(1, count - own.length - dropLowest) : null;
}

const sharesOf = new WeakMap<BookPart, Map<ID, number>>();
/**
 * How much each of a part's assignments weighs next to the others: its own weight if it has one, else an even share of
 * what those leave. Dropped work takes no share. If they leave nothing, the others weigh as much as the usual one that has.
 */
function shares(p: BookPart): Map<ID, number> {
  let out = sharesOf.get(p);
  if (!out) {
    const own = p.assignments.flatMap((a) => (a.weight === undefined ? [] : [a.weight]));
    const share = evenShare(p.weight, p.assignments.length, p.dropLowest, own) ?? own.reduce((n, w) => n + w, 0) / own.length;
    out = new Map(p.assignments.map((a) => [a.id, a.weight ?? share]));
    sharesOf.set(p, out);
  }
  return out;
}

/** Whether own weights for all of a part's assignments make up its weight, give or take the rounding of each. Dropped ones come on top. */
export function ownWeightsFit(weight: number, own: number[], dropLowest: number): boolean {
  const heaviest = [...own].sort((a, b) => b - a);
  const count = kept(own.length, dropLowest);
  const sum = (list: number[]) => list.reduce((n, w) => n + w, 0);
  const room = 0.05 * own.length + DUST;
  // Which ones are dropped isn't known yet, so anything from dropping the heaviest to dropping the lightest will do.
  return sum(heaviest.slice(-count)) <= weight + room && sum(heaviest.slice(0, count)) >= weight - room;
}

/** A grade in percent, and how much it weighs next to the others in its part. */
interface Weighed { percent: number; weight: number }
/** From the lowest grade up. Of equal grades the heavier one comes first, so replacing it helps the most. */
const lowestFirst = (a: Weighed, b: Weighed) => a.percent - b.percent || b.weight - a.weight;

const averageOf = (grades: Weighed[]) => grades.reduce((n, g) => n + g.percent * g.weight, 0) / grades.reduce((n, g) => n + g.weight, 0);

/**
 * Splits grades into the ones to drop and the ones that count, so that what counts has the highest average it can. With
 * equal weights those are simply the lowest. With unequal ones, a heavy 60% can cost more than a light 55%: what a grade
 * costs is its weight times how far it is below the average. Dropping raises that average, so it repeats until it stays.
 */
function drop<T extends Weighed>(grades: T[], dropLowest: number): { dropped: T[]; counts: T[] } {
  const at = grades.length - kept(grades.length, dropLowest);
  let order = [...grades].sort(lowestFirst);
  if (at <= 0) return { dropped: [], counts: order };
  for (let best = averageOf(grades); ;) {
    const gain = (g: T) => g.weight * (g.percent - best);
    order = [...order].sort((a, b) => gain(a) - gain(b));
    const next = averageOf(order.slice(at));
    if (next <= best + DUST) break;
    best = next;
  }
  return { dropped: order.slice(0, at), counts: order.slice(at).sort(lowestFirst) };
}

/**
 * The average of the best grades, after dropping the lowest. Null with no grades. `standIn` takes the place of the
 * lowest one that counts, if it is higher.
 */
function bestAverage(grades: Weighed[], dropLowest: number, standIn: number | null = null): number | null {
  if (!grades.length) return null;
  const { counts } = drop(grades, dropLowest);
  if (standIn !== null && standIn > counts[0].percent) counts[0] = { ...counts[0], percent: standIn };
  return averageOf(counts);
}

/** What each assignment gets. Null leaves one out. */
type GradeFor = (a: Assignment, p: BookPart) => number | null;
const gradesIn = (p: BookPart, gradeFor: GradeFor): Weighed[] =>
  countable(p).flatMap((a) => {
    const percent = gradeFor(a, p);
    return percent === null ? [] : [{ percent, weight: shares(p).get(a.id)! }];
  });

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
export function finalWith(book: Gradebook, tries: Tries = {}): number | null {
  const rest = new Map(book.parts.map((p) => [p.id, expected(book, p)]));
  return combine(book, (a, p) => percentOf(a) ?? tries[a.id] ?? rest.get(p.id)!);
}

/** The final grade if every ungraded assignment gets the same percentage. */
export const finalIfAll = (book: Gradebook, percent: number): number | null => combine(book, (a) => percentOf(a) ?? percent);

/** The lowest and highest final grade still possible. */
export const range = (book: Gradebook): { min: number; max: number } => ({ min: finalIfAll(book, 0) ?? 0, max: finalIfAll(book, 100) ?? 100 });

/** What the weights add up to, without the rounding dust of adding decimals (33.3 + 33.3 + 33.4). */
export const weightTotal = (parts: { weight: number }[]): number => Math.round(parts.reduce((n, p) => n + p.weight, 0) * 100) / 100;

/**
 * What an assignment is worth, in percent: its share of its part's weight, plus what excused work gave up. Which grades
 * will be dropped isn't known yet, so it goes by the ones without a weight of their own, then the lightest.
 */
export function worth(book: Gradebook, p: BookPart, a: Assignment): number {
  if (a.excused) return 0;
  const all = countable(p);
  const weights = shares(p);
  const counts = [...all].sort((x, y) => Number(x.weight === undefined) - Number(y.weight === undefined) || weights.get(y.id)! - weights.get(x.id)!).slice(0, kept(all.length, p.dropLowest));
  const live = weightTotal(book.parts.filter((x) => countable(x).length));
  return (p.weight * (weightTotal(book.parts) / live) * weights.get(a.id)!) / counts.reduce((n, x) => n + weights.get(x.id)!, 0);
}

export interface Placed { assignment: Assignment; part: BookPart }
export const placed = (book: Gradebook): Placed[] => book.parts.flatMap((part) => part.assignments.map((assignment) => ({ assignment, part })));

/** What is still to be graded, in the class's own order. */
export const ungraded = (book: Gradebook): Placed[] => placed(book).filter(({ assignment: a }) => !a.grade && !a.excused);

/** Everything that counts has a grade. The class is then archived by itself, and comes back when that stops being true. */
export const isArchived = (book: Gradebook): boolean => ungraded(book).length === 0 && placed(book).some(({ assignment: a }) => a.grade && !a.excused);

/** The user marked it completed and there is no grade yet: time to ask for the grade. */
export const isWaitingForGrade = (a: Assignment): boolean => a.completedDay !== undefined && !a.grade && !a.excused;

/** Where a class is: work left to do, everything completed but some grades still to come, or every grade in. */
export type Standing = "active" | "pending" | "archived";
export function standing(book: Gradebook): Standing {
  if (isArchived(book)) return "archived";
  const left = ungraded(book);
  return left.length > 0 && left.every((x) => isWaitingForGrade(x.assignment)) ? "pending" : "active";
}

/** The ungraded assignment worth the most (the last of them on a tie): usually the final. */
export const biggestLeft = (book: Gradebook): Placed | null =>
  ungraded(book).reduce<Placed | null>((best, x) => (!best || worth(book, x.part, x.assignment) >= worth(book, best.part, best.assignment) - DUST ? x : best), null);

/** A part's graded work from the lowest grade up, split into what is dropped and what counts. */
function split(p: BookPart): { dropped: Assignment[]; counts: Assignment[] } {
  const graded = countable(p).filter((a) => a.grade).map((a) => ({ a, percent: percentOf(a)!, weight: shares(p).get(a.id)! }));
  const { dropped, counts } = drop(graded, p.dropLowest);
  return { dropped: dropped.map((g) => g.a), counts: counts.map((g) => g.a) };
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

/**
 * The lowest whole percentage from which the goal is always reached. It counts down from 100, because a higher grade can
 * cost a little: with unequal weights, it can make a lighter grade the lowest one, which another part then replaces.
 */
function solve(final: (percent: number) => number, goal: number): Need {
  if (final(100) < goal - DUST) return { kind: "out", best: final(100) };
  let percent = 100;
  while (percent > 0 && final(percent - 1) >= goal - DUST) percent--;
  return percent ? { kind: "need", percent } : { kind: "safe" };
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
