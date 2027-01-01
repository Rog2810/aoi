import { addDays } from "../../lib/dates";
import { ChangeBuilder, TABLES } from "../changeset";
import { done, fail, todayOf, touch, type Command } from "../command";
import type { Assignment, CalendarEvent, DateKey, Semester, Session, Task } from "../model";
import { toRecords, type Snapshot } from "../snapshot";

/** True when there is nothing of the user's own yet (settings and layouts don't count). */
export const isEmptyData = (s: Snapshot) =>
  !s.tasks.length && !s.sessions.length && !s.events.length && !s.projects.length && !s.reminders.length && !s.categories.length && !s.tags.length && !s.taskTypes.length && !s.classes.length;

/** True when there are no tasks, events or projects yet (the Tasks page shows its welcome panel then). */
export const hasNoWork = (s: Snapshot) => !s.tasks.length && !s.events.length && !s.projects.length;

/** Deletes every record except settings and layouts (how Aoi is set up, not what is in it). The timer and today's queue go back to empty. */
export const clearAllData: Command<void> = (ctx) => {
  const b = new ChangeBuilder();
  const records = toRecords(ctx.snap);
  for (const table of TABLES) {
    if (table === "layouts") continue;
    for (const r of records[table] as { id: string }[]) if (!(table === "meta" && r.id === "settings")) b.del(table, r.id);
  }
  return done(b);
};

/**
 * Sample data for trying Aoi out, only into an empty Aoi. Every date is an offset from today, so it never goes
 * stale. Ids start with "demo-". No personal information.
 */
