import { ChangeBuilder, type Changeset } from "../changeset";
import { done, fail, stamp, touch, type Command, type Ctx } from "../command";
import { lookups, nextSeq } from "../derive";
import type { Draft, DraftSession, ID, Session, SlotTime } from "../model";
import { applyToSnapshot, type Snapshot } from "../snapshot";
import { ownerOpen } from "../timer";
import { lengthWhenWaiting, placementProblem, slotMoment } from "./schedule";

/**
 * Draft schedules: reworking the plan on the Timebox without touching the real one, then keeping all of it or none.
 *
 * A draft stores only the sessions it changes. draftPlan lays those over the data as it is now, which gives a
 * snapshot of how everything would be if the draft were kept. The Timebox shows that snapshot, inDraft runs the usual
 * commands on it, and keepDraft saves it. So what you see is what you keep, and whatever happens in the meantime
 * (a session is finished, an event is added, a day passes) shows up in the draft by itself.
 */

/** A drafted session that can't go where the draft has it any more. */
export interface Misfit {
  session: Session;
  slot: SlotTime;
  problem: string;
  /** It goes back to waiting. False: it is left out (a project's session exists only while scheduled). */
  waits: boolean;
}

export interface DraftPlan {
  /** The data as it would be if the draft were kept now. */
  snap: Snapshot;
  /** Sessions that keeping the draft would change. */
  changed: Set<ID>;
  misfits: Misfit[];
  /** Drafted sessions that were worked on, closed or deleted since. The draft no longer decides about these. */
  overtaken: Set<ID>;
  /** How many of those the draft would have changed. */
  outdated: number;
}

const NO_DRAFT = "This draft was already kept or discarded, maybe in another tab.";

const sameTime = (a: SlotTime | undefined, b: SlotTime | undefined) =>
  a && b ? a.date === b.date && a.startMinute === b.startMinute && a.endMinute === b.endMinute : a === b;
const sameLength = (a: Session, b: Session) => a.plannedMinutes === b.plannedMinutes && a.defaultMinutes === b.defaultMinutes;

/** True when a new estimate changed the session's length since, and the draft itself had left its length alone. */
const relengthed = (d: DraftSession, real: Session) =>
  d.base !== undefined && real.defaultMinutes !== d.base.defaultMinutes && d.session.defaultMinutes === d.base.defaultMinutes && d.session.plannedMinutes === (d.session.defaultMinutes ?? d.session.plannedMinutes);

