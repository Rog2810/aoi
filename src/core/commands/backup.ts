/**
 * Backups: everything in Aoi as one JSON file, and putting one back.
 * A file can be damaged, edited by hand or something else entirely, so all of it is checked before any of it is used.
 * The checks are about what Aoi needs to work (a date is a date, a number is a number), not the limits its forms
 * have: a backup of anything Aoi has saved must always be accepted.
 */
import { isDateKey, toDateKey } from "../../lib/dates";
import { ChangeBuilder, TABLES, type TableName, type Tables } from "../changeset";
import { done, execute, type Command } from "../command";
import { MAX_DAY_END_MINUTE } from "../day";
import { areMarks, type Marks } from "../grades";
import { layoutProblem } from "../layout";
import { ARRIVALS, CATEGORY_COLORS, MEETING_KINDS, SEASONS, type Assignment, type AttendedDay, type AttendedMeeting, type Base, type CancelledMeeting, type ClassMeeting, type ClassPart, type DraftSession, type Iso, type Meta, type PlacedWidget, type Semester, type Session, type SlotTime } from "../model";
import { DEFAULT_SETTINGS, fromRecords, toRecords, type Records, type Snapshot } from "../snapshot";
import { pauseTimer } from "./timer";

/** Goes up only when an older Aoi could no longer read the file. A new table or optional field doesn't need it. */
export const BACKUP_FORMAT = 1;

export interface Backup { savedAt: Iso; snap: Snapshot }

/** The file's text. A running timer is saved as paused, with its time so far: put back later, it must not have run on. */
export function makeBackup(snap: Snapshot, now: Date): string {
  const still = snap.timer.runningSince ? execute(snap, pauseTimer, undefined, now).snap : snap;
  return JSON.stringify({ app: "aoi", format: BACKUP_FORMAT, savedAt: now.toISOString(), data: toRecords(still) }, null, 1);
}

/** "aoi-backup-2026-12-01-1430.json": the local date and time, so files sort by age. */
export const backupFileName = (now: Date): string =>
  `aoi-backup-${toDateKey(now)}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}.json`;

/** Remembers when the last backup was made, for Settings to show. */
export const noteBackup: Command<{ at: Iso }> = (ctx, { at }) => done(new ChangeBuilder().put("meta", { ...ctx.snap.settings, lastBackupAt: at }));

/**
 * Makes Aoi hold exactly what is in `next`: used to restore a backup, and to undo that. Everything there now is
 * deleted first, even records that are in both, so an old one can never clash with a new one.
 */
export const replaceAll: Command<Snapshot> = (ctx, next) => {
  const now = toRecords(ctx.snap);
  return { ok: true, changes: { put: toRecords(next), del: Object.fromEntries(TABLES.map((t) => [t, now[t].map((r) => r.id)])) } };
};

/* ------------------------------------------------------------------ checking a file */

