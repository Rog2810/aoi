/**
 * What the Classes page shows, worked out from the snapshot. Pure functions (no React, no database), so they can be
 * tested on their own in tests/features/classesView.test.ts. The grade maths itself is in core/grades.ts.
 */
import { assignmentTasks, linkOf, partType } from "@/core/classWork";
import type { ClassLink, MeetingInput } from "@/core/commands/classes";
import { average, biggestLeft, evenShare, gradebook, gradebooks, isArchived, isWaitingForGrade, neededOn, ownWeightsFit, percentOf, placed, standing, ungraded, weightTotal, worth, type Gradebook, type Need, type Placed } from "@/core/grades";
import { CATEGORY_COLORS, MEETING_KINDS, SEASONS, type Assignment, type CategoryColor, type ClassMeeting, type DateKey, type ID, type MeetingKind, type SchoolClass, type Semester, type Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { sharesOf, type Attendance } from "@/features/events/view";
import { weekdayNames } from "@/features/home/view";
import { duration, hm } from "@/ui/format";
import { minutesOf } from "@/ui/timeText";

/** The page title. It gets the focus after going to another class. */
export const TITLE_ID = "classes-title";

/** The address of a class, with one of its assignments open if there is one. */
export const classUrl = (classId: ID, assignmentId?: ID): string =>
  `/classes?class=${encodeURIComponent(classId)}${assignmentId ? `&assignment=${encodeURIComponent(assignmentId)}` : ""}`;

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

/** Work still to complete, soonest first, so overdue work comes before the rest. Work without a date isn't in it. */
export const comingUp = (books: Gradebook[]): Listed[] =>
  books
    .flatMap((book) => ungraded(book).map((x) => ({ ...x, book })))
    .filter((x) => x.assignment.dueDate !== undefined && !x.assignment.completedDay)
    .sort((a, b) => a.assignment.dueDate!.localeCompare(b.assignment.dueDate!));

/** Work marked completed that has no grade yet, the one completed first on top. */
export const waitingForGrades = (books: Gradebook[]): Listed[] =>
  books
    .flatMap((book) => placed(book).map((x) => ({ ...x, book })))
    .filter((x) => isWaitingForGrade(x.assignment))
    .sort((a, b) => a.assignment.completedDay!.localeCompare(b.assignment.completedDay!));

/* ---------------------------------------------------------------- semesters and the archive */

/** What the list shows: only the classes still going, or every class under its semester or year. */
export type ListView = "active" | "semester" | "year";

export const semesterName = ({ season, year }: Semester): string => `${season[0].toUpperCase()}${season.slice(1)} ${year}`;
/** Later semesters are higher. A class without one comes after all the others. */
const semesterRank = (x: Semester | undefined) => (x ? x.year * SEASONS.length + SEASONS.indexOf(x.season) : -1);

export interface ClassGroup { label: string; books: Gradebook[] }
/** Every class, latest semester or year first. Inside a year the later semesters come first, then the ones still going. */
export function classGroups(books: Gradebook[], by: "semester" | "year"): ClassGroup[] {
  const groups = new Map<string, Gradebook[]>();
  const sorted = [...books].sort((a, b) => semesterRank(b.semester) - semesterRank(a.semester) || Number(isArchived(a)) - Number(isArchived(b)) || a.order - b.order);
  for (const b of sorted) {
    const label = !b.semester ? "No semester yet" : by === "year" ? String(b.semester.year) : semesterName(b.semester);
    groups.set(label, [...(groups.get(label) ?? []), b]);
  }
  return [...groups].map(([label, list]) => ({ label, books: list }));
}

/** The classes that aren't archived: the ones with work left, then the ones that only wait for grades. A group without any is left out. */
export const activeGroups = (books: Gradebook[]): ClassGroup[] =>
  ([["Active", "active"], ["Grades pending", "pending"]] as const)
    .map(([label, which]) => ({ label, books: books.filter((b) => standing(b) === which) }))
    .filter((g) => g.books.length > 0);

/** How many years back the class form offers. */
const YEARS_BACK = 6;
/** A semester as the class form's box holds it, "2026-fall", and back. "" is none. */
export const semesterValue = (x: Semester | undefined): string => (x ? `${x.year}-${x.season}` : "");
export function semesterFrom(value: string): Semester | undefined {
  const [year, season] = value.split("-");
  return value ? { season: season as Semester["season"], year: Number(year) } : undefined;
}
/** The semesters to choose from: next year's first, then back in time. One from outside those years stays in the list. */
export function semesterChoices(today: DateKey, chosen?: Semester): { value: string; label: string }[] {
  const next = Number(today.slice(0, 4)) + 1;
  const all = Array.from({ length: YEARS_BACK + 2 }, (_, i) => next - i).flatMap((year) => [...SEASONS].reverse().map((season): Semester => ({ season, year })));
  if (chosen && !all.some((x) => semesterValue(x) === semesterValue(chosen))) all.push(chosen);
  return [{ value: "", label: "None" }, ...all.map((x) => ({ value: semesterValue(x), label: semesterName(x) }))];
}
/** What a new class starts with: the semester of the class added last, of those still going. */
export const nextSemester = (snap: Snapshot): Semester | undefined => gradebooks(snap).filter((b) => !isArchived(b)).at(-1)?.semester;

/* ---------------------------------------------------------------- when a class meets */

/** One of a class's times, as typed. `key` tells lines apart; `id` is set for one that already exists. */
export interface MeetingRow { key: string; id?: ID; kind: MeetingKind; /** "" until chosen. */ weekday: string; start: string; end: string; place: string }

export const meetingRows = (meetings: ClassMeeting[] = []): MeetingRow[] =>
  meetings.map((m) => ({ key: m.id, id: m.id, kind: m.kind, weekday: String(m.weekday), start: hm(m.startMinute), end: hm(m.endMinute), place: m.place ?? "" }));

export const meetingInput = (r: MeetingRow): MeetingInput => ({ id: r.id, kind: r.kind, weekday: numberOf(r.weekday), startMinute: minutesOf(r.start), endMinute: minutesOf(r.end), place: r.place });

/** "Lecture" */
export const kindName = (kind: MeetingKind): string => `${kind[0].toUpperCase()}${kind.slice(1)}`;

/** The days to choose from, in the user's week order: 0 is Sunday. */
export function weekdayChoices(weekStart: 0 | 1): { value: string; label: string }[] {
  return weekdayNames(weekStart).map((label, i) => ({ value: String((i + weekStart) % 7), label }));
}

/** "Mon 10:00–11:20" */
export const meetingText = (m: ClassMeeting): string =>
  `${weekdayNames(0)[m.weekday]} ${hm(m.startMinute)}–${hm(m.endMinute)}`;

export interface ClassAttendance extends Attendance { /** Each kind of class time with marks. Empty when the class has only one kind. */ kinds: { kind: MeetingKind; text: string }[] }

/** How often the user was early or late to a class or missed it, over all its times, out of the days they marked. Cancelled days don't count. Null when nothing is marked. */
export function classAttendance(c: Pick<SchoolClass, "meetings" | "cancelled" | "attendance">): ClassAttendance | null {
  const marked = (c.attendance ?? []).filter((x) => !c.cancelled?.some((off) => off.meetingId === x.meetingId && off.date === x.date));
  const all = sharesOf(marked);
  if (!all) return null;
  const times = (kind: MeetingKind) => (c.meetings ?? []).filter((m) => m.kind === kind).map((m) => m.id);
  const kinds = MEETING_KINDS.filter((kind) => times(kind).length > 0);
  return {
    ...all,
    kinds: kinds.length < 2 ? [] : kinds.flatMap((kind) => {
      const own = sharesOf(marked.filter((x) => times(kind).includes(x.meetingId)));
      return own ? [{ kind, text: own.shares.filter((x) => x.count).map((x) => `${x.count} ${x.how}`).join(" · ") }] : [];
    }),
  };
}

/** The first and last day of class to start with: those of the class added last in the same semester, as they are usually the same. */
export function termDays(snap: Snapshot, semester: string): { firstDay: DateKey | ""; lastDay: DateKey | "" } {
  const c = semester ? [...snap.classes].reverse().find((x) => x.meetings && semesterValue(x.semester) === semester) : undefined;
  return { firstDay: c?.firstDay ?? "", lastDay: c?.lastDay ?? "" };
}

/** What to say when a change moved a class between active, grades pending and archived, or null when it didn't. */
export function standingNote(before: Gradebook, after: Snapshot): string | null {
  const c = after.classes.find((x) => x.id === before.id);
  if (!c) return null;
  const book = gradebook(c, after.assignments);
  const [was, now] = [standing(before), standing(book)];
  if (now === was) return null;
  if (now === "archived") return `That was the last grade, so ${c.name} is archived with ${decimal(average(book) ?? 0)}%.`;
  if (now === "active") return `${c.name} is active again.`;
  return was === "active" ? `Nothing is left to do in ${c.name}, so it moves to Grades pending.` : `${c.name} is back in Grades pending.`;
}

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

/** Under the weights of a part's assignments in the class form: what the ones typed so far (`own`) leave for the others. */
export function ownWeightsNote(weight: number, count: number, dropLowest: number, own: number[]): string {
  if (!(weight > 0)) return "Give the whole part a weight first.";
  if (own.some((w) => !(w > 0 && w <= weight))) return `Use weights above 0, up to ${decimal(weight)}%.`;
  const share = evenShare(weight, count, dropLowest, own);
  const others = count - own.length;
  if (!own.length) return `${decimal(share!)}% each. Type a weight where one is different.`;
  if (others) {
    if (share === null) return `Nothing is left for the other ${others === 1 ? "one" : others}.`;
    return others === 1 ? `The other one gets ${decimal(share)}%.` : `The other ${others} get ${decimal(share)}% each.`;
  }
  // The dropped ones come on top of the part's weight.
  const total = weightTotal([...own].sort((a, b) => b - a).slice(0, Math.max(1, count - dropLowest)).map((w) => ({ weight: w })));
  const sum = `They add up to ${total}%${dropLowest > 0 ? " without the dropped" : ""}`;
  if (!ownWeightsFit(weight, own, dropLowest)) return `${sum}, not ${decimal(weight)}%. Empty one to let it take the rest.`;
  // With dropping, the total depends on which ones are dropped.
  if (dropLowest > 0) return `They fit the part’s ${decimal(weight)}%.`;
  return total === weight ? `${sum}.` : `${sum}, near enough to ${decimal(weight)}%.`;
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

/* ---------------------------------------------------------------- the class boxes in the task forms */

/** What the two boxes hold. "" is nothing chosen; `countsFor` can also be a new assignment in a part ("new:<part id>"). */
export interface ClassChoice {
  classId: string;
  countsFor: string;
}
const NEW_IN = "new:";

/** The boxes for a task as it is saved. */
export const choiceOf = (t: Task): ClassChoice => ({ classId: t.classId ?? "", countsFor: t.assignmentId ?? "" });

/** What the boxes ask to save. */
export const linkFrom = ({ classId, countsFor }: ClassChoice): ClassLink =>
  !classId ? {} : countsFor.startsWith(NEW_IN) ? { classId, newIn: countsFor.slice(NEW_IN.length) } : { classId, assignmentId: countsFor || undefined };

interface Choice { value: string; label: string; hint?: string; color?: CategoryColor }

/** Every class that isn't archived, after "None". The one a task already has (`current`) is always there. A subtask of a task with a class has that class unless it gets its own, so it says so instead. */
export function classChoices(snap: Snapshot, parent?: Task, current?: ID): Choice[] {
  const theirs = parent && snap.classes.find((c) => c.id === linkOf(parent, undefined).classId);
  return [
    { value: "", label: theirs ? `Same as parent (${theirs.name})` : "None" },
    ...gradebooks(snap).filter((c) => c.id === current || !isArchived(c)).map((c) => ({ value: c.id, label: c.name, hint: c.code, color: c.color })),
  ];
}

/** What a task can count for in a class: ungraded work first, then a new assignment in any part, then what is already graded or excused. */
export function countChoices(snap: Snapshot, classId: ID): Choice[] {
  const book = gradebooks(snap).find((b) => b.id === classId);
  if (!book) return [{ value: "", label: "Not graded" }];
  const open = ungraded(book);
  const isOpen = new Set(open.map((x) => x.assignment.id));
  return [
    { value: "", label: "Not graded" },
    ...open.map(({ assignment: a, part }) => ({ value: a.id, label: a.title, hint: `${decimal(worth(book, part, a))}%` })),
    ...book.parts.map((p) => ({ value: NEW_IN + p.id, label: `New one in ${p.name}` })),
    ...placed(book).filter((x) => !isOpen.has(x.assignment.id)).map(({ assignment: a }) => ({ value: a.id, label: a.title, hint: a.excused ? "Excused" : `Graded ${decimal(percentOf(a) ?? 0)}%` })),
  ];
}

/** What choosing "Counts for" fills in on a new task: the assignment's due date if that is still to come, and the type this kind of work had before. */
export function fillFrom(snap: Snapshot, countsFor: string, today: DateKey): { dueDate?: DateKey; typeId?: ID } {
  const a = snap.assignments.find((x) => x.id === countsFor);
  const partId = countsFor.startsWith(NEW_IN) ? countsFor.slice(NEW_IN.length) : a?.partId;
  return { dueDate: a?.dueDate && a.dueDate >= today ? a.dueDate : undefined, typeId: partId && partType(snap, partId) };
}

/** How the New task form starts from an assignment. You write a report, but you study for a test. */
export const taskStart = (snap: Snapshot, a: Assignment, today: DateKey) => ({
  title: /exam|midterm|quiz|test/i.test(a.title) ? `Study for ${inSentence(a.title)}` : a.title,
  classId: a.classId,
  countsFor: a.id,
  ...fillFrom(snap, a.id, today),
});

/** The list with one item moved to another place. */
export function moveTo<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
