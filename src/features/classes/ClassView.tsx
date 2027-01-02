"use client";
import { Fragment, useState } from "react";
import { deleteClass } from "@/core/commands/classes";
import { assignmentMinutes, classMinutes, classTasks } from "@/core/classWork";
import { sessionsFor, spentMinutes, estimateMinutes } from "@/core/derive";
import { average, countedAverage, droppedIds, isWaitingForGrade, percentOf, placed, replacedGrades, replacerOf, standing, weightTotal, worth, type BookPart, type Gradebook, type Tries } from "@/core/grades";
import type { Assignment, DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { AttendanceBar } from "@/features/events/bits";
import { useDispatch } from "@/store/react";
import { duration, shortDate } from "@/ui/format";
import { Button, Dialog, Divider, formStyles, Label, Panel, Tabs, Tag, type Say } from "@/ui/parts";
import AssignmentDialog from "./AssignmentDialog";
import { ClassMark, DaysLeft, GradeBar, Percent } from "./bits";
import Calculator from "./Calculator";
import ClassDialog from "./ClassDialog";
import { AddGrade } from "./ClassList";
import GradeChart from "./GradeChart";
import { classAttendance, comingUp, decimal, inSentence, kindName, meetingText, roughDuration, semesterName, taskNote, TITLE_ID } from "./view";
import s from "./classes.module.css";

type TabId = "grades" | "calc" | "chart" | "next";

interface Props {
  book: Gradebook;
  snap: Snapshot;
  today: DateKey;
  selected: ID | null;
  onOpenAssignment: (id: ID) => void;
  onOpenTask: (id: ID) => void;
  onBack: () => void;
  say: Say;
}

/** One class: where it stands, its grades, and beside them what is coming up, the chart and the calculator. */
export default function ClassView({ book, snap, today, selected, onOpenAssignment, onOpenTask, onBack, say }: Props) {
  const dispatch = useDispatch();
  // Narrow windows show one of the four at a time. Wide ones always show the grades, so "grades" means what is coming up there.
  const [tab, setTab] = useState<TabId>("next");
  const [dialog, setDialog] = useState<"edit" | "delete" | "assignment" | null>(null);
  // Kept here, so they are still there after a look at another tab.
  const [tries, setTries] = useState<Tries>({});
  const [others, setOthers] = useState(false);
  const all = placed(book);
  const where = standing(book);
  const archived = where === "archived";
  const total = weightTotal(book.parts);
  // A class can be added before its syllabus is out.
  const hasParts = book.parts.length > 0;
  const dropped = droppedIds(book);
  const replaced = replacedGrades(book);
  const right = tab === "grades" ? "next" : tab;

  const remove = async () => {
    setDialog(null);
    const r = await dispatch(deleteClass, { id: book.id });
    if (!r.ok) return say(r.error, "error");
    say(`${book.name} deleted.`);
    onBack();
  };

  return (
    <div className={s.page}>
      <div className={s.toolbar} data-surface="page">
        <Button icon="left" aria-label="Back to all classes" onClick={onBack} />
        <h1 id={TITLE_ID} tabIndex={-1} className={s.pageTitle}>{book.name}</h1>
        <span className={s.hint}><ClassMark color={book.color} /> {[book.code, book.semester && semesterName(book.semester)].filter(Boolean).join(" · ")}</span>
        {where !== "active" && <Tag soft>{archived ? "Archived" : "Grades pending"}</Tag>}
        <span className={s.grow} />
        <Button onClick={() => setDialog("edit")}>Edit class</Button>
        <Button variant="danger" onClick={() => setDialog("delete")}>Delete</Button>
      </div>

      <section className={s.report} aria-label={archived ? "Final grade" : "Grade so far"} data-guide="class-standing">
        <span className={`${s.stat} ${s.lead}`}><Percent value={average(book)} /><span className={s.label}><i className={s.keyAverage} aria-hidden="true" />{archived ? "Final grade" : "Average so far"}</span></span>
        <span className={s.stat}><Percent value={book.goal} /><span className={s.label}><i className={s.keyGoal} aria-hidden="true" />Goal</span></span>
        <span className={s.stat}><b>{roughDuration(classMinutes(snap, book.id))}</b><span className={s.label}>Time worked</span></span>
        <GradeBar book={book} />
      </section>

      <div className={s.narrowTabs} data-guide="class-tools">
        <Tabs<TabId> idBase="class-narrow" label="Parts of this class" value={tab} onChange={setTab}
          tabs={[{ id: "next", label: "Next" }, { id: "grades", label: "Grades" }, { id: "chart", label: "Time" }, { id: "calc", label: "Calculator" }]} />
      </div>
      <div className={s.halves} data-tab={tab} id="class-narrow-panel">
        <Panel title="Grades" id="class-grades" count={hasParts ? `${all.filter((x) => x.assignment.grade).length} of ${all.length}` : undefined} className={s.left} guide="class-grades"
          actions={hasParts && <Button size="small" icon="plus" onClick={() => setDialog("assignment")}>Add</Button>}>
          {!hasParts && (
            <div className={s.warnBar}>
              <span>How this class is graded is missing. Add it when you have the syllabus.</span>
              <Button size="small" onClick={() => setDialog("edit")}>Add grading</Button>
            </div>
          )}
          {hasParts && total !== 100 && (
            <div className={s.warnBar}>
              <span>The weights add up to {decimal(total)}%, not 100%. Grades are worked out of {decimal(total)} for now.</span>
              <Button size="small" onClick={() => setDialog("edit")}>Fix weights</Button>
            </div>
          )}
          {hasParts && <div className={s.colHead} aria-hidden="true"><span /><span className={s.label}>Time</span><span className={s.label}>Grade</span></div>}
          <div className={s.list} data-scroll="">
            {book.parts.map((p) => <PartGrades key={p.id} book={book} part={p} snap={snap} today={today} dropped={dropped} replaced={replaced} selected={selected} onOpen={onOpenAssignment} />)}
          </div>
        </Panel>
        <section className={`${s.plate} ${s.right}`} aria-label="What is coming up, chart and calculator" data-guide="class-tools">
          <div className={s.wideTabs}>
            <Tabs<TabId> idBase="class" label="Coming up, chart or calculator" value={right} onChange={setTab}
              tabs={[{ id: "next", label: "Coming up" }, { id: "chart", label: "Time and grade" }, { id: "calc", label: "Calculator" }]} />
          </div>
          <div className={s.tabPanel} id="class-panel" role="tabpanel" aria-labelledby={`class-tab-${right}`}>
            {right === "next" && <Next book={book} snap={snap} today={today} selected={selected} onOpenAssignment={onOpenAssignment} onOpenTask={onOpenTask} />}
            {right === "chart" && <GradeChart book={book} snap={snap} today={today} others={others} onOthers={setOthers} onOpen={onOpenAssignment} />}
            {right === "calc" && <Calculator book={book} tries={tries} onTries={setTries} />}
          </div>
        </section>
      </div>

      <ClassDialog open={dialog === "edit"} snap={snap} editing={book.id} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); say("Class saved."); }} />
      <AssignmentDialog open={dialog === "assignment"} book={book} snap={snap} today={today} onClose={() => setDialog(null)} onSaved={(title) => { setDialog(null); say(`${title} added.`); }} />
      <Dialog open={dialog === "delete"} title="Delete this class?" onClose={() => setDialog(null)}>
        <p>“{book.name}” and its grades will be deleted. This can’t be undone. Its tasks and the time you worked on them are kept.</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setDialog(null)}>Keep it</Button>
          <Button variant="danger" onClick={() => void remove()}>Delete</Button>
        </div>
      </Dialog>
    </div>
  );
}