export const loadDemoData: Command<void> = (ctx) => {
  if (!isEmptyData(ctx.snap)) return fail("Demo data can only be loaded into an empty Aoi. Clear your data first.");
  const d0 = todayOf(ctx);
  const b = new ChangeBuilder();
  /** A local time on a day `offset` days from today, as an ISO string. */
  const at = (offset: number, hhmm = "12:00") => {
    const [y, m, d] = addDays(d0, offset).split("-").map(Number);
    const [h, min] = hhmm.split(":").map(Number);
    return new Date(y, m - 1, d, h, min).toISOString();
  };
  const base = (createdOffset = 0) => ({ createdAt: at(createdOffset), updatedAt: at(0), rev: 1 });
  const time = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

  const task = (id: string, title: string, due: number, created: number, extra: Partial<Task> = {}) =>
    b.put("tasks", { id: `demo-${id}`, ...base(created), title, dueDate: addDays(d0, due), categoryIds: [], tagIds: [], ...extra });
  const session = (owner: string, seq: number, minutes: number, extra: Partial<Session> = {}) => {
    const id = `demo-${owner}-s${seq}`;
    b.put("sessions", { id, ...base(), ownerType: "task", ownerId: `demo-${owner}`, seq, plannedMinutes: minutes, workedMinutes: 0, ...extra });
    return id;
  };
  const slot = (sessionId: string, day: DateKey, start: string, end: string) =>
    b.put("slots", { id: `${sessionId}-slot`, ...base(), sessionId, date: day, startMinute: time(start), endMinute: time(end) });

  ([["school", "School", "slate"], ["personal", "Personal", "clay"], ["work", "Work", "sage"]] as const).forEach(([id, name, color], i) =>
    b.put("categories", { id, ...base(-30), name, color, order: i + 1 }));
  [["assignment", "Assignment"], ["email", "Email"], ["reading", "Reading"], ["high-focus", "High Focus"], ["group-work", "Group Work"]].forEach(([id, name], i) =>
    b.put("tags", { id, ...base(-30), name, order: i + 1 }));
  [["lab-report", "Lab report"], ["reading-type", "Reading"], ["admin", "Admin"]].forEach(([id, name]) => b.put("taskTypes", { id, ...base(-30), name }));

  const [year, month] = d0.split("-").map(Number);
  const now: Semester = { season: month <= 4 ? "winter" : month <= 8 ? "summer" : "fall", year };
  const before: Semester = now.season === "winter" ? { season: "fall", year: year - 1 } : { season: now.season === "fall" ? "summer" : "winter", year };

  // One class, part of the way through: some grades in, a quiz to fill in (due a week ago, no grade yet), and the final to come.
  const chemistry = "demo-c1";
  /** The weekday this many days from today. */
  const weekday = (days: number) => new Date(`${addDays(d0, days)}T00:00:00Z`).getUTCDay();
  const part = (id: string) => `${chemistry}-${id}`;
  b.put("classes", {
    id: chemistry, ...base(-30), name: "Chemistry", code: "CHEM 101", color: "plum", goal: 80, semester: now, order: 1,
    // It meets today, so there is a lecture to plan around.
    meetings: [
      { id: `${chemistry}-lecture1`, kind: "lecture", weekday: weekday(0), startMinute: time("09:00"), endMinute: time("10:30"), place: "Science Hall 101" },
      { id: `${chemistry}-lecture2`, kind: "lecture", weekday: weekday(2), startMinute: time("10:00"), endMinute: time("11:00"), place: "Science Hall 101" },
      { id: `${chemistry}-lab`, kind: "lab", weekday: weekday(2), startMinute: time("14:00"), endMinute: time("17:00"), place: "Lab 3" },
      { id: `${chemistry}-tutorial`, kind: "tutorial", weekday: weekday(3), startMinute: time("13:00"), endMinute: time("13:50") },
    ],
    cancelled: [{ meetingId: `${chemistry}-tutorial`, date: addDays(d0, 3) }],
    attendance: ([[-28, "lecture1", "early"], [-26, "lecture2", "early"], [-21, "lecture1", "late"], [-19, "lab", "early"], [-19, "lecture2", "early"], [-14, "lecture1", "early"], [-12, "lab", "early"], [-12, "lecture2", "missed"], [-5, "lab", "late"], [-5, "lecture2", "late"]] as const)
      .map(([day, time, how]) => ({ meetingId: `${chemistry}-${time}`, date: addDays(d0, day), how })),
    firstDay: addDays(d0, -30), lastDay: addDays(d0, 21),
    parts: [
      { id: part("labs"), name: "Lab reports", weight: 30, dropLowest: 1 },
      { id: part("quizzes"), name: "Quizzes", weight: 20, dropLowest: 0 },
      { id: part("midterm"), name: "Midterm", weight: 20, dropLowest: 0 },
      { id: part("final"), name: "Final exam", weight: 30, dropLowest: 0 },
    ],
  });
  /** An assignment due `due` days from today. `marks` are its score, what it is out of, and the day it was graded; `completed` is the day it was marked completed. */
  const assignment = (id: string, inPart: string, order: number, title: string, due: number, marks?: [score: number, outOf: number, graded: number], completed?: number) => {
    const grade: Assignment["grade"] = marks && { score: marks[0], outOf: marks[1], day: addDays(d0, marks[2]) };
    b.put("assignments", { id: `demo-${id}`, ...base(-30), classId: chemistry, partId: part(inPart), title, dueDate: addDays(d0, due), completedDay: completed === undefined ? undefined : addDays(d0, completed), grade, order });
  };
  assignment("lab1", "labs", 1, "Lab report 1", -21, [16, 20, -16]);
  assignment("lab2", "labs", 2, "Lab report 2", -14, [18.5, 20, -9]);
  assignment("lab3", "labs", 3, "Lab report 3", -7, [17.5, 20, -2]);
  assignment("lab4", "labs", 4, "Lab report 4", 9);
  assignment("quiz1", "quizzes", 1, "Quiz 1", -21, [8, 10, -19]);
  assignment("quiz2", "quizzes", 2, "Quiz 2", -14, [9, 10, -12]);
  assignment("quiz3", "quizzes", 3, "Quiz 3", -7, undefined, -7);
  assignment("quiz4", "quizzes", 4, "Quiz 4", 7);
  assignment("midterm", "midterm", 1, "Midterm", -10, [76, 100, -4]);
  assignment("final", "final", 1, "Final exam", 28);
  // And one from the semester before, with every grade in, so it is archived.
  const statistics = "demo-c2";
  b.put("classes", {
    id: statistics, ...base(-150), name: "Statistics", code: "STAT 110", color: "teal", goal: 80, semester: before, order: 2,
    parts: [{ id: `${statistics}-midterm`, name: "Midterm", weight: 40, dropLowest: 0 }, { id: `${statistics}-final`, name: "Final exam", weight: 60, dropLowest: 0 }],
  });
  ([["midterm", "Midterm", -130, 78], ["final", "Final exam", -100, 86]] as const).forEach(([inPart, title, due, score]) =>
    b.put("assignments", {
      id: `${statistics}-a-${inPart}`, ...base(-150), classId: statistics, partId: `${statistics}-${inPart}`, title, order: 1,
      dueDate: addDays(d0, due), grade: { score, outOf: 100, day: addDays(d0, due + 5) },
    }));
  /** What makes a task count for one of them. */
  const countsFor = (id: string) => ({ classId: chemistry, assignmentId: `demo-${id}` });

  // Finished work from earlier weeks. From the lab reports, the form can say how long one usually takes (3 h here).
  const finished = (id: string, title: string, due: number, worked: number[], extra: Partial<Task>) => {
    const day = addDays(d0, due);
    const closedAt = at(due, "18:00");
    task(id, title, due, due - 7, { categoryIds: ["school"], ...extra, closed: { at: closedAt, day, kind: "completed" } });
    worked.forEach((minutes, i) => session(id, i + 1, 60, { workedMinutes: minutes, closed: { at: closedAt, day, minutes, by: "user" } }));
  };
  const labReport = { typeId: "lab-report", tagIds: ["assignment"] };
  finished("h1", "Lab report 1", -21, [60, 55, 35], { ...labReport, ...countsFor("lab1") });
  finished("h2", "Lab report 2", -14, [60, 60, 60, 30], { ...labReport, ...countsFor("lab2") });
  finished("h3", "Lab report 3", -7, [60, 60, 60], { ...labReport, ...countsFor("lab3") });
  finished("h4", "Study for the midterm", -11, [60, 60, 45], { tagIds: ["high-focus"], ...countsFor("midterm") });

  task("t1", "Chemistry lab report", 9, -6, { ...countsFor("lab4"), typeId: "lab-report", preferredSessionMinutes: 45, categoryIds: ["school"], tagIds: ["assignment", "high-focus"], notes: "Titration lab write-up: methods, results and discussion." });
  session("t1", 1, 45, { workedMinutes: 47, closed: { at: at(-1, "09:52"), day: addDays(d0, -1), minutes: 47, timerMinutes: 45, by: "user" } });
  slot(session("t1", 2, 45, { workedMinutes: 20 }), d0, "11:00", "11:45");
  slot(session("t1", 3, 45), d0, "17:00", "17:45");
  slot(session("t1", 4, 45), addDays(d0, 1), "11:00", "11:45");

  task("t2", "Draft methods section", 5, -2, { parentId: "demo-t1", categoryIds: ["school"], tagIds: ["assignment"] });
  session("t2", 1, 30);
  session("t2", 2, 30);

  task("t3", "Reply to advisor email", 0, -1, { typeId: "admin", categoryIds: ["work"], tagIds: ["email"] });
  session("t3", 1, 15);

  task("t4", "Read chapter 6", -3, -8, { classId: chemistry, typeId: "reading-type", preferredSessionMinutes: 30, categoryIds: ["school"], tagIds: ["reading"] });
  [1, 2, 3].forEach((n) => session("t4", n, 30));

  task("t5", "Final project outline", 21, -4, { preferredSessionMinutes: 60, categoryIds: ["school"], tagIds: ["assignment"] });
  session("t5", 1, 60);
  session("t5", 2, 60);

  task("t6", "Book dentist appointment", 6, -3, { categoryIds: ["personal"] });
  slot(session("t6", 1, 20), d0, "19:00", "19:20");

  task("t7", "Renew library books", 2, -5, { categoryIds: ["personal"] });
  session("t7", 1, 15);

  b.put("projects", { id: "demo-p1", ...base(-10), title: "Aoi app", categoryIds: ["personal"], tagIds: [], status: "active", weeklyTargetMinutes: 240 });
  task("t8", "Build the session board", 4, -1, { projectId: "demo-p1", categoryIds: ["personal"] });
  session("t8", 1, 60);
  session("t8", 2, 60);
  const projectSession = "demo-p1-s1";
  b.put("sessions", { id: projectSession, ...base(), ownerType: "project", ownerId: "demo-p1", seq: 1, plannedMinutes: 60, workedMinutes: 0 });
  slot(projectSession, addDays(d0, 1), "14:00", "15:00");

  const event = (id: string, title: string, first: number, start: string, end: string, recurrence: CalendarEvent["recurrence"], overlapPolicy: CalendarEvent["overlapPolicy"], extra: Partial<CalendarEvent> = {}) =>
    b.put("events", { id: `demo-${id}`, ...base(first), title, date: addDays(d0, first), startMinute: time(start), endMinute: time(end), recurrence, overlapPolicy, categoryIds: [], tagIds: [], ...extra });
  event("e2", "Study group", 0, "13:00", "14:00", "never", "allows-parallel-work", { categoryIds: ["school"], tagIds: ["group-work"], place: "Library, 2nd floor" });
  event("e3", "Team standup", -30, "15:30", "16:00", "daily", "exclusive");
  event("e4", "Debate club", -26, "18:00", "19:30", "weekly", "exclusive", { categoryIds: ["school"], repeatUntil: addDays(d0, 9), attendance: [{ date: addDays(d0, -19), how: "early" }, { date: addDays(d0, -12), how: "late" }], place: "Student Centre 204", notes: "Last one before the winter break." });
  event("e5", "Dentist appointment", 8, "10:00", "10:45", "never", "exclusive", { notes: "Check-up and cleaning." });

  const reminder = (id: string, title: string, daysAgo: number, everyDays: number) => b.put("reminders", { id: `demo-${id}`, ...base(-30), title, lastDoneDay: addDays(d0, -daysAgo), everyDays });
  reminder("r1", "Laundry", 7, 7); // due today
  reminder("r2", "General cleaning", 12, 10); // overdue
  reminder("r3", "Call family", 3, 7);
  reminder("r4", "Wash sheets", 20, 30);
  reminder("r5", "Water plants", 2, 4);

  return done(b);
};