export function draftPlan(ctx: Ctx): DraftPlan {
  const { snap } = ctx;
  const drafted = snap.draft?.sessions ?? [];
  const entries = new Map(drafted.map((d) => [d.session.id, d]));
  const real = new Map(snap.sessions.map((s) => [s.id, s]));
  const realSlots = lookups(snap).slots;

  const isOvertaken = (d: DraftSession): boolean => {
    const s = real.get(d.session.id);
    if (s) return Boolean(s.closed) || snap.timer.sessionId === s.id || s.workedMinutes !== (d.base?.workedMinutes ?? 0) || !ownerOpen(snap, s);
    if (d.base && d.session.ownerType === "task") return true; // deleted; a project's session was only released when its day ended, so it can come back
    const source = d.cutFrom === undefined ? undefined : entries.get(d.cutFrom);
    return !ownerOpen(snap, d.session) || Boolean(source && isOvertaken(source));
  };
  const overtaken = new Set(drafted.filter(isOvertaken).map((d) => d.session.id));
  const applied = drafted.filter((d) => !overtaken.has(d.session.id));
  const appliedIds = new Set(applied.map((d) => d.session.id));

  // First the sessions, all without a place. New ones are numbered after any their task was given since.
  const sessions = new Map(real);
  for (const d of [...applied].sort((a, b) => a.session.seq - b.session.seq)) {
    const { id, ownerId, plannedMinutes, defaultMinutes } = d.session;
    const s = real.get(id);
    if (d.removed) sessions.delete(id);
    else if (s) sessions.set(id, relengthed(d, s) ? s : { ...s, plannedMinutes, defaultMinutes });
    else sessions.set(id, { ...d.session, seq: nextSeq(ownerId, [...sessions.values()]) });
  }
  let slots = snap.slots.filter((x) => !appliedIds.has(x.sessionId));
  /** The plan so far. A new object each time, because a snapshot is never changed in place (see lookups). */
  const soFar = (): Snapshot => ({ ...snap, draft: null, sessions: [...sessions.values()], slots });

  const problemAt = (id: ID, t: SlotTime): string | null => {
    const was = realSlots.get(id);
    if (sameTime(was, t)) return null; // it's really there already
    const problem = placementProblem({ ...ctx, snap: soFar() }, { ...t, sessionId: id }, { allowPast: true });
    if (problem) return problem;
    const onlyResized = was?.date === t.date && was.startMinute === t.startMinute;
    return !onlyResized && slotMoment(t.date, t.endMinute) <= ctx.now ? "That time has already passed." : null;
  };

  // Then their places: first the ones that stay where they really are, then the others in time order.
  const toPlace = applied
    .flatMap((d) => (d.slot && !d.removed ? [{ d, id: d.session.id, slot: d.slot, moves: !sameTime(realSlots.get(d.session.id), d.slot) }] : []))
    .sort((a, b) => Number(a.moves) - Number(b.moves) || a.slot.date.localeCompare(b.slot.date) || a.slot.startMinute - b.slot.startMinute);
  const put = (id: ID, time: SlotTime) => {
    sessions.set(id, { ...sessions.get(id)!, plannedMinutes: time.endMinute - time.startMinute });
    const record = slots.find((x) => x.sessionId === id) ?? realSlots.get(id) ?? { id: `${id}@draft`, ...stamp(ctx), sessionId: id };
    slots = [...slots.filter((x) => x.sessionId !== id), { ...record, ...time }];
  };
  const left: typeof toPlace = [];
  const longer: { id: ID; time: SlotTime }[] = [];
  for (const { d, id, slot, moves } of toPlace) {
    // Its length differs from the one it was drafted with only after a new estimate (relengthed).
    const s = sessions.get(id)!;
    const time = { ...slot, endMinute: slot.startMinute + s.plannedMinutes };
    if (time.endMinute < slot.endMinute && !problemAt(id, time)) put(id, time);
    else if (!problemAt(id, slot)) {
      put(id, slot);
      if (time.endMinute > slot.endMinute) longer.push({ id, time });
    } else {
      left.push({ d, id, slot, moves });
      if (s.ownerType === "project") sessions.delete(id);
      else sessions.set(id, { ...s, plannedMinutes: lengthWhenWaiting(s) });
    }
  }
  // Longer ones grow last, so they never push another session out of its place.
  for (const { id, time } of longer) if (!problemAt(id, time)) put(id, time);

  const kept = soFar();
  const after = new Map(kept.sessions.map((s) => [s.id, s]));
  const afterSlots = lookups(kept).slots;
  // The reasons are worked out last, when every session has the number it will be shown with.
  const misfits: Misfit[] = left.map((p) => ({ session: after.get(p.id) ?? p.d.session, slot: p.slot, problem: problemAt(p.id, p.slot) ?? "That time is taken.", waits: after.has(p.id) }));
  for (const d of drafted) {
    // A placed piece of a session that is whole again (or gone) goes with it: its minutes are part of that session.
    if (overtaken.has(d.session.id) && d.cutFrom && d.slot && !d.removed && ownerOpen(snap, d.session)) {
      misfits.push({ session: d.session, slot: d.slot, problem: "The session it was split off has been worked on, finished or deleted since, so this part goes with it.", waits: false });
    }
  }

  const differs = (id: ID, b: Session | undefined, slot: SlotTime | undefined) => {
    const a = real.get(id);
    return a && b ? !sameLength(a, b) || !sameTime(realSlots.get(id), slot) : a !== b;
  };
  return {
    snap: kept,
    changed: new Set([...appliedIds].filter((id) => differs(id, after.get(id), afterSlots.get(id)))),
    misfits,
    overtaken,
    outdated: drafted.filter((d) => overtaken.has(d.session.id) && d.base && differs(d.session.id, d.removed ? undefined : d.session, d.slot)).length,
  };
}

/** Opens a draft. It starts out the same as the real plan. */
export const startDraft: Command<void> = (ctx) => {
  if (ctx.snap.draft) return fail("A draft is already open.");
  return done(new ChangeBuilder().put("meta", { id: "draft", startedAt: ctx.now.toISOString(), sessions: [] }));
};

/**
 * The same command, but for the draft: it works on the drafted plan, with its usual rules, and what it does to
 * sessions and slots is written in the draft instead. For commands that change nothing else.
 */
export const inDraft = <A>(command: Command<A>): Command<A> => (ctx, args) => {
  if (!ctx.snap.draft) return fail(NO_DRAFT);
  const plan = draftPlan(ctx);
  const result = command({ ...ctx, snap: plan.snap }, args);
  if (!result.ok) return result;
  const ids = touchedSessions(plan.snap, result.changes);
  if (ctx.snap.timer.sessionId && ids.includes(ctx.snap.timer.sessionId)) return fail("That session is on the timer. Finish or skip it first.");
  return done(new ChangeBuilder().put("meta", redraft(ctx, ctx.snap.draft, plan, result.changes, ids)));
};

