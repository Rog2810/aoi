/** What the time-against-grade chart draws. Pure functions, tested in tests/features/classesView.test.ts. */
import { assignmentMinutes, assignmentType, median } from "@/core/classWork";
import { gradebooks, percentOf, placed } from "@/core/grades";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { addDays, daysBetween } from "@/lib/dates";
import { shortDate } from "@/ui/format";

export interface Point {
  id: ID;
  title: string;
  classId: ID;
  className: string;
  typeId?: ID;
  minutes: number;
  percent: number;
  /** When it was due, or graded if it had no due date. */
  day: DateKey;
}

/** Every graded assignment that counts, in every class. */
export const gradePoints = (snap: Snapshot): Point[] =>
  gradebooks(snap).flatMap((book) =>
    placed(book).flatMap(({ assignment: a }) =>
      a.grade && !a.excused
        ? [{ id: a.id, title: a.title, classId: book.id, className: book.name, typeId: assignmentType(snap, a.id), minutes: assignmentMinutes(snap, a.id), percent: percentOf(a)!, day: a.dueDate ?? a.grade.day }]
        : []));

export interface Axis {
  from: number;
  to: number;
  ticks: { at: number; label: string }[];
}

/** Grades: from a round number under the lowest one to 100 (or more, with bonus marks). At most six lines. */
export function gradeAxis(percents: number[], goal?: number): Axis {
  const from = Math.max(0, Math.floor((Math.min(80, goal ?? 100, ...percents) - 5) / 10) * 10);
  const to = Math.max(100, Math.ceil(Math.max(0, ...percents) / 10) * 10);
  const step = to - from <= 50 ? 10 : 20;
  const ticks = [];
  for (let at = Math.ceil(from / step) * step; at <= to; at += step) ticks.push({ at, label: `${at}%` });
  return { from, to, ticks };
}

/** Time worked, in hours from zero, in steps that keep it to about six labels. */
export function timeAxis(minutes: number[]): Axis {
  const most = Math.max(1, ...minutes.map((m) => m / 60));
  const step = [0.5, 1, 2, 3, 5, 10, 20, 50].find((s) => most / s <= 6) ?? 100;
  const count = Math.ceil(most / step);
  return { from: 0, to: count * step, ticks: Array.from({ length: count + 1 }, (_, i) => ({ at: i * step, label: String(i * step) })) };
}

/** Days, counted from `today`, with a little room at both ends. */
export function dayAxis(days: DateKey[], today: DateKey): Axis {
  const at = days.map((d) => daysBetween(today, d));
  const from = Math.min(...at) - 3;
  const to = Math.max(...at) + 3;
  const ticks = [0.125, 0.375, 0.625, 0.875].map((part) => Math.round(from + (to - from) * part));
  return { from, to, ticks: ticks.map((n) => ({ at: n, label: shortDate(addDays(today, n)) })) };
}

/** Fewer than this say nothing about longer against shorter work. */
export const COMPARE_MIN = 4;

export interface Comparison {
  /** The middle time: half took longer. */
  minutes: number;
  longer: { average: number; count: number };
  shorter: { average: number; count: number };
}

/** The average grade of the longer half against the shorter half. Only fair between assignments of one type. */
export function compareByTime(points: Point[]): Comparison | null {
  const timed = points.filter((p) => p.minutes > 0);
  if (timed.length < COMPARE_MIN) return null;
  const middle = median(timed.map((p) => p.minutes));
  const half = (list: Point[]) => ({ average: list.reduce((n, p) => n + p.percent, 0) / list.length, count: list.length });
  const longer = timed.filter((p) => p.minutes > middle);
  const shorter = timed.filter((p) => p.minutes <= middle);
  return longer.length ? { minutes: Math.round(middle), longer: half(longer), shorter: half(shorter) } : null;
}
