"use client";
import { useCallback, useState } from "react";
import { completeTask, reopenTask } from "@/core/commands/tasks";
import { subtasksAllDone } from "@/core/derive";
import type { DateKey, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { Button, Dialog, formStyles } from "@/ui/parts";

/**
 * Completing and reopening tasks, shared by the Tasks and Home pages. After completing the last open subtask it
 * asks whether the parent is done too. `dialog` must be rendered; errors go to `onError` (pass one that stays the
 * same between redraws, so `toggle` does too).
 */
export function useTaskToggle(snap: Snapshot | undefined, today: DateKey | undefined, onError: (message: string | undefined) => void) {
  const dispatch = useDispatch();
  const [askParent, setAskParent] = useState<Task | null>(null);

  const toggle = useCallback(async (t: Task) => {
    const r = await dispatch(t.closed ? reopenTask : completeTask, { taskId: t.id });
    if (!r.ok) return onError(r.error);
    onError(undefined);
    if (t.closed || !t.parentId || !snap || !today) return;
    const parent = snap.tasks.find((x) => x.id === t.parentId);
    const after = snap.tasks.map((x) => (x.id === t.id ? { ...x, closed: { at: "", day: today, kind: "completed" as const } } : x));
    if (parent && subtasksAllDone(parent, after)) setAskParent(parent);
  }, [dispatch, onError, snap, today]);
  const completeParent = async () => {
    if (askParent) {
      const r = await dispatch(completeTask, { taskId: askParent.id });
      if (!r.ok) onError(r.error);
    }
    setAskParent(null);
  };

  const dialog = (
    <Dialog open={askParent !== null} title="Complete the parent too?" onClose={() => setAskParent(null)}>
      <p>Every subtask of “{askParent?.title}” is done. Complete it as well, or keep it open for work that isn’t listed, like a final review.</p>
      <div className={formStyles.actions}>
        <Button onClick={() => setAskParent(null)}>Keep it open</Button>
        <Button variant="primary" icon="check" onClick={() => void completeParent()}>Complete parent</Button>
      </div>
    </Dialog>
  );
  return { toggle, dialog };
}