/** Every session a changeset touches, by itself or through its slot. */
function touchedSessions(before: Snapshot, c: Changeset): ID[] {
  const freed = new Set(c.del.slots);
  return [
    ...new Set([
      ...(c.put.sessions ?? []).map((s) => s.id),
      ...(c.del.sessions ?? []),
      ...(c.put.slots ?? []).map((x) => x.sessionId),
      ...before.slots.filter((x) => freed.has(x.id)).map((x) => x.sessionId),
    ]),
  ];
}

/** The draft with a change made to its plan written into it. */
function redraft(ctx: Ctx, draft: Draft, plan: DraftPlan, changes: Changeset, ids: ID[]): Draft {
  const before = new Map(plan.snap.sessions.map((s) => [s.id, s]));
  const next = applyToSnapshot(plan.snap, changes);
  const after = new Map(next.sessions.map((s) => [s.id, s]));
  const slots = lookups(next).slots;
  const real = new Map(ctx.snap.sessions.map((s) => [s.id, s]));
  const entries = new Map(draft.sessions.map((d) => [d.session.id, d]));
  const dropPieces = (source: ID) => {
    for (const [id, d] of entries) {
      if (d.cutFrom !== source) continue;
      entries.delete(id);
      dropPieces(id);
    }
  };
  // A new session made in the same go as a change to an existing one was split off it.
  const source = ids.find((id) => before.has(id));
  for (const id of ids) {
    // The draft decides about it again, as the whole session it is now, so the parts it was once split into are void.
    if (plan.overtaken.has(id)) dropPieces(id);
    const s = real.get(id);
    const old = entries.get(id);
    const slot = slots.get(id);
    entries.set(id, {
      session: after.get(id) ?? before.get(id)!,
      slot: slot && { date: slot.date, startMinute: slot.startMinute, endMinute: slot.endMinute },
      removed: after.has(id) ? undefined : true,
      base: s ? { workedMinutes: s.workedMinutes, defaultMinutes: s.defaultMinutes } : old?.base,
      cutFrom: old ? old.cutFrom : before.has(id) ? undefined : source,
    });
  }
  // Put back as it really is: the draft no longer says anything about it (unless a part of it is still split off).
  const realSlots = lookups(ctx.snap).slots;
  const sources = new Set([...entries.values()].map((d) => d.cutFrom));
  for (const id of ids) {
    const [d, s] = [entries.get(id)!, real.get(id)];
    if (s && !d.removed && !sources.has(id) && sameLength(s, d.session) && sameTime(realSlots.get(id), d.slot)) entries.delete(id);
  }
  return { ...draft, sessions: [...entries.values()] };
}

/**
 * Makes the draft the real plan and closes it, all in one go. `told` lists the misfits the user has been shown: if
 * another one turned up since, nothing is saved, so nothing is ever left out without saying so.
 */
export const keepDraft: Command<{ told: ID[] }> = (ctx, { told }) => {
  if (!ctx.snap.draft) return fail(NO_DRAFT);
  const plan = draftPlan(ctx);
  if (plan.misfits.some((m) => !told.includes(m.session.id))) return fail("Something in the draft no longer fits. Check the list, then keep it.");
  const real = new Map(ctx.snap.sessions.map((s) => [s.id, s]));
  const realSlots = lookups(ctx.snap).slots;
  const slots = lookups(plan.snap).slots;
  const after = new Map(plan.snap.sessions.map((s) => [s.id, s]));
  const b = new ChangeBuilder().del("meta", "draft");
  for (const id of plan.changed) {
    const [was, s, oldSlot, slot] = [real.get(id), after.get(id), realSlots.get(id), slots.get(id)];
    if (!s) b.del("sessions", id);
    else if (!was) b.put("sessions", { ...s, ...stamp(ctx) });
    else if (!sameLength(was, s)) b.put("sessions", touch(s, ctx));
    if (oldSlot && !slot) b.del("slots", oldSlot.id);
    else if (slot && !sameTime(oldSlot, slot)) b.put("slots", oldSlot ? touch(slot, ctx) : { ...slot, id: ctx.newId(), ...stamp(ctx) });
  }
  return done(b);
};

/** Throws the draft away. The real plan was never touched. */
export const discardDraft: Command<void> = (ctx) => (ctx.snap.draft ? done(new ChangeBuilder().del("meta", "draft")) : fail(NO_DRAFT));
