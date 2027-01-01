"use client";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { updateSettings } from "@/core/commands/settings";
import { gradebooks } from "@/core/grades";
import type { ID } from "@/core/model";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskActions } from "@/features/tasks/useTaskActions";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, Panel, useToast } from "@/ui/parts";
import AssignmentDetail from "./AssignmentDetail";
import ClassDialog from "./ClassDialog";
import ClassList from "./ClassList";
import ClassView from "./ClassView";
import { classUrl, findAssignment, TITLE_ID, type ListView } from "./view";
import s from "./classes.module.css";

/** The ⓘ guide of the list of classes. Each `target` matches a `data-guide` or a panel's `guide` prop. */
const LIST_GUIDE: GuideStep[] = [
  { target: "classes-cards", title: "Your classes", body: "The classes you’re taking, with your average so far in each, from graded work only: anything without a grade is left out, not counted as zero. Beside it is what you need on the biggest thing left to reach your goal. Click a card to open the class." },
  { target: "classes-views", title: "Active, Semester and Year", body: "Active shows the classes you’re still taking. Once you’ve marked everything in a class completed, it moves under Grades pending, below the others. With every grade in, it’s archived by itself and leaves Active. Semester and Year show every class, archived ones too. A class comes back if you remove a grade or add more work. Choose its semester with Edit class." },
  { target: "classes-aside", title: "What needs you", body: "Got these back? lists the work you marked completed that has no grade yet. Coming up lists what is overdue or due next in every class. Click one to mark it completed, add its grade or see its tasks." },
  { target: "classes-new", title: "New class", body: "Add its lectures, labs and tutorials under When it meets: they show on the calendar and block the timebox, from the first day of class to the last. Then copy how it’s graded from the syllabus: each part, its weight, and how many of its lowest grades are dropped (the ones that lower your grade the most). If one lab or quiz is worth more than the others, open its part with the arrow and type its weight. Drag a part by its dots to reorder it. If a final can replace a midterm, add that under the parts: it only happens when it helps you. No syllabus yet? Remove every part and add them later. You can change all of it later." },
];
/** The guide of one class. */
const CLASS_GUIDE: GuideStep[] = [
  { target: "class-standing", title: "Where you stand", body: "The bar is the whole class, 100 points: earned, still open and lost. The small mark is your average so far, and the line is your goal." },
  { target: "class-grades", title: "Grades", body: "Click an assignment and mark it completed once it’s handed in or written. Then you can add its grade, like 18/20 or 90. You also see the tasks and time behind it. To make a task count for one, choose the class in the task’s form. A crossed-out grade doesn’t count: it was dropped, excused or replaced by a higher one." },
  { target: "class-tools", title: "Look ahead", body: "Coming up lists when the class meets, how often you were early, late or missed it, its open tasks and the graded work left to do. To mark a day, click that class time on Events or the calendar. Only marked days are counted. The chart compares your grades with the hours you put in. The calculator shows what you need on the work that’s left: move its sliders to try grades out; nothing there is saved." },
];
/** The guide while there are no classes to show. */
const START_GUIDE: GuideStep[] = [
  { target: "classes-start", title: "Classes", body: "Add the classes you take and how each one is graded. Aoi keeps your average, and shows how the time you work on a class compares with your grades. You can show or hide this page in Settings." },
];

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
  // Kept here, so it is the same after a look at one class.
  const [view, setView] = useState<ListView>("active");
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
  const isEmpty = !snap?.settings.showClasses || !snap.classes.length;
  usePageGuide(isEmpty ? START_GUIDE : snap.classes.some((c) => c.id === classId) ? CLASS_GUIDE : LIST_GUIDE);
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
        <Panel title="Classes is hidden" id="classes-hidden" guide="classes-start" className={s.welcome}>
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
        <ClassList books={books} snap={snap} today={today} view={view} onView={setView} selected={open?.id ?? null} onOpenClass={goTo} onOpenAssignment={openAssignment} onNew={() => setAdding(true)} />
      ) : (
        <>
          <div className={s.toolbar} data-surface="page"><h1 id={TITLE_ID} tabIndex={-1} className={s.pageTitle}>Classes</h1></div>
          <Panel title="No classes yet" id="classes-welcome" guide="classes-start" decor className={s.welcome}>
            <p>Add a class with how it’s graded. Aoi keeps your average, and tells you what you need on the final. Not a student? You can hide this page in Settings.</p>
            <div><Button variant="primary" icon="plus" onClick={() => setAdding(true)}>New class</Button></div>
          </Panel>
        </>
      )}

      {assignment && <AssignmentDetail key={assignment.assignment.id} listed={assignment} snap={snap} today={today} onClose={() => setOpen(null)} onOpenTask={openTask} say={say} />}
      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={() => setOpen(null)} onOpen={openTask} actions={actions} onNotice={say}
        onOpenClass={(id, assignmentId) => (assignmentId ? openAssignment(assignmentId) : goTo(id))} />}
      <ClassDialog open={adding} snap={snap} onClose={() => setAdding(false)}
        onSaved={(id, name, hasParts) => { setAdding(false); goTo(id); say(hasParts ? `${name} added. Fill in due dates and grades as they come.` : `${name} added. Add how it’s graded when you know it.`); }} />
      {actions.dialog}
      {toast}
    </>
  );
}