type Check = (v: unknown) => boolean;
/** One check for every field of T, so a field added to the model can't be forgotten here. */
type Checks<T> = { [K in keyof Required<T>]: Check };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text: Check = (v) => typeof v === "string";
const id: Check = (v) => typeof v === "string" && v !== "";
const number: Check = (v) => typeof v === "number" && Number.isFinite(v);
const flag: Check = (v) => typeof v === "boolean";
const day: Check = (v) => typeof v === "string" && isDateKey(v);
const moment: Check = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const clock: Check = (v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const oneOf = (...allowed: unknown[]): Check => (v) => allowed.includes(v);
const maybe = (check: Check): Check => (v) => v === undefined || check(v);
const orNull = (check: Check): Check => (v) => v === null || check(v);
const listOf = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
/** The first field of a record that is wrong, or null when all are fine. */
const badField = (v: Record<string, unknown>, checks: Record<string, Check>): string | null => Object.keys(checks).find((k) => !checks[k](v[k])) ?? null;
const shape = <T>(checks: Checks<T>): Check => (v) => isObject(v) && badField(v, checks as Record<string, Check>) === null;

const base: Checks<Base> = { id, createdAt: moment, updatedAt: moment, rev: number };
const labels = { categoryIds: listOf(text), tagIds: listOf(text) };
const minutesByDay: Check = (v) => isObject(v) && Object.entries(v).every(([k, m]) => day(k) && number(m));

const CHECKS: { [K in Exclude<TableName, "meta">]: Checks<Tables[K]> } = {
  tasks: {
    ...base, ...labels, title: text, notes: maybe(text), startDate: maybe(day), dueDate: day, dueTime: maybe(clock), preferredSessionMinutes: maybe(number),
    typeId: maybe(text), parentId: maybe(text), projectId: maybe(text), classId: maybe(text), assignmentId: maybe(text),
    closed: maybe(shape({ at: moment, day, kind: oneOf("completed", "cancelled") })),
  },
  sessions: {
    ...base, ownerType: oneOf("task", "project"), ownerId: id, seq: number, plannedMinutes: number, defaultMinutes: maybe(number), workedMinutes: number,
    workedByDay: maybe(minutesByDay), closed: maybe(shape({ at: moment, day, minutes: number, timerMinutes: maybe(number), by: oneOf("user", "task", "idle") })),
  },
  slots: { ...base, sessionId: id, date: day, startMinute: number, endMinute: number },
  events: {
    ...base, ...labels, title: text, notes: maybe(text), place: maybe(text), date: day, startMinute: number, endMinute: number, recurrence: oneOf("never", "daily", "weekly", "monthly"),
    repeatUntil: maybe(day), cancelled: maybe(listOf(day)), attendance: maybe(listOf(shape<AttendedDay>({ date: day, how: oneOf(...ARRIVALS) }))), overlapPolicy: oneOf("exclusive", "allows-parallel-work"),
  },
  projects: { ...base, ...labels, title: text, notes: maybe(text), status: oneOf("active", "paused", "archived"), weeklyTargetMinutes: maybe(number) },
  reminders: { ...base, title: text, lastDoneDay: day, everyDays: number, previousDoneDay: maybe(day) },
  missed: { ...base, sessionId: id, ownerType: oneOf("task", "project"), ownerId: id, date: day, startMinute: number, endMinute: number, plannedMinutes: number },
  categories: { ...base, name: text, color: oneOf(...CATEGORY_COLORS), order: number, notes: maybe(text) },
  tags: { ...base, name: text, order: number, notes: maybe(text) },
  taskTypes: { ...base, name: text, notes: maybe(text) },
  layouts: {
    ...base, name: text, order: number,
    widgets: (v) => listOf(shape<PlacedWidget>({ widget: id, x: number, y: number, w: number, h: number }))(v) && layoutProblem(v as PlacedWidget[]) === null,
  },
  classes: {
    ...base, name: text, code: maybe(text), color: oneOf(...CATEGORY_COLORS), goal: maybe(number), order: number,
    semester: maybe(shape<Semester>({ season: oneOf(...SEASONS), year: number })),
    meetings: maybe(listOf(shape<ClassMeeting>({ id, kind: oneOf(...MEETING_KINDS), weekday: oneOf(0, 1, 2, 3, 4, 5, 6), startMinute: number, endMinute: number, place: maybe(text) }))),
    firstDay: maybe(day), lastDay: maybe(day), cancelled: maybe(listOf(shape<CancelledMeeting>({ meetingId: id, date: day }))),
    attendance: maybe(listOf(shape<AttendedMeeting>({ meetingId: id, date: day, how: oneOf(...ARRIVALS) }))),
    parts: listOf(shape<ClassPart>({ id, name: text, weight: number, dropLowest: number, replacedBy: maybe(id) })),
  },
  assignments: {
    ...base, classId: id, partId: id, title: text, dueDate: maybe(day), completedDay: maybe(day), excused: maybe(flag), weight: maybe((v) => number(v) && (v as number) > 0), order: number,
    grade: maybe((v) => shape<NonNullable<Assignment["grade"]>>({ score: number, outOf: number, day })(v) && areMarks(v as Marks)),
  },
};

const META: { [M in Meta as M["id"]]: Checks<M> } = {
  timer: { id, sessionId: orNull(id), runningSince: orNull(moment), bankedSeconds: number, lastActiveAt: orNull(moment) },
  queue: { id, day: orNull(day), skipped: listOf(text), pinnedId: orNull(text) },
  settings: {
    id, dayEndMinute: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_DAY_END_MINUTE, weekStart: oneOf(0, 1),
    theme: text, mode: oneOf("system", "light", "dark"), sound: flag, layoutId: orNull(text), lastBackupAt: orNull(moment),
    showClasses: maybe(flag), // backups from before Classes don't have it
    homeLayoutId: maybe(orNull(text)), // nor this, from before a layout could be Home
  },
  draft: {
    id, startedAt: moment,
    sessions: listOf(shape<DraftSession>({
      session: shape<Session>(CHECKS.sessions), slot: maybe(shape<SlotTime>({ date: day, startMinute: number, endMinute: number })), removed: maybe(flag),
      base: maybe(shape<NonNullable<DraftSession["base"]>>({ workedMinutes: number, defaultMinutes: maybe(number) })), cutFrom: maybe(id),
    })),
  },
};

const WORDS: Record<TableName, string> = {
  tasks: "Task", sessions: "Session", slots: "Scheduled time", events: "Event", projects: "Project", reminders: "Reminder", missed: "Missed session",
  categories: "Category", tags: "Tag", taskTypes: "Task type", layouts: "Layout", classes: "Class", assignments: "Assignment", meta: "Setting",
};

/** Where a table's list goes wrong ("Task 3, dueDate"), or null. Ids, and the session of a slot, may appear once. */
function tableProblem(table: TableName, list: unknown): string | null {
  if (!Array.isArray(list)) return WORDS[table];
  const ids = new Set<unknown>();
  const placed = new Set<unknown>();
  for (const [i, r] of list.entries()) {
    const where = `${WORDS[table]} ${i + 1}`;
    if (!isObject(r)) return where;
    const checks = table === "meta" ? (Object.hasOwn(META, String(r.id)) ? META[r.id as keyof typeof META] : null) : CHECKS[table];
    if (!checks) return `${where}, id`;
    const bad = badField(r, checks as Record<string, Check>);
    if (bad) return `${where}, ${bad}`;
    if (ids.has(r.id) || (table === "slots" && placed.has(r.sessionId))) return `${where} is there twice`;
    ids.add(r.id);
    if (table === "slots") placed.add(r.sessionId);
  }
  return null;
}

/** What is wrong with one record from another device ("Task 1, dueDate"), or null. Settings arrive with only the shared ones. */
export const recordProblem = (table: TableName, record: { id: string }): string | null =>
  !TABLES.includes(table) ? "a kind of record this version doesn't know" : tableProblem(table, [table === "meta" && record.id === "settings" ? { ...DEFAULT_SETTINGS, ...record } : record]);

/** Reads a backup file's text. Nothing is changed: hand the result's `snap` to replaceAll for that. */
export function readBackup(file: string): { ok: true; backup: Backup } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false, error }) as const;
  let v: unknown;
  try {
    v = JSON.parse(file);
  } catch {
    return no("That file isn’t an Aoi backup, or it’s incomplete.");
  }
  if (!isObject(v) || v.app !== "aoi" || typeof v.format !== "number") return no("That file isn’t an Aoi backup.");
  if (v.format > BACKUP_FORMAT) return no("That backup was made by a newer version of Aoi. Update Aoi, then try again.");
  if (!moment(v.savedAt) || !isObject(v.data)) return no("That backup is damaged, so it can’t be restored.");
  const data = {} as Record<TableName, unknown[]>;
  for (const t of TABLES) {
    const list = v.data[t] ?? []; // a backup from before this table existed doesn't have it
    const problem = tableProblem(t, list);
    if (problem) return no(`That backup is damaged, so it can’t be restored (${problem}).`);
    data[t] = list as unknown[];
  }
  const savedAt = v.savedAt as Iso;
  const snap = fromRecords(data as Records);
  return { ok: true, backup: { savedAt, snap: { ...snap, settings: { ...snap.settings, lastBackupAt: savedAt } } } };
}
