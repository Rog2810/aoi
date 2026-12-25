"use client";
import { useCallback, useState, type ReactNode } from "react";
import { cancelTask, completeTask, deleteTask, openSubtasks, reopenTask } from "@/core/commands/tasks";
import { isDropped, sessionsFor, spentMinutes, subtasksAllDone } from "@/core/derive";
import type { DateKey, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { duration, plural } from "@/ui/format";
import { Button, Dialog, formStyles, type Say } from "@/ui/parts";
import s from "./tasks.module.css";

export interface TaskActions {
  /** Completes an open task, or reopens a closed one. */
  toggle: (task: Task) => void;
  cancel: (task: Task) => void;
  remove: (task: Task) => void;
}

/** What is being asked before going ahead. `subtasks` are the ones it could include. */
type Ask = { kind: "complete" | "cancel" | "delete"; task: Task; subtasks: Task[] } | { kind: "parent"; task: Task };

const WORDS = { complete: { title: "Complete its subtasks too?", all: "Complete all" }, cancel: { title: "Cancel its subtasks too?", all: "Cancel all" } } as const;

/**
 * Completing, reopening, cancelling and deleting tasks, shared by every page that shows them. It asks first when:
 *  - completing or cancelling a task with open subtasks: only this one, or all of them;
 *  - the last open subtask is completed: is the parent done too;
 *  - deleting, which can't be undone.
 * `dialog` must be rendered. The functions stay the same between redraws while `snap` does (pass a stable `say`).
 */
export function useTaskActions(snap: Snapshot | undefined, today: DateKey | undefined, say: Say): TaskActions & { dialog: ReactNode } {
  const dispatch = useDispatch();
  // Kept after closing, so the dialog still shows it while it fades out.
  const [ask, setAsk] = useState<Ask | null>(null);
  const [asking, setAsking] = useState(false);
  const askFor = useCallback((a: Ask) => { setAsk(a); setAsking(true); }, []);
  const close = () => setAsking(false);

  const reopen = useCallback(async (t: Task) => {
    const r = await dispatch(reopenTask, { taskId: t.id });
    if (!r.ok) say(r.error, "error");
  }, [dispatch, say]);

  const complete = useCallback(async (t: Task, withSubtasks = false) => {
    const r = await dispatch(completeTask, { taskId: t.id, withSubtasks });
    if (!r.ok) return say(r.error, "error");
    if (!t.parentId || !snap || !today) return;
    const parent = snap.tasks.find((x) => x.id === t.parentId);
    const after = snap.tasks.map((x) => (x.id === t.id ? { ...x, closed: { at: "", day: today, kind: "completed" as const } } : x));
    if (parent && subtasksAllDone(parent, after)) askFor({ kind: "parent", task: parent });
  }, [askFor, dispatch, say, snap, today]);

  const cancelNow = useCallback(async (t: Task, withSubtasks = false) => {
    const r = await dispatch(cancelTask, { taskId: t.id, withSubtasks });
    if (!r.ok) return say(r.error, "error");
    say(`${t.title} cancelled.`, "info", { label: "Undo", onClick: () => void reopen(t) });
  }, [dispatch, reopen, say]);

  const toggle = useCallback((t: Task) => {
    if (t.closed) return void reopen(t);
    const subtasks = snap ? openSubtasks(snap, t.id) : [];
    if (subtasks.length) askFor({ kind: "complete", task: t, subtasks });
    else void complete(t);
  }, [askFor, complete, reopen, snap]);

  const cancel = useCallback((t: Task) => {
    const subtasks = snap ? openSubtasks(snap, t.id) : [];
    if (subtasks.length) askFor({ kind: "cancel", task: t, subtasks });
    else void cancelNow(t);
  }, [askFor, cancelNow, snap]);

  const remove = useCallback((t: Task) => {
    askFor({ kind: "delete", task: t, subtasks: snap ? snap.tasks.filter((x) => x.parentId === t.id) : [] });
  }, [askFor, snap]);

  const deleteNow = async (t: Task, withSubtasks: boolean) => {
    close();
    const r = await dispatch(deleteTask, { taskId: t.id, withSubtasks });
    say(r.ok ? `${t.title} deleted.` : r.error, r.ok ? "info" : "error");
  };

  let title = "";
  let body: ReactNode = null;
  if (ask?.kind === "parent") {
    title = "Complete the parent too?";
    body = (
      <>
        <p>Every subtask of “{ask.task.title}” is done. Complete it as well, or keep it open for work that isn’t listed, like a final review.</p>
        <div className={formStyles.actions}>
          <Button onClick={close}>Keep it open</Button>
          <Button variant="primary" icon="check" onClick={() => { close(); void complete(ask.task); }}>Complete parent</Button>
        </div>
      </>
    );
  } else if (ask?.kind === "complete" || ask?.kind === "cancel") {
    const run = ask.kind === "complete" ? complete : cancelNow;
    title = WORDS[ask.kind].title;
    body = (
      <>
        <p>“{ask.task.title}” still has {plural(ask.subtasks.length, "open subtask")}:</p>
        <SubtaskNames tasks={ask.subtasks} />
        <div className={formStyles.actions}>
          <Button onClick={() => { close(); void run(ask.task); }}>Only this task</Button>
          <Button variant="primary" onClick={() => { close(); void run(ask.task, true); }}>{WORDS[ask.kind].all} {ask.subtasks.length + 1}</Button>
        </div>
      </>
    );
  } else if (ask) {
    title = "Delete this task?";
    const own = snap ? sessionsFor(snap, ask.task.id).filter((x) => !isDropped(x)) : [];
    const worked = spentMinutes(own);
    body = (
      <>
        <p>
          “{ask.task.title}”{own.length > 0 && ` and its ${plural(own.length, "session")}`} will be deleted. This can’t be undone.
          {worked > 0 && ` The ${duration(worked)} you worked on it will no longer count in your totals.`}
          {worked > 0 && !ask.task.closed && " To keep that time, cancel the task instead."}
        </p>
        {ask.subtasks.length > 0 && (
          <>
            <p>It has {plural(ask.subtasks.length, "subtask")}. Delete {ask.subtasks.length === 1 ? "it" : "them"} too, or keep {ask.subtasks.length === 1 ? "it as a task of its own" : "them as tasks of their own"}:</p>
            <SubtaskNames tasks={ask.subtasks} />
          </>
        )}
        <div className={formStyles.actions}>
          <Button onClick={close}>Keep it</Button>
          <Button variant="danger" onClick={() => void deleteNow(ask.task, false)}>{ask.subtasks.length ? "Only this task" : "Delete"}</Button>
          {ask.subtasks.length > 0 && <Button variant="danger" onClick={() => void deleteNow(ask.task, true)}>Delete all {ask.subtasks.length + 1}</Button>}
        </div>
      </>
    );
  }

  return { toggle, cancel, remove, dialog: <Dialog open={asking} title={title} onClose={close}>{body}</Dialog> };
}

const SubtaskNames = ({ tasks }: { tasks: Task[] }) => (
  <ul className={s.names}>{tasks.map((t) => <li key={t.id}>{t.title}</li>)}</ul>
);
