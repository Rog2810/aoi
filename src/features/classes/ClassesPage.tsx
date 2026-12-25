"use client";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { updateSettings } from "@/core/commands/settings";
import { gradebooks } from "@/core/grades";
import type { ID } from "@/core/model";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskActions } from "@/features/tasks/useTaskActions";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { Button, Panel, useToast } from "@/ui/parts";
import AssignmentDetail from "./AssignmentDetail";
import ClassDialog from "./ClassDialog";
import ClassList from "./ClassList";
import ClassView from "./ClassView";
import { classUrl, findAssignment, TITLE_ID } from "./view";
import s from "./classes.module.css";

/** What the side panel shows: an assignment or a task, one at a time. */
type Open = { kind: "assignment" | "task"; id: ID } | null;

/** The Classes page: every class at a glance, or one class at "/classes?class=<id>". Fits the window, like Calendar. */
export default function ClassesPage() {
  const snap = useSnapshot();
  const clock = useClock();
  const dispatch = useDispatch();
  const address = useSearchParams();
  const classId = address.get("class");
  // "&assignment=<id>" (from a task's panel on another page) starts with that assignment open.
  const [open, setOpen] = useState<Open>(() => { const id = address.get("assignment"); return id ? { kind: "assignment", id } : null; });
  const [adding, setAdding] = useState(false);
  const { say, toast } = useToast();
  const actions = useTaskActions(snap, clock?.today, say);
  const openAssignment = useCallback((id: ID) => setOpen({ kind: "assignment", id }), []);
  const openTask = useCallback((id: ID) => setOpen({ kind: "task", id }), []);
  /** Changes the address without loading anything, so it is instant and the browser's Back button works. */
  const goTo = useCallback((id: ID | null) => {
    setOpen(null);
    window.history.pushState(null, "", id ? classUrl(id) : "/classes");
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
  if (!snap.settings.showClasses) {
    // It's out of the menu then, but the address still works.
    const show = async () => {
      const r = await dispatch(updateSettings, { showClasses: true });
      say(r.ok ? "Classes is back in the menu." : r.error, r.ok ? "info" : "error");
    };
    return (
      <>
        <div className={s.toolbar} data-surface="page"><h1 className={s.pageTitle}>Classes</h1></div>
        <Panel title="Classes is hidden" id="classes-hidden" className={s.welcome}>
          <p>You hid it in Settings. Your classes and grades are kept.</p>
          <div><Button variant="primary" onClick={() => void show()}>Show it again</Button></div>
        </Panel>
        {toast}
      </>
    );
  }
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
            <p>Add a class with how it’s graded. Aoi keeps your average, and tells you what you need on the final. Not a student? You can hide this page in Settings.</p>
            <div><Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New class</Button></div>
          </Panel>
        </>
      )}

      {assignment && <AssignmentDetail key={assignment.assignment.id} listed={assignment} snap={snap} today={today} onClose={() => setOpen(null)} onOpenTask={openTask} say={say} />}
      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={() => setOpen(null)} onOpen={openTask} actions={actions} onNotice={say}
        onOpenClass={(id, assignmentId) => (assignmentId ? openAssignment(assignmentId) : goTo(id))} />}
      <ClassDialog open={adding} snap={snap} onClose={() => setAdding(false)}
        onSaved={(id, name) => { setAdding(false); goTo(id); say(`${name} added. Fill in due dates and grades as they come.`); }} />
      {actions.dialog}
      {toast}
    </>
  );
}
