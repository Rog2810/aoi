import type { Command, Result } from "@/core/command";
import { scheduleProjectSession, scheduleSession } from "@/core/commands/schedule";
import type { DateKey } from "@/core/model";
import { dayName, duration } from "@/ui/format";
import { range, type Dragged, type Drop } from "./view";

/** Runs a command: useDispatch(), or the one that changes only the draft (useDraft). */
export type Change = <A>(command: Command<A>, args: A) => Promise<Result>;

/** Places a session, or a new one for a project, where `planDrop` said it fits. Gives what to say about it. */
export async function placeSession(change: Change, what: Exclude<Dragged, { kind: "resize" }>, date: DateKey, d: Extract<Drop, { ok: true }>, today: DateKey): Promise<{ ok: boolean; message: string }> {
  const minutes = d.end - d.start;
  const r = what.kind === "project"
    ? await change(scheduleProjectSession, { projectId: what.projectId, date, startMinute: d.start, minutes })
    : await change(scheduleSession, { sessionId: what.sessionId, date, startMinute: d.start, minutes: d.part ? minutes : undefined });
  if (!r.ok) return { ok: false, message: r.error };
  const when = `${dayName(date, today)} ${range(d.start, d.end)}`;
  return { ok: true, message: d.part ? `Placed ${duration(minutes)} at ${when}. The other ${duration(d.total - minutes)} stays unscheduled.` : `Placed at ${when}.` };
}
