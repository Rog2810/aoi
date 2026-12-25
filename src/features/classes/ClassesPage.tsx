"use client";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { gradebooks } from "@/core/grades";
import type { ID } from "@/core/model";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskActions } from "@/features/tasks/useTaskActions";
import { useClock, useSnapshot } from "@/store/react";
import { Button, Panel, useToast } from "@/ui/parts";
import AssignmentDetail from "./AssignmentDetail";
import ClassDialog from "./ClassDialog";
import ClassList from "./ClassList";
import ClassView from "./ClassView";
import { findAssignment, TITLE_ID } from "./view";
import s from "./classes.module.css";

/** What the side panel shows: an assignment or a task, one at a time. */
type Open = { kind: "assignment" | "task"; id: ID } | null;

/** The Classes page: every class at a glance, or one class at "/classes?class=<id>". Fits the window, like Calendar. */
export default function ClassesPage() {
  const snap = useSnapshot();
  const clock = useClock();
  const classId = useSearchParams().get("class");
  const [open, setOpen] = useState<Open>(null);
  const [adding, setAdding] = useState(false);
  const { say, toast } = useToast();
  const actions = useTaskActions(snap, clock?.today, say);
  const openAssignment = useCallback((id: ID) => setOpen({ kind: "assignment", id }), []);
  const openTask = useCallback((id: ID) => setOpen({ kind: "task", id }), []);
  /** Changes the address without loading anything, so it is instant and the browser's Back button works. */
  const goTo = useCallback((id: ID | null) => {
    setOpen(null);
    window.history.pushState(null, "", id ? `/classes?class=${encodeURIComponent(id)}` : "/classes");
    window.scrollTo(0, 0);
  }, []);
  // Going from the list to a class (or back) removes what was focused. Carry on from the new title, for the keyboard and screen readers.
  const shown = useRef(classId);
  useEffect(() => {
    if (shown.current === classId) return;
    shown.current = classId;
    document.getElementById(TITLE_ID)?.focus({ preventScroll: true });
  }, [classId]);

  if (!snap || !clock) return <p role="status">Loading…</p>;
  const { today } = clock;
  const books = gradebooks(snap);
  const book = books.find((b) => b.id === classId);
  const assignment = open?.kind === "assignment" ? findAssignment(snap, open.id) : undefined;
  const task = open?.kind === "task" ? snap.tasks.find((t) => t.id === open.id) : undefined;

  return (
    <>
      {book ? (
        <ClassView key={book.id} book={book} snap={snap} today={today} selected={open?.id ?? null} onOpenAssignment={openAssignment} onOpenTask={openTask} onBack={() => goTo(null)} say={say} />
      ) : books.length ? (
        <ClassList books={books} snap={snap} today={today} selected={open?.id ?? null} onOpenClass={goTo} onOpenAssignment={openAssignment} onNew={() => setAdding(true)} />
      ) : (
        <>
          <div className={s.toolbar} data-surface="page"><h1 id={TITLE_ID} tabIndex={-1} className={s.pageTitle}>Classes</h1></div>
          <Panel title="No classes yet" id="classes-welcome" decor className={s.welcome}>
            <p>Add a class with how it’s graded. Aoi keeps your average, and tells you what you need on the final.</p>
            <div><Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New class</Button></div>
          </Panel>
        </>
      )}

      {assignment && <AssignmentDetail key={assignment.assignment.id} listed={assignment} snap={snap} today={today} onClose={() => setOpen(null)} onOpenTask={openTask} say={say} />}
      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={() => setOpen(null)} onOpen={openTask} actions={actions} onNotice={say} />}
      <ClassDialog open={adding} snap={snap} onClose={() => setAdding(false)}
        onSaved={(id, name) => { setAdding(false); goTo(id); say(`${name} added. Fill in due dates and grades as they come.`); }} />
      {actions.dialog}
      {toast}
    </>
  );
}
