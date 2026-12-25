/**
 * What the Classes page shows, worked out from the snapshot. Pure functions (no React, no database), so they can be
 * tested on their own in tests/features/classesView.test.ts. The grade maths itself is in core/grades.ts.
 */
import { assignmentTasks, isWaitingForGrade } from "@/core/classWork";
import { biggestLeft, gradebooks, neededOn, placed, ungraded, type Gradebook, type Need, type Placed } from "@/core/grades";
import { CATEGORY_COLORS, type Assignment, type CategoryColor, type DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { duration } from "@/ui/format";

/** The page title. It gets the focus after going to another class. */
export const TITLE_ID = "classes-title";

/** 80.96 -> "81", 86.25 -> "86.3" */
export const decimal = (n: number): string => String(Math.round(n * 10) / 10);

/** Long times without the minutes: "14 h", but "2 h 40 min". */
export const roughDuration = (minutes: number): string => (minutes >= 600 ? duration(Math.round(minutes / 60) * 60) : duration(minutes));

/** Reads a typed number, with a comma or a point. NaN when it isn't one. */
export const numberOf = (text: string): number => (text.trim() === "" ? NaN : Number(text.trim().replace(",", ".")));

/** An assignment with its part and its class. */
export interface Listed extends Placed { book: Gradebook }

export const findAssignment = (snap: Snapshot, id: string): Listed | undefined => {
  for (const book of gradebooks(snap)) {
    const found = placed(book).find((x) => x.assignment.id === id);
    if (found) return { ...found, book };
  }
  return undefined;
};

/** Ungraded work due today or later, soonest first. Work without a date isn't in it. */
export const comingUp = (books: Gradebook[], today: DateKey): Listed[] =>
  books
    .flatMap((book) => ungraded(book).map((x) => ({ ...x, book })))
    .filter((x) => x.assignment.dueDate !== undefined && x.assignment.dueDate >= today)
    .sort((a, b) => a.assignment.dueDate!.localeCompare(b.assignment.dueDate!));

/** Finished work whose grade should be back by now, oldest first. */
export const waitingForGrades = (snap: Snapshot, books: Gradebook[], today: DateKey): Listed[] =>
  books
    .flatMap((book) => placed(book).map((x) => ({ ...x, book })))
    .filter((x) => isWaitingForGrade(snap, x.assignment, today))
    .sort((a, b) => a.assignment.dueDate!.localeCompare(b.assignment.dueDate!));

/** What a class's goal asks of the biggest thing left, for its card. */
export type GoalNote = { kind: "no-grades" | "no-goal" | "all-graded" } | (Need & { on: string });
export function goalNote(book: Gradebook, average: number | null): GoalNote {
  const big = biggestLeft(book);
  if (average === null) return { kind: "no-grades" };
  if (book.goal === undefined) return { kind: "no-goal" };
  if (!big) return { kind: "all-graded" };
  return { ...neededOn(book, big.assignment.id, book.goal), on: inSentence(big.assignment.title) };
}

/** A title inside a sentence: "Final exam" -> "final exam". Abbreviations keep their capitals ("GIS project"). */
export const inSentence = (title: string): string => (/^[A-Z][a-z]/.test(title) ? title[0].toLowerCase() + title.slice(1) : title);

/** What the weights add up to, in words, for the class form. */
export function weightNote(total: number): string {
  if (total === 100) return "Adds up to 100%.";
  const off = decimal(Math.abs(100 - total));
  return total < 100
    ? `${off}% is missing. Until it’s added, grades are worked out of ${decimal(total)}.`
    : `That’s ${off}% too much. Until it’s fixed, grades are worked out of ${decimal(total)}.`;
}

/** "Quiz 5, Quiz 6 and 2 more" */
export function titleList(list: Assignment[]): string {
  const names = list.slice(0, list.length > 4 ? 3 : 4).map((a) => a.title);
  const rest = list.length - names.length;
  if (rest) return `${names.join(", ")} and ${rest} more`;
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
}

/** The palette colour used by the fewest classes, earliest first. */
export const nextClassColor = (snap: Snapshot): CategoryColor => {
  const uses = (c: CategoryColor) => snap.classes.filter((x) => x.color === c).length;
  return CATEGORY_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
};

/** "has 2 tasks", "no task yet" */
export const taskNote = (snap: Snapshot, a: Assignment): string => {
  const n = assignmentTasks(snap, a.id).length;
  return n === 0 ? "no task yet" : n === 1 ? "has a task" : `has ${n} tasks`;
};