/** Which labels, classes and assignments exist, for spotting links to deleted ones. */
function knownIds(s: Snapshot) {
  return { cats: new Set(s.categories.map((c) => c.id)), tags: new Set(s.tags.map((t) => t.id)), types: new Set(s.taskTypes.map((t) => t.id)), classes: new Set(s.classes.map((c) => c.id)), assignments: new Set(s.assignments.map((a) => a.id)) };
}

/**
 * The same record with links to missing categories and tags removed, or null when it had none.
 * (Tasks also lose a missing task type, class or assignment; see cleanTask.)
 */
function cleanLinks<R extends { categoryIds: string[]; tagIds: string[] }>(r: R, ids: ReturnType<typeof knownIds>): R | null {
  const categoryIds = r.categoryIds.filter((id) => ids.cats.has(id));
  const tagIds = r.tagIds.filter((id) => ids.tags.has(id));
  if (categoryIds.length === r.categoryIds.length && tagIds.length === r.tagIds.length) return null;
  return { ...r, categoryIds, tagIds };
}
function cleanTask(t: Task, ids: ReturnType<typeof knownIds>): Task | null {
  const gone: Partial<Task> = {};
  if (t.typeId !== undefined && !ids.types.has(t.typeId)) gone.typeId = undefined;
  if (t.classId !== undefined && !ids.classes.has(t.classId)) gone.classId = gone.assignmentId = undefined;
  if (t.assignmentId !== undefined && !ids.assignments.has(t.assignmentId)) gone.assignmentId = undefined;
  const cleaned = cleanLinks(t, ids);
  return Object.keys(gone).length ? { ...(cleaned ?? t), ...gone } : cleaned;
}

