/** Commands for the Classes page: classes, the parts they are graded in, and their assignments and grades. */
import { isDateKey } from "../../lib/dates";
import { ChangeBuilder } from "../changeset";
import { classEvents, type ClassTimes } from "../classTimes";
import { done, fail, stamp, todayOf, touch, type Command, type Ctx } from "../command";
import { areMarks, evenShare, ownWeightsFit, type Marks } from "../grades";
import { CATEGORY_COLORS, MEETING_KINDS, SEASONS, type Assignment, type CategoryColor, type ClassMeeting, type ClassPart, type DateKey, type ID, type SchoolClass, type Semester, type Task } from "../model";
import type { Snapshot } from "../snapshot";
import { sessionsCovered } from "./events";
import { DAY_MINUTES } from "./schedule";

export const CLASS_LIMITS = { name: 40, code: 16, parts: 20, perPart: 40, title: 80, meetings: 20, place: 60 } as const;

export interface PartInput {
  /** Missing for a part being added. */
  id?: ID;
  name: string;
  weight: number;
  /** How many assignments it has. Saving adds or deletes some to match. */
  count: number;
  dropLowest: number;
  /** The part that replaces its lowest grade when higher, as a place in the list of parts: a new part has no id yet. */
  replacedBy?: number;
  /** The assignments with a weight of their own, by their key in `slotsOf`. The others share what is left evenly. */
  weights?: Record<string, number>;
}
/** A time the class meets every week. Without an id it is a new one. */
export type MeetingInput = Omit<ClassMeeting, "id"> & { id?: ID };
export interface ClassInput {
  name: string;
  code?: string;
  color: CategoryColor;
  goal?: number;
  semester?: Semester;
  /** When it meets, with the first and last day of class. The days are dropped if it has no times. */
  meetings?: MeetingInput[];
  firstDay?: DateKey;
  lastDay?: DateKey;
  parts: PartInput[];
}

const inPart = (snap: Snapshot, partId: ID | undefined) => (partId ? snap.assignments.filter((a) => a.partId === partId) : []);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What is wrong with the own weights in a part (undefined = none of its own), or null. Typed weights are kept as they are, so together they have to fit the part. */
function weightsProblem(partWeight: number, own: (number | undefined)[], dropLowest: number): string | null {
  const set = own.filter((w) => w !== undefined);
  if (set.some((w) => !(w > 0 && w <= partWeight))) return `enter weights above 0, up to the ${partWeight}% of the whole part.`;
  if (set.length && set.length < own.length && evenShare(partWeight, own.length, 0, set) === null) return `the weights you gave take up all ${partWeight}%, so nothing is left for the rest.`;
  if (set.length === own.length && !ownWeightsFit(partWeight, set, dropLowest)) return `the weights you gave don’t add up to ${partWeight}%. Leave one empty to let it take the rest.`;
  return null;
}

/** The first thing wrong with how a class is graded, or null. No parts is fine: the syllabus may not be out yet. */
function partsProblem(parts: PartInput[], snap: Snapshot): string | null {
  if (parts.length > CLASS_LIMITS.parts) return `Keep it to ${CLASS_LIMITS.parts} parts.`;
  for (const [i, p] of parts.entries()) {
    const name = p.name.trim();
    const graded = inPart(snap, p.id).filter((a) => a.grade).length;
    if (!name) return "Every part needs a name.";
    if (name.length > CLASS_LIMITS.name) return `Keep part names to ${CLASS_LIMITS.name} characters.`;
    if (parts.findIndex((x) => same(x.name, name)) !== i) return `There are two parts called “${name}”.`;
    if (!(p.weight > 0 && p.weight <= 100)) return `${name}: enter a weight above 0, up to 100.`;
    if (!Number.isInteger(p.count) || p.count < 1 || p.count > CLASS_LIMITS.perPart) return `${name}: enter how many there are, from 1 to ${CLASS_LIMITS.perPart}.`;
    if (p.count < graded) return `${name}: ${graded} already ${graded === 1 ? "has a grade" : "have grades"}, so it can’t be fewer than that.`;
    if (!Number.isInteger(p.dropLowest) || p.dropLowest < 0 || p.dropLowest >= p.count) {
      return p.count === 1 ? `${name}: there is only one, so none can be dropped.` : `${name}: at least one has to count, so drop ${p.count - 1} at most.`;
    }
    if (p.replacedBy !== undefined && (p.replacedBy === i || !parts[p.replacedBy])) return `${name}: choose another part to replace it.`;
    const weights = p.weights && p.count > 1 ? weightsProblem(p.weight, slotsOf(snap, p).map((x) => p.weights?.[x.key]), p.dropLowest) : null;
    if (weights) return `${name}: ${weights}`;
  }
  return null;
}

