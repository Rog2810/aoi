/** A task's estimate and the sessions that make it up: cutting one into sessions, and changing it later. */
import { estimateMinutes, isWaiting, sessionsFor } from "./derive";
import { MIN_SESSION_MINUTES } from "./limits";
import type { Session, Task } from "./model";
import type { Snapshot } from "./snapshot";

/**
 * An estimate cut into session lengths: 180 min at 45 => 45, 45, 45, 45. The last one takes any remainder, and a
 * remainder shorter than the session minimum joins the one before it (100 at 45 => 45, 55, not 45, 45, 10).
 */
export function splitEstimate(estimate: number, preferred?: number): number[] {
  const size = preferred && preferred > 0 ? Math.min(preferred, estimate) : estimate;
  const count = Math.ceil(estimate / size);
  const parts = Array.from({ length: count }, (_, i) => (i === count - 1 ? estimate - size * i : size));
  if (parts.length > 1 && parts[parts.length - 1] < MIN_SESSION_MINUTES) parts[parts.length - 2] += parts.pop()!;
  return parts;
}

/**
 * These session lengths made to add up to `total`. Shorter: taken off the end. Longer: new sessions of the preferred
 * length are added; without one, or when it's too little for a session, the last one gets longer.
 */
function fitLengths(lengths: number[], total: number, preferred?: number): number[] {
  const out: number[] = [];
  let left = total;
  for (const n of lengths) {
    if (left <= 0) break;
    out.push(Math.min(n, left));
    left -= n;
  }
  const last = out.length - 1;
  if (left > 0) {
    if (last < 0 || (preferred && left >= MIN_SESSION_MINUTES)) out.push(...splitEstimate(left, preferred));
    else out[last] += left;
  } else if (last > 0 && out[last] < MIN_SESSION_MINUTES) out[last - 1] += out.pop()!;
  return out;
}

export type Replan =
  | {
      ok: true;
      /** Minutes that stay as they are: finished sessions, and open ones already started or on the timebox. */
      fixed: number;
      /** The waiting sessions there are now, in order, and the lengths they should have. */
      waiting: Session[];
      lengths: number[];
    }
  | { ok: false; error: string };

/**
 * What changing an open task's estimate or preferred session length does to its sessions. Only waiting sessions
 * change. A new session length cuts them again; a new estimate alone keeps the lengths there are and adds or removes
 * at the end. The Edit form shows this before saving, and updateTask carries it out.
 */
export function replan(snap: Snapshot, task: Task, estimate: number, preferred?: number): Replan {
  const own = sessionsFor(snap, task.id);
  const waiting = own.filter((s) => isWaiting(snap, s)).sort((a, b) => a.seq - b.seq);
  const fixed = estimateMinutes(own) - waiting.reduce((n, s) => n + s.plannedMinutes, 0);
  const room = estimate - fixed;
  if (room < 0) return { ok: false, error: `${fixed} min is already finished, started or on the timebox, so it can't be less than that.` };
  if (room > 0 && room < MIN_SESSION_MINUTES) return { ok: false, error: `Enter ${fixed}, or ${fixed + MIN_SESSION_MINUTES} or more: a session lasts at least ${MIN_SESSION_MINUTES} minutes.` };
  if (room === 0) return { ok: true, fixed, waiting, lengths: [] };
  const lengths = preferred === task.preferredSessionMinutes ? fitLengths(waiting.map((s) => s.plannedMinutes), room, preferred) : splitEstimate(room, preferred);
  return { ok: true, fixed, waiting, lengths };
}
