/**
 * The session timer and today's queue, worked out from stored facts (the Timer record, sessions, slots, the
 * queue's skip/pin choices). Pure: the clock face, "time's up" and the queue order are never stored.
 */
import type { DateKey, ID, Session, Slot } from "./model";
import type { Snapshot } from "./snapshot";

/** A paused session shows a nudge after this many minutes. */
export const PAUSE_NUDGE_MINUTES = 5;
/** A session left paused this long is ended: worked time is kept, the rest goes back to waiting. */
export const PAUSE_LIMIT_MINUTES = 60;
/** "Keep working" adds this much. */
export const EXTEND_MINUTES = 15;
/** Nothing is released at the end of a day while something was active this recently. */
export const RECENT_ACTIVITY_MINUTES = 60;

export interface TimerFace {
  session?: Session;
  /** Seconds worked so far in the session, including the running stretch, never more than planned. */
  seconds: number;
  plannedSeconds: number;
  running: boolean;
  /** Time is up: the user chooses what's next (keep working, next session, finish). */
  due: boolean;
  /** Minutes since the timer was paused, or null while running or idle. */
  pausedMinutes: number | null;
}

export function timerFace(snap: Snapshot, now: Date): TimerFace {
  const t = snap.timer;
  const session = t.sessionId ? snap.sessions.find((s) => s.id === t.sessionId && !s.closed) : undefined;
  if (!session) return { seconds: 0, plannedSeconds: 0, running: false, due: false, pausedMinutes: null };
  const plannedSeconds = session.plannedMinutes * 60;
  const running = t.runningSince !== null;
  const raw = t.bankedSeconds + (running ? Math.max(0, (now.getTime() - Date.parse(t.runningSince!)) / 1000) : 0);
  const seconds = Math.min(plannedSeconds, raw);
  const pausedMinutes = !running && t.lastActiveAt ? (now.getTime() - Date.parse(t.lastActiveAt)) / 60000 : null;
  return { session, seconds, plannedSeconds, running, due: seconds >= plannedSeconds, pausedMinutes };
}

/** Whole minutes worked on an open session so far. When it's on the timer this includes the clock, even while it runs. */
export const minutesSoFar = (snap: Snapshot, s: Session, now: Date): number =>
  snap.timer.sessionId === s.id ? Math.floor(timerFace(snap, now).seconds / 60) : s.workedMinutes;

/** When the clock last ran: now while it runs (or the moment its time was up, if that came first), else when it was paused. */
export function lastRan(snap: Snapshot, now: Date): Date {
  const t = snap.timer;
  if (!t.runningSince) return t.lastActiveAt ? new Date(t.lastActiveAt) : now;
  const timeUp = Date.parse(t.runningSince) + (timerFace(snap, now).plannedSeconds - t.bankedSeconds) * 1000;
  return new Date(Math.min(now.getTime(), timeUp));
}

export interface QueueItem { session: Session; slot?: Slot }

/** Is the session's owner still open (task not closed, project active)? */
export function ownerOpen(snap: Snapshot, s: Session): boolean {
  if (s.ownerType === "project") return snap.projects.some((p) => p.id === s.ownerId && p.status === "active");
  const t = snap.tasks.find((x) => x.id === s.ownerId);
  return Boolean(t && !t.closed);
}

/**
 * Today's queue, in order: the pinned session (chosen with "next session of this task"), the session on the timer,
 * other started sessions (most recently worked first), today's placed sessions by time, then skipped ones in the
 * order they were skipped. Started sessions from earlier days stay in it, so work past midnight carries on.
 */
export function todaysQueue(snap: Snapshot, today: DateKey): QueueItem[] {
  const q = snap.queue.day === today ? snap.queue : { skipped: [] as ID[], pinnedId: null as ID | null };
  const slots = new Map(snap.slots.map((s) => [s.sessionId, s]));
  const started = (s: Session) => s.workedMinutes > 0 || snap.timer.sessionId === s.id;
  const items = snap.sessions
    .filter((s) => !s.closed && ownerOpen(snap, s))
    .filter((s) => slots.get(s.id)?.date === today || started(s) || s.id === q.pinnedId)
    .map((session) => ({ session, slot: slots.get(session.id) }));

  const rank = (i: QueueItem) => {
    const s = i.session;
    if (s.id === q.pinnedId) return 0;
    if (q.skipped.includes(s.id)) return 4;
    if (snap.timer.sessionId === s.id) return 1;
    return started(s) ? 2 : 3;
  };
  const when = (i: QueueItem) => (i.slot ? `${i.slot.date} ${String(i.slot.startMinute).padStart(4, "0")}` : "~");
  return items.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 4 ? q.skipped.indexOf(a.session.id) - q.skipped.indexOf(b.session.id) : 0) ||
      (rank(a) === 2 ? b.session.updatedAt.localeCompare(a.session.updatedAt) : 0) ||
      when(a).localeCompare(when(b)),
  );
}

/** The session the timer shows: the one on the timer if any, otherwise the front of today's queue. */
export function currentItem(snap: Snapshot, today: DateKey): QueueItem | undefined {
  const queue = todaysQueue(snap, today);
  return queue.find((i) => i.session.id === snap.timer.sessionId) ?? queue[0];
}

/** The owner's next unfinished session after this one (by creation order), even if it has no slot today. */
export function nextOfSameOwner(snap: Snapshot, s: Session): Session | undefined {
  return snap.sessions.filter((x) => x.ownerId === s.ownerId && x.id !== s.id && !x.closed && x.seq > s.seq).sort((a, b) => a.seq - b.seq)[0];
}