/** "Lecture" */
const kindName = (kind: string) => `${kind[0].toUpperCase()}${kind.slice(1)}`;

/** What is wrong with when a class meets: `meetings` covers all of the times. */
function timesProblems(i: ClassInput): Record<string, string> {
  const e: Record<string, string> = {};
  const meetings = i.meetings ?? [];
  if (!meetings.length) return e;
  const problem = (m: MeetingInput): string | null => {
    const isMinute = (n: number) => Number.isInteger(n) && n >= 0 && n <= DAY_MINUTES;
    if (!MEETING_KINDS.includes(m.kind)) return "Choose lecture, lab or tutorial.";
    const name = kindName(m.kind);
    if (!Number.isInteger(m.weekday) || m.weekday < 0 || m.weekday > 6) return `${name}: choose a day.`;
    if (!isMinute(m.startMinute)) return `${name}: enter a start time, like 9:30.`;
    if (!isMinute(m.endMinute)) return `${name}: enter an end time, like 10:50.`;
    if (m.endMinute <= m.startMinute) return `${name}: the end has to be after the start.`;
    if ((m.place?.trim().length ?? 0) > CLASS_LIMITS.place) return `${name}: keep the room to ${CLASS_LIMITS.place} characters.`;
    return null;
  };
  const first = meetings.length > CLASS_LIMITS.meetings ? `Keep it to ${CLASS_LIMITS.meetings} times.` : meetings.map(problem).find(Boolean);
  if (first) e.meetings = first;
  if (!i.firstDay || !isDateKey(i.firstDay)) e.firstDay = "Choose the first day of class.";
  if (!i.lastDay || !isDateKey(i.lastDay)) e.lastDay = "Choose the last day of class.";
  else if (!e.firstDay && i.lastDay < i.firstDay!) e.lastDay = "It has to be after the first day.";
  return e;
}

/** Field name -> message; `parts` covers all of the parts. An empty object means the input is valid. */
export function validateClass(i: ClassInput, snap: Snapshot, id?: ID): Record<string, string> {
  const e: Record<string, string> = {};
  const name = i.name.trim();
  if (!name) e.name = "Give the class a name.";
  else if (name.length > CLASS_LIMITS.name) e.name = `Keep it to ${CLASS_LIMITS.name} characters.`;
  else if (snap.classes.some((c) => c.id !== id && same(c.name, name))) e.name = `There is already a class called “${name}”.`;
  if ((i.code?.trim().length ?? 0) > CLASS_LIMITS.code) e.code = `Keep it to ${CLASS_LIMITS.code} characters.`;
  if (!CATEGORY_COLORS.includes(i.color)) e.color = "Choose one of the palette colours.";
  if (i.goal !== undefined && !(i.goal >= 1 && i.goal <= 100)) e.goal = "Enter 1 to 100, or leave it empty.";
  if (i.semester && !(SEASONS.includes(i.semester.season) && Number.isInteger(i.semester.year))) e.semester = "Choose a semester from the list.";
  Object.assign(e, timesProblems(i));
  const parts = partsProblem(i.parts, snap);
  if (parts) e.parts = parts;
  return e;
}

/** "Quizzes" -> "Quiz", for naming the assignments in a part. */
const singular = (name: string) =>
  name.replace(/zzes$/i, "z").replace(/(ss|sh|ch|x)es$/i, "$1").replace(/([^aeiou])ies$/i, "$1y").replace(/([^siu])s$/i, "$1");

/** Names for new assignments in a part: "Quiz 3", "Quiz 4", skipping names already used. The only one takes the part's name. */
export function newTitles(partName: string, count: number, taken: string[]): string[] {
  if (count === 1 && !taken.length) return [partName];
  const out: string[] = [];
  for (let n = taken.length + 1; out.length < count; n++) {
    const title = `${singular(partName)} ${n}`;
    if (!taken.some((t) => same(t, title))) out.push(title);
  }
  return out;
}

/**
 * The assignments to delete when a part gets smaller: never graded ones; ones without a date, a task or a completed
 * mark first, and the last ones before the earlier ones.
 */
