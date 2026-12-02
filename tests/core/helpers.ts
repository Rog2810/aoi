import { execute, type Command, type Result } from "../../src/core/command";
import type { Session, Slot, Task } from "../../src/core/model";
import { toRecords, type Snapshot } from "../../src/core/snapshot";

/** Local time on 2026-12-01 (a Tuesday) unless another date is given. */
export const at = (hhmm = "12:00", date = "2026-12-01") => {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, d, h, min);
};

/** Predictable ids: id1, id2, ... skipping any already used in the snapshot. */
export const ids = (snap?: Snapshot) => {
  const used = new Set(snap ? Object.values(toRecords(snap)).flat().map((r) => (r as { id: string }).id) : []);
  let n = 0;
  return () => {
    let id: string;
    do id = `id${++n}`;
    while (used.has(id));
    return id;
  };
};

/** Runs a command and fails the test if it did not succeed. */
export function ok<A>(snap: Snapshot, command: Command<A>, args: A, now = at(), newId = ids(snap)): Snapshot {
  const { result, snap: next } = execute(snap, command, args, now, newId);
  if (!result.ok) throw new Error(`expected success, got: ${result.error} ${JSON.stringify(result.fields ?? {})}`);
  return next;
}

export function err<A>(snap: Snapshot, command: Command<A>, args: A, now = at()): Extract<Result, { ok: false }> {
  const { result } = execute(snap, command, args, now, ids());
  if (result.ok) throw new Error("expected a failure");
  return result;
}

const stamp = { createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", rev: 1 };
export const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, ...stamp, title: id, dueDate: "2026-12-10", categoryIds: [], tagIds: [], ...extra });
export const session = (id: string, ownerId: string, seq: number, extra: Partial<Session> = {}): Session => ({
  id, ...stamp, ownerType: "task", ownerId, seq, plannedMinutes: 30, workedMinutes: 0, ...extra,
});
export const slot = (sessionId: string, date: string, start: number, end: number): Slot => ({ id: `${sessionId}-slot`, ...stamp, sessionId, date, startMinute: start, endMinute: end });
