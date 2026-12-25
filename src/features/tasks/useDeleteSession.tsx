"use client";
import { useCallback, useState, type ReactNode } from "react";
import { deleteSession, restoreSession } from "@/core/commands/tasks";
import { lookups } from "@/core/derive";
import type { ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { minutesSoFar } from "@/core/timer";
import { useDispatch } from "@/store/react";
import { duration } from "@/ui/format";
import { Button, Dialog, formStyles, type Say } from "@/ui/parts";

/**
 * Deleting a session, from the task panel and the Timebox backlog. One with no work on it goes at once, with Undo in
 * the notice. One that was worked on, or is on the timer, asks first. `dialog` must be rendered. The Timebox passes
 * `change` to send the commands to its draft while one is open.
 */
export function useDeleteSession(snap: Snapshot, say: Say, change?: ReturnType<typeof useDispatch>): { remove: (sessionId: ID) => void; dialog: ReactNode } {
  const real = useDispatch();
  const dispatch = change ?? real;
  const [ask, setAsk] = useState<{ id: ID; name: string; minutes: number } | null>(null);

  const deleteNow = useCallback(async (id: ID, name: string) => {
    const session = snap.sessions.find((x) => x.id === id);
    const slot = lookups(snap).slots.get(id);
    const r = await dispatch(deleteSession, { sessionId: id });
    if (!r.ok || !session) return say(r.ok ? "Session deleted." : r.error, r.ok ? "info" : "error");
    const undo = async () => {
      const back = await dispatch(restoreSession, { session, slot });
      if (!back.ok) say(back.error, "error");
    };
    const worked = session.closed || session.workedMinutes > 0 || snap.timer.sessionId === id;
    say(`${name} deleted.`, "info", worked ? undefined : { label: "Undo", onClick: () => void undo() });
  }, [dispatch, say, snap]);

  const remove = useCallback((id: ID) => {
    const session = snap.sessions.find((x) => x.id === id);
    if (!session) return;
    const number = lookups(snap).numbers.get(id) ?? session.seq;
    const name = `${snap.tasks.find((x) => x.id === session.ownerId)?.title ?? "This task"}, session ${number}`;
    if (session.closed || session.workedMinutes > 0 || snap.timer.sessionId === id) {
      setAsk({ id, name, minutes: session.closed ? session.closed.minutes : minutesSoFar(snap, session, new Date()) });
    } else void deleteNow(id, name);
  }, [deleteNow, snap]);

  const dialog = (
    <Dialog open={ask !== null} title="Delete this session?" onClose={() => setAsk(null)}>
      {ask && (
        <>
          <p>
            “{ask.name}” will be deleted{ask.minutes > 0 ? `, and the ${duration(ask.minutes)} you worked on it will no longer count in your totals` : ""}.
            {snap.timer.sessionId === ask.id && " It’s on the timer, so the timer stops."} This can’t be undone.
          </p>
          <div className={formStyles.actions}>
            <Button onClick={() => setAsk(null)}>Keep it</Button>
            <Button variant="danger" onClick={() => { setAsk(null); void deleteNow(ask.id, ask.name); }}>Delete</Button>
          </div>
        </>
      )}
    </Dialog>
  );
  return { remove, dialog };
}