export function surplus(snap: Snapshot, partId: ID, count: number): Assignment[] {
  const all = inPart(snap, partId);
  const linked = new Set(snap.tasks.map((t) => t.assignmentId));
  const blank = (a: Assignment) => !a.dueDate && !a.completedDay && !a.excused && !linked.has(a.id);
  const open = all.filter((a) => !a.grade).reverse();
  return [...open.filter(blank), ...open.filter((a) => !blank(a))].slice(0, Math.max(0, all.length - count));
}

/**
 * The names a part's assignments have once it is saved with this name and count. Names Aoi gave follow the part: "Final exam"
 * becomes "Lab 1" when the part becomes 9 labs, and "Quiz 2" becomes "Lab 2". Names typed by the user stay as they are.
 */
function keptTitles(kept: Assignment[], had: number, oldName: string, name: string, count: number): string[] {
  const titles = kept.map((a) => a.title);
  const renamed = oldName !== name;
  if (!renamed && !(had === 1 && count > 1)) return titles;
  kept.forEach((a, i) => {
    const numbered = /^(.+) (\d+)$/.exec(a.title);
    const number = same(a.title, oldName) ? i + 1 : renamed && numbered && same(numbered[1], singular(oldName)) ? Number(numbered[2]) : null;
    if (number === null) return;
    const title = count === 1 ? name : `${singular(name)} ${number}`;
    if (!titles.some((t, other) => other !== i && same(t, title))) titles[i] = title;
  });
  return titles;
}

/** The assignments a part will have once it is saved with this name and count. A new one has no id yet, so it goes by its place: "new-1". */
export function slotsOf(snap: Snapshot, p: { id?: ID; name: string; count: number }): { key: string; title: string }[] {
  const have = inPart(snap, p.id);
  const gone = new Set(p.id ? surplus(snap, p.id, p.count) : []);
  const kept = have.filter((a) => !gone.has(a));
  const name = p.name.trim();
  const oldName = snap.classes.flatMap((c) => c.parts).find((x) => x.id === p.id)?.name ?? name;
  const titles = keptTitles(kept, have.length, oldName, name, p.count);
  return [
    ...kept.map((a, i) => ({ key: a.id, title: titles[i] })),
    ...newTitles(name, Math.max(0, p.count - have.length), titles).map((title, n) => ({ key: `new-${n + 1}`, title })),
  ];
}

/** Everything saving these parts would delete, in the class's order: what doesn't fit any more, and what was in the removed parts. */
export function deletedBy(snap: Snapshot, c: SchoolClass, parts: { id?: ID; count: number }[]): Assignment[] {
  return c.parts.flatMap((old) => {
    const next = parts.find((p) => p.id === old.id);
    const extra = next && new Set(surplus(snap, old.id, next.count));
    return inPart(snap, old.id).filter((a) => !extra || extra.has(a));
  });
}

/** Deletes assignments. The tasks that counted for them stay, without the link. */
function dropAssignments(ctx: Ctx, b: ChangeBuilder, ids: Set<ID>) {
  for (const id of ids) b.del("assignments", id);
  for (const t of ctx.snap.tasks) if (t.assignmentId && ids.has(t.assignmentId)) b.put("tasks", { ...touch(t, ctx), assignmentId: undefined });
}

/** The parts to save, with ids for new ones, new assignments up to each part's count, and the names and weights assignments have of their own. */
function saveParts(ctx: Ctx, b: ChangeBuilder, classId: ID, inputs: PartInput[]): ClassPart[] {
  const parts = inputs.map((p) => {
    const part: ClassPart = { id: p.id ?? ctx.newId(), name: p.name.trim(), weight: p.weight, dropLowest: p.dropLowest };
    const have = inPart(ctx.snap, p.id);
    const last = Math.max(0, ...have.map((a) => a.order));
    let added = 0;
    for (const { key, title } of slotsOf(ctx.snap, p)) {
      // The only one in a part always has the whole weight.
      const weight = p.count > 1 ? p.weights?.[key] : undefined;
      const old = have.find((a) => a.id === key);
      if (!old) b.put("assignments", { id: ctx.newId(), ...stamp(ctx), classId, partId: part.id, title, weight, order: last + ++added });
      else if (old.weight !== weight || old.title !== title) b.put("assignments", { ...touch(old, ctx), title, weight });
    }
    return part;
  });
  // Only now does every part have an id to point at.
  inputs.forEach(({ replacedBy }, i) => { if (replacedBy !== undefined) parts[i].replacedBy = parts[replacedBy].id; });
  return parts;
}