/** One part of the grade: its weight and average, then its assignments. */
function PartGrades({ book, part, snap, today, dropped, replaced, selected, onOpen }: {
  book: Gradebook; part: BookPart; snap: Snapshot; today: DateKey; dropped: Set<ID>; replaced: ReturnType<typeof replacedGrades>; selected: ID | null; onOpen: (id: ID) => void;
}) {
  const now = countedAverage(book, part);
  const by = replacerOf(book, part);
  const several = part.assignments.length > 1;
  // When they aren't all worth the same, each row says what it is worth instead.
  const uneven = several && part.assignments.some((a) => a.weight !== undefined);
  const usual = part.assignments.find((a) => !a.excused);
  const rules = [several && !uneven && usual && `${decimal(worth(book, part, usual))}% each`, several && part.dropLowest > 0 && `lowest ${part.dropLowest === 1 ? "one" : part.dropLowest} dropped`, by && `${inSentence(by.name)} can replace ${several ? "the lowest" : "it"}`].filter(Boolean).join(" · ");
  const instead = (id: ID) => {
    const r = replaced.get(id);
    return r ? ` · ${inSentence(r.by.name)} counts instead, ${decimal(r.percent)}%` : "";
  };
  return (
    <section className={s.part} aria-label={part.name}>
      <Divider label={part.name} right={
        <>
          <span className={s.weight}>{decimal(part.weight)}%{rules && <span className={s.wideOnly}> · {rules}</span>}</span>
          {several && now !== null && <span className={s.num}><span className="sr-only">average </span>{decimal(now)}%</span>}
        </>
      } />
      {part.assignments.map((a) => (
        <button key={a.id} type="button" className={`${s.row} ${s.gradeRow} ${a.excused || dropped.has(a.id) || replaced.has(a.id) ? s.off : ""} ${a.id === selected ? s.sel : ""}`} onClick={() => onOpen(a.id)}>
          <span className={s.text}>
            <span className={s.name}><span>{a.title}</span>{a.excused ? <Tag soft>Excused</Tag> : dropped.has(a.id) ? <Tag soft>Dropped</Tag> : replaced.has(a.id) && <Tag soft>Replaced</Tag>}</span>
            <small>{a.grade ? `Graded ${shortDate(a.grade.day)}${instead(a.id)}` : a.completedDay ? `Completed ${shortDate(a.completedDay)}` : a.dueDate ? `Due ${shortDate(a.dueDate)}` : "No date yet"}{uneven && !a.excused && ` · worth ${decimal(worth(book, part, a))}%`}</small>
          </span>
          <span className={s.time}>{assignmentMinutes(snap, a.id) > 0 && duration(assignmentMinutes(snap, a.id))}</span>
          <span className={s.grade}><GradeCell a={a} today={today} /></span>
        </button>
      ))}
    </section>
  );
}

