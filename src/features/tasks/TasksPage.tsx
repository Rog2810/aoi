"use client";
import { useEffect, useState } from "react";
import { hasNoWork, isEmptyData, loadDemoData } from "@/core/commands/data";
import { sessionsOf } from "@/core/derive";
import type { ID } from "@/core/model";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { plural } from "@/ui/format";
import { Button, Panel, formStyles } from "@/ui/parts";
import NewTaskDialog from "./NewTaskDialog";
import TaskDetail from "./TaskDetail";
import TaskRow from "./TaskRow";
import { useTaskToggle } from "./useTaskToggle";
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
  const [notice, setNotice] = useState<string>();
  const { toggle, dialog } = useTaskToggle(snap, clock?.today, setNotice);
  // "/tasks?task=<id>" (from the Timebox's "Open task") opens that task's panel.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("task");
    if (id) setSelected(id);
  }, []);

  if (!snap || !clock) return <p role="status">Loading…</p>;
  const { today } = clock;
  const board = taskBoard(snap, today);
  const task = snap.tasks.find((t) => t.id === selected);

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

      {dialog}
    </>
  );
}
