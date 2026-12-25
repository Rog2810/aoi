/**
 * Everything worked out from stored facts. Nothing here is saved, so it can never drift out of date:
 * change a fact (add a slot, close a session) and every status, total and number follows by itself.
 */
import type { DateKey, ID, Session, Slot, Task, Timer } from "./model";
import type { Snapshot } from "./snapshot";

/** Slots by session id. With a snapshot at hand, use lookups(snap).slots, which is built only once. */
export const slotsBySession = (slots: Slot[]): Map<ID, Slot> => new Map(slots.map((s) => [s.sessionId, s]));

export const sessionsOf = (ownerId: ID, sessions: Session[]): Session[] => sessions.filter((s) => s.ownerId === ownerId);

/** Closed with no work because its task was completed: hidden from progress and totals. */
export const isDropped = (s: Session): boolean => s.closed?.by === "task" && s.closed.minutes === 0;

export type SessionState = "done" | "dropped" | "started" | "scheduled" | "missed" | "waiting";

/**
 * done: finished. dropped: removed when its task was completed. started: has worked time or is on the timer.
 * scheduled: has a slot today or later. missed: has a slot on a day that already ended and was never started.
 * waiting: no slot yet.
 */
export function sessionState(s: Session, slot: Slot | undefined, timer: Timer, today: DateKey): SessionState {
  if (s.closed) return isDropped(s) ? "dropped" : "done";
  if (s.workedMinutes > 0 || timer.sessionId === s.id) return "started";
  if (slot) return slot.date < today ? "missed" : "scheduled";
  return "waiting";
}

/** Real minutes spent: the signed-off time of finished sessions plus saved progress on open ones. */
export const spentMinutes = (own: Session[]): number => own.reduce((n, s) => n + (s.closed ? s.closed.minutes : s.workedMinutes), 0);

/**
 * How long a task should take in total: the real minutes of finished sessions plus the planned minutes of open ones.
 * So adding time raises it, and finishing a session early lowers it.
 */
export const estimateMinutes = (own: Session[]): number => own.reduce((n, s) => n + (s.closed ? s.closed.minutes : s.plannedMinutes), 0);

/** What was planned for a task, whatever really happened: shown next to the time worked once it is closed. */
export const plannedTotal = (own: Session[]): number => own.reduce((n, s) => n + s.plannedMinutes, 0);

export type TaskState = "not-started" | "in-progress" | "completed" | "cancelled";

/** Completed and cancelled are set by the user. Otherwise a task is in progress once any of its sessions has real time. */
export function taskState(t: Task, own: Session[]): TaskState {
  if (t.closed) return t.closed.kind;
  return own.some((s) => (s.closed ? s.closed.minutes > 0 : s.workedMinutes > 0)) ? "in-progress" : "not-started";
}

/** True when a parent task is open and every one of its (not cancelled) subtasks is completed. */
export function subtasksAllDone(parent: Task, tasks: Task[]): boolean {
  if (parent.closed) return false;
  const subs = tasks.filter((t) => t.parentId === parent.id && t.closed?.kind !== "cancelled");
  return subs.length > 0 && subs.every((t) => t.closed?.kind === "completed");
}

/**
 * How long tasks of a type usually take: the median of the real minutes spent on completed tasks of that type,
 * rounded to 5 minutes. The median, so one unusually long or short task doesn't skew it. Null with no history.
 */
export function typicalMinutes(typeId: ID, tasks: Task[], sessions: Session[]): { minutes: number; count: number } | null {
  const spent = tasks
    .filter((t) => t.typeId === typeId && t.closed?.kind === "completed")
    .map((t) => spentMinutes(sessionsOf(t.id, sessions)))
    .filter((m) => m > 0)
    .sort((a, b) => a - b);
  if (!spent.length) return null;
  const mid = Math.floor(spent.length / 2);
  const median = spent.length % 2 ? spent[mid] : (spent[mid - 1] + spent[mid]) / 2;
  return { minutes: Math.max(5, Math.round(median / 5) * 5), count: spent.length };
}

/** The next creation number for an owner's new session. */
export const nextSeq = (ownerId: ID, sessions: Session[]): number => Math.max(0, ...sessionsOf(ownerId, sessions).map((s) => s.seq)) + 1;

const pad = (n: number) => String(n).padStart(4, "0");

function byOwner(sessions: Session[]): Map<ID, Session[]> {
  const out = new Map<ID, Session[]>();
  for (const s of sessions) {
    const list = out.get(s.ownerId);
    if (list) list.push(s);
    else out.set(s.ownerId, [s]);
  }
  return out;
}

/** When a session is planned (its slot) or happened (when it was closed), as a sortable "YYYY-MM-DD HHMM". */
function whenKey(s: Session, slot: Slot | undefined): string | null {
  if (slot) return `${slot.date} ${pad(slot.startMinute)}`;
  if (!s.closed) return null;
  const at = new Date(s.closed.at);
  return `${s.closed.day} ${pad(at.getHours() * 60 + at.getMinutes())}`;
}

/**
 * Display numbers per owner. Sessions that are placed or already happened are numbered 1, 2, 3 in time order;
 * waiting ones continue after them in creation order. Dropped sessions get no number.
 */
export function displayNumbers(sessions: Session[], slots: Map<ID, Slot>): Map<ID, number> {
  const out = new Map<ID, number>();
  for (const list of byOwner(sessions.filter((s) => !isDropped(s))).values()) {
    const timed: { s: Session; key: string }[] = [];
    const waiting: Session[] = [];
    for (const s of list) {
      const key = whenKey(s, slots.get(s.id));
      if (key) timed.push({ s, key });
      else waiting.push(s);
    }
    timed.sort((a, b) => a.key.localeCompare(b.key) || a.s.seq - b.s.seq);
    waiting.sort((a, b) => a.seq - b.seq);
    [...timed.map((x) => x.s), ...waiting].forEach((s, i) => out.set(s.id, i + 1));
  }
  return out;
}

export interface Lookups {
  /** Slots by session id. */
  slots: Map<ID, Slot>;
  /** Sessions by the task or project they belong to. */
  sessions: Map<ID, Session[]>;
  /** Display numbers by session id (see displayNumbers). */
  numbers: Map<ID, number>;
}

const built = new WeakMap<Snapshot, Lookups>();

/**
 * Ways to find things in a snapshot without going through all of it each time. Built the first time a snapshot is
 * asked about, then reused by everything drawn from it. That is safe because a snapshot is never changed in place:
 * any change to the data makes a new one.
 */
export function lookups(snap: Snapshot): Lookups {
  let l = built.get(snap);
  if (!l) {
    const slots = slotsBySession(snap.slots);
    l = { slots, sessions: byOwner(snap.sessions), numbers: displayNumbers(snap.sessions, slots) };
    built.set(snap, l);
  }
  return l;
}

/** The sessions of one task or project. Same as sessionsOf, but quick enough to call for every row of a list. */
export const sessionsFor = (snap: Snapshot, ownerId: ID): Session[] => lookups(snap).sessions.get(ownerId) ?? [];

/** Open, with no slot and no work yet: nothing holds it in place, so its length can change freely. */
export const isWaiting = (snap: Snapshot, s: Session): boolean =>
  !s.closed && s.workedMinutes === 0 && snap.timer.sessionId !== s.id && !lookups(snap).slots.has(s.id);
