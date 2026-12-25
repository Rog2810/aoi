"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { hasNoWork, isEmptyData, loadDemoData } from "@/core/commands/data";
import { sessionsFor } from "@/core/derive";
import type { ID } from "@/core/model";
import ProjectDialog from "@/features/timebox/ProjectDialog";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { plural } from "@/ui/format";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, Panel, formStyles, useToast } from "@/ui/parts";
import NewTaskDialog from "./NewTaskDialog";
import TaskDetail from "./TaskDetail";
import TaskRow from "./TaskRow";
import { useTaskActions } from "./useTaskActions";
import { taskBoard } from "./view";
import s from "./tasks.module.css";

const COLUMNS = [
  { key: "notStarted", guide: "tasks-not-started", title: "Not started", empty: "Nothing waiting." },
  { key: "inProgress", guide: "tasks-in-progress", title: "In progress", empty: "Nothing started yet." },
  { key: "closedToday", guide: "tasks-closed", title: "Closed today", empty: "Nothing closed today." },
] as const;

/** The ⓘ guide. Each `target` matches a `data-guide` or a panel's `guide` prop. */
const GUIDE: GuideStep[] = [
  { target: "tasks-not-started", title: "Not started", body: "Tasks you haven't worked on yet, by due date. The number is the days left, red once it's overdue. Click a task to see its sessions, add more, or edit it. The tick completes it." },
  { target: "tasks-in-progress", title: "In progress", body: "A task moves here by itself once you've worked on it. The line under its title counts its finished sessions." },
  { target: "tasks-closed", title: "Closed today", body: "Tasks you completed or cancelled today. Undo opens one again and brings its sessions back, but they need a new place in the Timebox." },
  { target: "tasks-new", title: "New task", body: "Give it a due date and a guess at how long it will take. Aoi splits that time into sessions, which wait in the Timebox until you place them." },
  { target: "tasks-project", title: "New project", body: "For ongoing work with no due date, like a portfolio. Projects are listed in the Timebox, on the Projects tab. You can link a task to one in the task's form." },
];
/** The guide while there is nothing on the board yet. */
const START_GUIDE: GuideStep[] = [
  { target: "tasks-start", title: "Tasks", body: "Add something you need to do, when it's due and a guess at how long it will take. Aoi splits that time into sessions you can place in the Timebox. Your tasks then show here: not started, in progress and closed today." },
  { target: "tasks-project", title: "New project", body: "For ongoing work with no due date, like a portfolio. Projects are listed in the Timebox, on the Projects tab." },
];

export default function TasksPage() {
  const snap = useSnapshot();
  const clock = useClock();
  const dispatch = useDispatch();
  const router = useRouter();
  const [selected, setSelected] = useState<ID | null>(null);
  const [adding, setAdding] = useState(false);
  const [addingProject, setAddingProject] = useState(false);
  const { say, toast } = useToast();
  const actions = useTaskActions(snap, clock?.today, say);
  usePageGuide(snap && hasNoWork(snap) ? START_GUIDE : GUIDE);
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
      <div className={s.toolbar} data-surface="page">
        <h1 className={s.pageTitle}>Tasks</h1>
        <span className={s.grow} />
        <div className={s.create}>
          <span data-guide="tasks-project"><Button icon="plus" onClick={() => setAddingProject(true)}>New project</Button></span>
          <span data-guide="tasks-new"><Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New task</Button></span>
        </div>
      </div>

      {hasNoWork(snap) ? (
        <Panel title="Welcome" id="welcome" guide="tasks-start" decor className={s.welcome}>
          <p>No tasks yet. Create your first one{isEmptyData(snap) ? ", or load demo data to look around (you can clear it later)" : ""}.</p>
          <div className={formStyles.actions} style={{ justifyContent: "flex-start" }}>
            <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New task</Button>
            {isEmptyData(snap) && <Button onClick={async () => { const r = await dispatch(loadDemoData, undefined); if (!r.ok) say(r.error, "error"); }}>Load demo data</Button>}
          </div>
        </Panel>
      ) : (
        <div className={`${s.board} ${task ? s.withPanel : ""}`}>
          <p className="sr-only" role="status">{plural(open, "open task")}, {board.closedToday.filter((t) => t.closed?.kind === "completed").length} completed today.</p>
          {COLUMNS.map((c, i) => {
            const list = board[c.key];
            return (
              <Panel key={c.key} title={c.title} id={`col-${c.key}`} guide={c.guide} count={list.length} delay={i * 60}>
                {list.length === 0 ? (
                  <p className={s.empty}>{c.empty}</p>
                ) : (
                  <ul className={s.list} data-scroll="drag">
                    {list.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        own={sessionsFor(snap, t.id)}
                        parent={snap.tasks.find((p) => p.id === t.parentId)}
                        color={categoryColor(t.categoryIds, snap.categories)}
                        today={today}
                        selected={t.id === selected}
                        onOpen={() => setSelected(t.id)}
                        onToggle={() => actions.toggle(t)}
                      />
                    ))}
                  </ul>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={() => setSelected(null)} onOpen={setSelected} actions={actions} onNotice={say} />}

      <NewTaskDialog open={adding} onClose={() => setAdding(false)} today={today} snap={snap} />
      <ProjectDialog
        open={addingProject}
        snap={snap}
        onClose={() => setAddingProject(false)}
        // Projects are listed in the Timebox, so the notice offers to go there.
        onSaved={(message) => say(message, "info", { label: "Open in Timebox", onClick: () => router.push("/timebox?tab=projects") })}
      />
      {actions.dialog}
      {toast}
    </>
  );
}