function GradeCell({ a, today }: { a: Assignment; today: DateKey }) {
  if (a.grade) return <b>{decimal(percentOf(a)!)}%</b>;
  if (isWaitingForGrade(a)) return <AddGrade />;
  return a.dueDate && !a.excused ? <DaysLeft due={a.dueDate} today={today} quiet /> : null;
}

/** When the class meets, how often the user made it there, its open tasks, and its work still to complete that has a date. */
function Next({ book, snap, today, selected, onOpenAssignment, onOpenTask }: Pick<Props, "book" | "snap" | "today" | "selected" | "onOpenAssignment" | "onOpenTask">) {
  const tasks = classTasks(snap, book.id).filter((t) => !t.closed).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const next = comingUp([book]);
  const attendance = classAttendance(book);
  return (
    <div className={s.list} data-scroll="">
      {book.meetings && (
        <>
          <Divider label="Class times" right={<Label>{shortDate(book.firstDay!)} – {shortDate(book.lastDay!)}</Label>} />
          <dl className={s.kv}>
            {book.meetings.map((m) => <Fragment key={m.id}><dt>{kindName(m.kind)}</dt><dd>{meetingText(m)}{m.place && ` · ${m.place}`}</dd></Fragment>)}
          </dl>
          <Divider label="Attendance" right={<Label>{attendance?.total ?? 0} marked</Label>} />
          {attendance ? (
            <>
              <AttendanceBar {...attendance} />
              {attendance.kinds.length > 0 && <dl className={s.kv}>{attendance.kinds.map((x) => <Fragment key={x.kind}><dt>{kindName(x.kind)}</dt><dd>{x.text}</dd></Fragment>)}</dl>}
            </>
          ) : <p className={s.empty}>No days marked yet.</p>}
        </>
      )}
      <Divider label="Open tasks" right={<Label>{tasks.length}</Label>} />
      {tasks.map((t) => {
        const own = sessionsFor(snap, t.id);
        return (
          <button key={t.id} type="button" className={`${s.row} ${t.id === selected ? s.sel : ""}`} onClick={() => onOpenTask(t.id)}>
            <span className={s.text}><span className={s.name}><span>{t.title}</span></span><small>{duration(spentMinutes(own))} of {duration(estimateMinutes(own))} · due {shortDate(t.dueDate)}</small></span>
            <DaysLeft due={t.dueDate} today={today} />
          </button>
        );
      })}
      {tasks.length === 0 && <p className={s.empty}>No open tasks for this class.</p>}
      <Divider label="Graded work" right={<Label>{next.length}</Label>} />
      {next.map(({ assignment: a, part }) => (
        <button key={a.id} type="button" className={`${s.row} ${a.id === selected ? s.sel : ""}`} onClick={() => onOpenAssignment(a.id)}>
          <span className={s.text}><span className={s.name}><span>{a.title}</span></span><small>{shortDate(a.dueDate!)} · worth {decimal(worth(book, part, a))}% · {taskNote(snap, a)}</small></span>
          <DaysLeft due={a.dueDate!} today={today} />
        </button>
      ))}
      {next.length === 0 && <p className={s.empty}>Nothing left with a due date.</p>}
    </div>
  );
}
