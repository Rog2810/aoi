import { ChangeBuilder, type Changeset } from "./changeset";
import { dayOf } from "./day";
import type { Base, DateKey } from "./model";
import { applyToSnapshot, type Snapshot } from "./snapshot";

/** What a command gets: the current data, the time, and a way to make new ids (fixed ids in tests). */
export interface Ctx {
  snap: Snapshot;
  now: Date;
  newId: () => string;
}

/** A command either fails with a message (and optional per-field messages for forms) or returns its changes. */
export type Result = { ok: true; changes: Changeset } | { ok: false; error: string; fields?: Record<string, string> };

/**
 * A user action or background job, as a pure function: data in, changes out. No database, no React, no clock.
 * The store runs it inside one transaction and saves the changes all together.
 */
export type Command<A> = (ctx: Ctx, args: A) => Result;

export const fail = (error: string, fields?: Record<string, string>): Result => ({ ok: false, error, fields });
export const done = (b: ChangeBuilder): Result => ({ ok: true, changes: b.build() });

/** Creation fields for a new record. */
export const stamp = (ctx: Ctx): Pick<Base, "createdAt" | "updatedAt" | "rev"> => {
  const at = ctx.now.toISOString();
  return { createdAt: at, updatedAt: at, rev: 1 };
};

/** A copy marked as edited now. */
export const touch = <T extends Base>(record: T, ctx: Ctx): T => ({ ...record, updatedAt: ctx.now.toISOString(), rev: record.rev + 1 });

/** The user's current day (see day.ts). */
export const todayOf = (ctx: Ctx): DateKey => dayOf(ctx.now, ctx.snap.settings.dayEndMinute);

/** Runs a command against an in-memory snapshot. Used by tests, and anywhere a preview is needed. */
export function execute<A>(snap: Snapshot, command: Command<A>, args: A, now: Date, newId: () => string = () => crypto.randomUUID()): { result: Result; snap: Snapshot } {
  const result = command({ snap, now, newId }, args);
  return { result, snap: result.ok ? applyToSnapshot(snap, result.changes) : snap };
}