/** When it meets, as it is saved. */
function saveTimes(ctx: Ctx, i: ClassInput): Pick<SchoolClass, "meetings" | "firstDay" | "lastDay"> {
  if (!i.meetings?.length) return { meetings: undefined, firstDay: undefined, lastDay: undefined };
  const meetings = i.meetings.map((m): ClassMeeting => ({
    id: m.id ?? ctx.newId(), kind: m.kind, weekday: m.weekday, startMinute: m.startMinute, endMinute: m.endMinute, place: m.place?.trim() || undefined,
  }));
  return { meetings, firstDay: i.firstDay, lastDay: i.lastDay };
}

/**
 * Why a class can't meet at these times, or null. Like an exclusive event, it may not cover sessions that are already
 * placed. Times that were there before aren't looked at again, so they never stop another change to the class.
 */
function coversSessions(ctx: Ctx, c: ClassTimes, before?: ClassTimes): string | null {
  // While Classes is hidden, so are its times.
  if (!ctx.snap.settings.showClasses) return null;
  const old = new Map((before ? classEvents(before) : []).map((e) => [e.id, e]));
  const when = (e: ReturnType<typeof classEvents>[number]) => [e.date, e.startMinute, e.endMinute, e.repeatUntil].join();
  const changed = classEvents(c).filter((e) => !old.has(e.id) || when(e) !== when(old.get(e.id)!));
  const covered = new Map(changed.flatMap((e) => sessionsCovered(ctx, e)).map((s) => [s.id, s]));
  if (!covered.size) return null;
  const first = [...covered.values()].map((s) => s.date).sort()[0];
  return covered.size === 1 ? `These times cover a session you placed on ${first}. Move it first.` : `These times cover ${covered.size} sessions you placed, the first on ${first}. Move them first.`;
}

const details = (i: ClassInput) => ({ name: i.name.trim(), code: i.code?.trim() || undefined, color: i.color, goal: i.goal, semester: i.semester });

/** Adds a class, with its assignments ready to get dates and grades. The caller passes the id, so it can open the class. */
export const createClass: Command<ClassInput & { id: ID }> = (ctx, { id, ...i }) => {
  if (ctx.snap.classes.some((c) => c.id === id)) return fail("That id is already in use.");
  const fields = validateClass(i, ctx.snap);
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  if (i.parts.some((p) => p.id)) return fail("A new class can’t use another class’s parts.");
  const b = new ChangeBuilder();
  const order = Math.max(0, ...ctx.snap.classes.map((c) => c.order)) + 1;
  const saved = { id, ...stamp(ctx), ...details(i), ...saveTimes(ctx, i) };
  const covers = coversSessions(ctx, saved);
  if (covers) return fail("Check the highlighted fields.", { meetings: covers });
  b.put("classes", { ...saved, parts: saveParts(ctx, b, id, i.parts), order });
  return done(b);
};

/** Saves changes to a class. A part left out is deleted with its assignments, unless one of them has a grade. */
export const updateClass: Command<ClassInput & { id: ID }> = (ctx, { id, ...i }) => {
  const existing = ctx.snap.classes.find((c) => c.id === id);
  if (!existing) return fail("That class no longer exists.");
  if (i.parts.some((p) => p.id && !existing.parts.some((x) => x.id === p.id))) return fail("One of the parts no longer exists. Close this and try again.");
  const fields = validateClass(i, ctx.snap, id);
  const removed = existing.parts.filter((p) => !i.parts.some((x) => x.id === p.id));
  const graded = removed.find((p) => inPart(ctx.snap, p.id).some((a) => a.grade));
  if (graded) fields.parts = `${graded.name} has grades, so it can’t be removed.`;
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);

  if (i.meetings?.some((m) => m.id && !existing.meetings?.some((x) => x.id === m.id))) return fail("One of the times no longer exists. Close this and try again.");
  const times = saveTimes(ctx, i);
  /** What was marked on single days, without the days of times that are gone. */
  const kept = <T extends { meetingId: ID }>(marks?: T[]): T[] | undefined => {
    const left = marks?.filter((x) => times.meetings?.some((m) => m.id === x.meetingId));
    return left?.length ? left : undefined;
  };
  const saved = { ...touch(existing, ctx), ...details(i), ...times, cancelled: kept(existing.cancelled), attendance: kept(existing.attendance) };
  const covers = coversSessions(ctx, saved, existing);
  if (covers) return fail("Check the highlighted fields.", { meetings: covers });

  const b = new ChangeBuilder();
  dropAssignments(ctx, b, new Set(deletedBy(ctx.snap, existing, i.parts).map((a) => a.id)));
  b.put("classes", { ...saved, parts: saveParts(ctx, b, id, i.parts) });
  return done(b);
};

