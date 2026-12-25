/**
 * Which tasks belong to a class or count for an assignment, and the time spent on them. Worked out from the links on
 * the tasks, never saved. A subtask without a class of its own follows its parent, so its time counts too.
 */
import { sessionsFor, spentMinutes } from "./derive";
import type { Assignment, DateKey, ID, Task } from "./model";
import type { Snapshot } from "./snapshot";

/** The class a task is for and what its time counts for. A subtask without a class of its own has its parent's. */
export function linkOf(task: Task, parent: Task | undefined): Pick<Task, "classId" | "assignmentId"> {
  const { classId, assignmentId } = task.classId ? task : parent ?? task;
  return { classId, assignmentId };
}

interface ClassWork {
  byClass: Map<ID, Task[]>;
  byAssignment: Map<ID, Task[]>;
}
const built = new WeakMap<Snapshot, ClassWork>();

/** Built once per snapshot, like lookups() in derive.ts. */
function classWork(snap: Snapshot): ClassWork {
  let work = built.get(snap);
  if (!work) {
    work = { byClass: new Map(), byAssignment: new Map() };
    const add = (map: Map<ID, Task[]>, id: ID | undefined, t: Task) => {
      if (id) map.set(id, [...(map.get(id) ?? []), t]);
    };
    const byId = new Map(snap.tasks.map((t) => [t.id, t]));
    for (const t of snap.tasks) {
      const link = linkOf(t, byId.get(t.parentId ?? ""));
      add(work.byClass, link.classId, t);
      add(work.byAssignment, link.assignmentId, t);
    }
    built.set(snap, work);
  }
  return work;
}

export const classTasks = (snap: Snapshot, classId: ID): Task[] => classWork(snap).byClass.get(classId) ?? [];
export const assignmentTasks = (snap: Snapshot, assignmentId: ID): Task[] => classWork(snap).byAssignment.get(assignmentId) ?? [];

const minutesOn = (snap: Snapshot, tasks: Task[]) => tasks.reduce((n, t) => n + spentMinutes(sessionsFor(snap, t.id)), 0);
export const classMinutes = (snap: Snapshot, classId: ID): number => minutesOn(snap, classTasks(snap, classId));
export const assignmentMinutes = (snap: Snapshot, assignmentId: ID): number => minutesOn(snap, assignmentTasks(snap, assignmentId));

/** The kind of work an assignment is: the task type of the first of its tasks that has one. */
export const assignmentType = (snap: Snapshot, assignmentId: ID): ID | undefined => assignmentTasks(snap, assignmentId).find((t) => t.typeId)?.typeId;

/** The task type to suggest for work in a part of a class: the one its latest assignment with a type had. */
export const partType = (snap: Snapshot, partId: ID): ID | undefined =>
  snap.assignments.filter((a) => a.partId === partId).map((a) => assignmentType(snap, a.id)).findLast((id) => id !== undefined);

/** Its due date has passed, nothing is left to do for it, and there is no grade yet: time to ask for the grade. */
export const isWaitingForGrade = (snap: Snapshot, a: Assignment, today: DateKey): boolean =>
  !a.grade && !a.excused && a.dueDate !== undefined && a.dueDate < today && assignmentTasks(snap, a.id).every((t) => t.closed);

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** How long graded work of a type usually took, in every class: the median, and how many it is based on. */
export function usualMinutes(snap: Snapshot, typeId: ID, exceptId: ID): { minutes: number; count: number } | null {
  const spent = snap.assignments
    .filter((a) => a.id !== exceptId && a.grade && assignmentType(snap, a.id) === typeId)
    .map((a) => assignmentMinutes(snap, a.id))
    .filter((m) => m > 0);
  return spent.length ? { minutes: Math.round(median(spent)), count: spent.length } : null;
}