/**
 * Tasks, events and projects that point at categories, tags, task types or classes that no longer exist (left over
 * from older data). The app already shows those as missing; Settings counts them and offers to tidy them up.
 */
export function brokenLinks(s: Snapshot): { tasks: number; events: number; projects: number } {
  const ids = knownIds(s);
  return {
    tasks: s.tasks.filter((t) => cleanTask(t, ids)).length,
    events: s.events.filter((e) => cleanLinks(e, ids)).length,
    projects: s.projects.filter((p) => cleanLinks(p, ids)).length,
  };
}

/** Removes every link to a missing category, tag, task type or class. Nothing else about the records changes. */
export const removeBrokenLinks: Command<void> = (ctx) => {
  const ids = knownIds(ctx.snap);
  const b = new ChangeBuilder();
  for (const t of ctx.snap.tasks) {
    const fixed = cleanTask(t, ids);
    if (fixed) b.put("tasks", touch(fixed, ctx));
  }
  for (const e of ctx.snap.events) {
    const fixed = cleanLinks(e, ids);
    if (fixed) b.put("events", touch(fixed, ctx));
  }
  for (const p of ctx.snap.projects) {
    const fixed = cleanLinks(p, ids);
    if (fixed) b.put("projects", touch(fixed, ctx));
  }
  return done(b);
};