/** Deletes a class with its assignments and grades. Its tasks stay, with the time worked on them, but lose the link. */
export const deleteClass: Command<{ id: ID }> = (ctx, { id }) => {
  if (!ctx.snap.classes.some((c) => c.id === id)) return fail("That class no longer exists.");
  const b = new ChangeBuilder().del("classes", id);
  for (const a of ctx.snap.assignments) if (a.classId === id) b.del("assignments", a.id);
  for (const t of ctx.snap.tasks) if (t.classId === id) b.put("tasks", { ...touch(t, ctx), classId: undefined, assignmentId: undefined });
  return done(b);
};

/* ------------------------------------------------------------------ assignments and grades */

export interface AssignmentInput {
  classId: ID;
  partId: ID;
  title: string;
  dueDate?: DateKey;
  /** Its own weight. Missing, it shares what is left of the part's weight with the others. */
  weight?: number;
}

const NO_ASSIGNMENT = "That assignment no longer exists.";
const lastOrder = (snap: Snapshot, partId: ID) => Math.max(0, ...inPart(snap, partId).map((a) => a.order));

/** Adds an assignment (no id) or saves changes to one (with id). One that moves to another part goes to its end. */
export const saveAssignment: Command<AssignmentInput & { id?: ID }> = (ctx, { id, ...i }) => {
  const existing = id ? ctx.snap.assignments.find((a) => a.id === id) : undefined;
  if (id && !existing) return fail(NO_ASSIGNMENT);
  const c = ctx.snap.classes.find((x) => x.id === i.classId);
  if (!c || (existing && existing.classId !== c.id)) return fail("That class no longer exists.");

  const fields: Record<string, string> = {};
  const title = i.title.trim();
  const moving = existing !== undefined && existing.partId !== i.partId;
  if (!title) fields.title = "Give it a name.";
  else if (title.length > CLASS_LIMITS.title) fields.title = `Keep it to ${CLASS_LIMITS.title} characters.`;
  if (i.dueDate && !isDateKey(i.dueDate)) fields.dueDate = "Choose a date, or leave it empty.";
  if (!c.parts.some((p) => p.id === i.partId)) fields.partId = "Choose one of the class’s parts.";
  else if ((!existing || moving) && inPart(ctx.snap, i.partId).length >= CLASS_LIMITS.perPart) fields.partId = `That part already has ${CLASS_LIMITS.perPart}.`;
  else if (moving && inPart(ctx.snap, existing.partId).length === 1) fields.partId = `It’s the only one in ${c.parts.find((p) => p.id === existing.partId)?.name ?? "its part"}. Change the parts with Edit class instead.`;
  const part = c.parts.find((p) => p.id === i.partId);
  const others = inPart(ctx.snap, i.partId).filter((a) => a.id !== id);
  // The only one in a part always has the whole weight.
  const weight = others.length ? i.weight : undefined;
  const changed = !existing || moving || existing.weight !== weight;
  const wrong = part && changed && weight !== undefined && weightsProblem(part.weight, [weight, ...others.map((a) => a.weight)], part.dropLowest);
  if (wrong) fields.weight = `${wrong[0].toUpperCase()}${wrong.slice(1)}`;
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);

  return done(new ChangeBuilder().put("assignments", {
    ...(existing ? touch(existing, ctx) : { id: ctx.newId(), ...stamp(ctx) }),
    classId: c.id,
    partId: i.partId,
    title,
    dueDate: i.dueDate || undefined,
    weight,
    order: existing && !moving ? existing.order : lastOrder(ctx.snap, i.partId) + 1,
  }));
};

/* ------------------------------------------------------------------ the class boxes on a task */

/** The class a task is for, and what its time counts for: an assignment, or a new one made with the task in the part `newIn`. */
export interface ClassLink {
  classId?: ID;
  assignmentId?: ID;
  newIn?: ID;
}

