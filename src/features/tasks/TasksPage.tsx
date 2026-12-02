"use client";
import { useEffect, useState } from "react";
import { hasNoWork, isEmptyData, loadDemoData } from "@/core/commands/data";
import { completeTask, reopenTask } from "@/core/commands/tasks";
import { sessionsOf, subtasksAllDone } from "@/core/derive";
import type { ID, Task } from "@/core/model";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { plural } from "@/ui/format";
import { Button, Dialog, Panel, formStyles } from "@/ui/parts";
import NewTaskDialog from "./NewTaskDialog";
import TaskDetail from "./TaskDetail";
import TaskRow from "./TaskRow";
import { taskBoard } from "./view";
import s from "./tasks.module.css";

const COLUMNS = [
  { key: "notStarted", title: "Not started", code: "01 / TODO", empty: "Nothing waiting." },
  { key: "inProgress", title: "In progress", code: "02 / WIP", empty: "Nothing started yet." },
  { key: "completedToday", title: "Completed today", code: "03 / DONE", empty: "Nothing completed today." },
] as const;

export default function TasksPage() {
  const snap = useSnapshot();
  const clock = useClock();
  const dispatch = useDispatch();
  const [selected, setSelected] = useState<ID | null>(null);
  const [adding, setAdding] = useState(false);
  const [askParent, setAskParent] = useState<Task | null>(null);
  const [notice, setNotice] = useState<string>();
  // "/tasks?task=<id>" (from the Timebox's "Open task") opens that task's panel.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("task");
    if (id) setSelected(id);
  }, []);

  if (!snap || !clock) return <p role="status">Loading…</p>;
  const { today } = clock;
  const board = taskBoard(snap, today);
  const task = snap.tasks.find((t) => t.id === selected);

  /** Completes or reopens. After completing the last open subtask, asks whether the parent is done too. */
  const toggle = async (t: Task) => {
    const r = await dispatch(t.closed ? reopenTask : completeTask, { taskId: t.id });
    if (!r.ok) return setNotice(r.error);
    setNotice(undefined);
    if (t.closed || !t.parentId) return;
    const parent = snap.tasks.find((x) => x.id === t.parentId);
    const after = snap.tasks.map((x) => (x.id === t.id ? { ...x, closed: { at: "", day: today, kind: "completed" as const } } : x));
    if (parent && subtasksAllDone(parent, after)) setAskParent(parent);
  };
  const completeParent = async () => {
    if (askParent) {
      const r = await dispatch(completeTask, { taskId: askParent.id });
      if (!r.ok) setNotice(r.error);
    }
    setAskParent(null);
  };

  const open = board.notStarted.length + board.inProgress.length;

  return (
    <>
      <div className={s.toolbar}>
        <h1 className={s.pageTitle}>Tasks</h1>
        <span className={s.grow} />
        <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New task</Button>
      </div>

      {notice && (
        <div className={s.notice} role="alert">
          <span>{notice}</span>
          <Button size="small" icon="close" aria-label="Dismiss" onClick={() => setNotice(undefined)} />
        </div>
      )}

      {hasNoWork(snap) ? (
        <Panel title="Welcome" id="welcome" code="00 / START" decor className={s.welcome}>
          <p>No tasks yet. Create your first one{isEmptyData(snap) ? ", or load demo data to look around (you can clear it later)" : ""}.</p>
          <div className={formStyles.actions} style={{ justifyContent: "flex-start" }}>
            <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New task</Button>
            {isEmptyData(snap) && <Button onClick={async () => { const r = await dispatch(loadDemoData, undefined); if (!r.ok) setNotice(r.error); }}>Load demo data</Button>}
          </div>
        </Panel>
      ) : (
        <div className={`${s.board} ${task ? s.withPanel : ""}`}>
          <p className="sr-only" role="status">{plural(open, "open task")}, {board.completedToday.length} completed today.</p>
          {COLUMNS.map((c, i) => {
            const list = board[c.key];
            return (
              <Panel key={c.key} title={c.title} id={`col-${c.key}`} count={list.length} code={c.code} delay={i * 60}>
                {list.length === 0 ? (
                  <p className={s.empty}>{c.empty}</p>
                ) : (
                  <ul className={s.list} data-scroll="drag">
                    {list.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        own={sessionsOf(t.id, snap.sessions)}
                        parent={snap.tasks.find((p) => p.id === t.parentId)}
                        color={categoryColor(t.categoryIds, snap.categories)}
                        today={today}
                        selected={t.id === selected}
                        onOpen={() => setSelected(t.id)}
                        onToggle={() => void toggle(t)}
                      />
                    ))}
                  </ul>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={() => setSelected(null)} onOpen={setSelected} onToggle={(t) => void toggle(t)} />}

      <NewTaskDialog open={adding} onClose={() => setAdding(false)} today={today} snap={snap} />

      <Dialog open={askParent !== null} title="Complete the parent too?" onClose={() => setAskParent(null)}>
        <p>Every subtask of “{askParent?.title}” is done. Complete it as well, or keep it open for work that isn’t listed, like a final review.</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setAskParent(null)}>Keep it open</Button>
          <Button variant="primary" icon="check" onClick={() => void completeParent()}>Complete parent</Button>
        </div>
      </Dialog>
    </>
  );
}