/** Field name -> message, like validateTask, which calls this. `title` is the task's: a new assignment gets the same one. */
export function linkErrors(link: ClassLink, title: string, snap: Snapshot): Record<string, string> {
  if (!link.classId) return {};
  const c = snap.classes.find((x) => x.id === link.classId);
  if (!c) return { classId: "That class no longer exists." };
  if (link.newIn) {
    if (!c.parts.some((p) => p.id === link.newIn)) return { assignmentId: "That part of the class no longer exists." };
    if (inPart(snap, link.newIn).length >= CLASS_LIMITS.perPart) return { assignmentId: `That part already has ${CLASS_LIMITS.perPart}.` };
    if (title.trim().length > CLASS_LIMITS.title) return { assignmentId: `It gets the task’s title, so keep that to ${CLASS_LIMITS.title} characters.` };
  } else if (link.assignmentId && !snap.assignments.some((a) => a.id === link.assignmentId && a.classId === c.id)) {
    return { assignmentId: NO_ASSIGNMENT };
  }
  return {};
}

/** The link as it is saved on the task. Makes the new assignment if it asks for one. Check it with linkErrors first. */
export function saveLink(ctx: Ctx, b: ChangeBuilder, link: ClassLink, task: { title: string; dueDate: DateKey }): Pick<Task, "classId" | "assignmentId"> {
  const { classId, newIn } = link;
  if (!classId) return { classId: undefined, assignmentId: undefined };
  if (!newIn) return { classId, assignmentId: link.assignmentId || undefined };
  const id = ctx.newId();
  b.put("assignments", { id, ...stamp(ctx), classId, partId: newIn, title: task.title.trim(), dueDate: task.dueDate, order: lastOrder(ctx.snap, newIn) + 1 });
  return { classId, assignmentId: id };
}

/** Marks an assignment completed, so it waits for its grade, or takes the mark off again. */
export const setCompleted: Command<{ id: ID; completed: boolean }> = (ctx, { id, completed }) => {
  const a = ctx.snap.assignments.find((x) => x.id === id);
  if (!a) return fail(NO_ASSIGNMENT);
  return done(new ChangeBuilder().put("assignments", { ...touch(a, ctx), completedDay: completed ? a.completedDay ?? todayOf(ctx) : undefined }));
};

/**
 * Saves the marks for an assignment, or removes them (null). Correcting a grade keeps the day it was first entered.
 * Graded work was completed, so without its grade it goes back to waiting for one.
 */
export const setGrade: Command<{ id: ID; marks: Marks | null }> = (ctx, { id, marks }) => {
  const a = ctx.snap.assignments.find((x) => x.id === id);
  if (!a) return fail(NO_ASSIGNMENT);
  if (marks && !areMarks(marks)) return fail("Type marks like 18/20, or a percentage like 90.");
  return done(new ChangeBuilder().put("assignments", {
    ...touch(a, ctx),
    grade: marks ? { score: marks.score, outOf: marks.outOf, day: a.grade?.day ?? todayOf(ctx) } : undefined,
    completedDay: a.completedDay ?? (marks ? undefined : a.grade?.day),
  }));
};

/** Leaves an assignment out of the grade, or counts it again. Its grade, if it has one, is kept. */
export const setExcused: Command<{ id: ID; excused: boolean }> = (ctx, { id, excused }) => {
  const a = ctx.snap.assignments.find((x) => x.id === id);
  if (!a) return fail(NO_ASSIGNMENT);
  return done(new ChangeBuilder().put("assignments", { ...touch(a, ctx), excused: excused || undefined }));
};

/** Deletes an assignment and its grade. The tasks that counted for it stay. A part always keeps at least one. */
export const deleteAssignment: Command<{ id: ID }> = (ctx, { id }) => {
  const a = ctx.snap.assignments.find((x) => x.id === id);
  if (!a) return fail(NO_ASSIGNMENT);
  if (inPart(ctx.snap, a.partId).length === 1) return fail(`${a.title} is the only one in its part. To remove the part, use Edit class.`);
  const b = new ChangeBuilder();
  dropAssignments(ctx, b, new Set([id]));
  return done(b);
};

/** Undo for deleteAssignment: puts it back, and links the tasks that counted for it again. */
export const restoreAssignment: Command<{ assignment: Assignment; taskIds: ID[] }> = (ctx, { assignment, taskIds }) => {
  if (ctx.snap.assignments.some((a) => a.id === assignment.id)) return fail("It’s already back.");
  if (!ctx.snap.classes.some((c) => c.id === assignment.classId && c.parts.some((p) => p.id === assignment.partId))) return fail("Its part of the class no longer exists.");
  const b = new ChangeBuilder().put("assignments", assignment);
  for (const t of ctx.snap.tasks) {
    if (taskIds.includes(t.id) && t.classId === assignment.classId && !t.assignmentId) b.put("tasks", { ...touch(t, ctx), assignmentId: assignment.id });
  }
  return done(b);
};
