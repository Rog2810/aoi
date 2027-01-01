"use client";
import { useEffect, useState, type FormEvent } from "react";
import { deleteAssignment, restoreAssignment, setCompleted, setExcused, setGrade } from "@/core/commands/classes";
import { assignmentMinutes, assignmentTasks, assignmentType, usualMinutes } from "@/core/classWork";
import { sessionsFor, spentMinutes } from "@/core/derive";
import { average, droppedIds, gradebooks, isWaitingForGrade, marksText, parseMarks, percentOf, replacedGrades, worth } from "@/core/grades";
import type { DateKey, ID } from "@/core/model";
import { applyToSnapshot, type Snapshot } from "@/core/snapshot";
import NewTaskDialog from "@/features/tasks/NewTaskDialog";
import { useDispatch } from "@/store/react";
import { daysLeft, duration, longDate } from "@/ui/format";
import { Button, Divider, Field, RemainingBadge, SidePanel, type Say } from "@/ui/parts";
import AssignmentDialog from "./AssignmentDialog";
import { ClassMark, Compare } from "./bits";
import { decimal, inSentence, standingNote, taskStart, type Listed } from "./view";
import s from "./classes.module.css";

interface Props {
  listed: Listed;
  snap: Snapshot;
  today: DateKey;
  onClose: () => void;
  onOpenTask: (id: ID) => void;
  say: Say;
}

/** One assignment in the side panel: its grade box first (once it is completed), then the time and tasks behind it. */
export default function AssignmentDetail({ listed: { assignment: a, part, book }, snap, today, onClose, onOpenTask, say }: Props) {
  const dispatch = useDispatch();
  const [dialog, setDialog] = useState<"edit" | "task" | null>(null);
  // Marking it completed brings the grade box, ready to type in.
  const [justDone, setJustDone] = useState(false);
  const percent = percentOf(a);
  const minutes = assignmentMinutes(snap, a.id);
  const typeId = assignmentType(snap, a.id);
  const usual = typeId ? usualMinutes(snap, typeId, a.id) : null;
  const typeName = snap.taskTypes.find((t) => t.id === typeId)?.name;
  const tasks = assignmentTasks(snap, a.id);
  const replaced = replacedGrades(book).get(a.id);
  const left = a.dueDate ? daysLeft(a.dueDate, today) : null;
  const badge = percent !== null
    ? { label: "Graded", value: `${decimal(percent)}%` }
    : isWaitingForGrade(a)
      ? { label: "Waiting", value: "For a grade" }
      : !left
        ? { label: "Due", value: "No date" }
        : left.late
          ? { label: "Overdue", value: String(left.n), late: true }
          : left.n === 0
            ? { label: "Due", value: "Today" }
            : { label: "Remaining", value: String(left.n) };

  const remove = async () => {
    const taskIds = snap.tasks.filter((t) => t.assignmentId === a.id).map((t) => t.id);
    const r = await dispatch(deleteAssignment, { id: a.id });
    if (!r.ok) return say(r.error, "error");
    const undo = async () => {
      const back = await dispatch(restoreAssignment, { assignment: a, taskIds });
      if (!back.ok) say(back.error, "error");
    };
    say(`${a.title} deleted.${tasks.length ? " Its tasks are kept." : ""}`, "info", { label: "Undo", onClick: () => void undo() });
    onClose();
  };
  const excuse = async (excused: boolean) => {
    const r = await dispatch(setExcused, { id: a.id, excused });
    if (!r.ok) return say(r.error, "error");
    const note = standingNote(book, applyToSnapshot(snap, r.changes));
    if (note) say(note);
  };
  const complete = async (completed: boolean) => {
    const r = await dispatch(setCompleted, { id: a.id, completed });
    if (!r.ok) return say(r.error, "error");
    setJustDone(completed);
    const note = standingNote(book, applyToSnapshot(snap, r.changes));
    say(`${a.title} ${completed ? "completed" : "is no longer completed"}.${note ? ` ${note}` : ""}`);
  };

  return (
    <SidePanel title={a.title} onClose={onClose}>
      <div className={s.sub}>
        <RemainingBadge {...badge} />
        <span className={s.metaLine}><ClassMark color={book.color} /> {book.name}, {inSentence(part.name)}</span>
      </div>
      {a.completedDay || a.grade ? (
        <GradeForm listed={{ assignment: a, part, book }} snap={snap} focus={justDone} say={say} />
      ) : !a.excused && (
        <Button variant="primary" icon="check" onClick={() => void complete(true)}>Mark completed</Button>
      )}
      {droppedIds(book).has(a.id) && (
        <p className={s.metaLine}>Not counted right now: this class drops {part.dropLowest === 1 ? "the one" : `the ${part.dropLowest}`} of its {inSentence(part.name)} that {part.dropLowest === 1 ? "lowers" : "lower"} your grade the most.</p>
      )}
      {replaced && <p className={s.metaLine}>Not counted right now: {inSentence(replaced.by.name)} is higher, so its {decimal(replaced.percent)}% counts here instead.</p>}

      <Divider label="Time" />
      {minutes === 0 ? (
        <p className={s.metaLine}>No time tracked for this yet.</p>
      ) : usual && typeName ? (
        <Compare minutes={minutes} usual={usual} typeName={typeName} tasks={tasks.length} />
      ) : (
        <p className={s.metaLine}>{duration(minutes)} worked on this.</p>
      )}

      <Divider label="Tasks" right={<Button size="small" icon="plus" onClick={() => setDialog("task")}>New task</Button>} />
      {tasks.length ? (
        <div className={s.subs}>
          {tasks.map((t) => (
            <button key={t.id} type="button" onClick={() => onOpenTask(t.id)}>
              <span>{t.title}</span>
              <span className={s.metaLine}>{t.closed ? (t.closed.kind === "completed" ? "Done" : "Cancelled") : "Open"} · {duration(spentMinutes(sessionsFor(snap, t.id)))}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className={s.metaLine}>None yet.</p>
      )}

      <Divider label="Details" />
      <dl className={s.kv}>
        <dt>Worth</dt><dd>{a.excused ? "Nothing, it’s excused" : `${decimal(worth(book, part, a))}% of the final grade`}</dd>
        <dt>Due</dt><dd>{a.dueDate ? longDate(a.dueDate) : "No date yet"}</dd>
        {a.completedDay && (
          <>
            <dt>Completed</dt>
            <dd className={s.chips}>{longDate(a.completedDay)}{!a.grade && <Button size="small" onClick={() => void complete(false)}>Undo</Button>}</dd>
          </>
        )}
        {a.grade && <><dt>Graded</dt><dd>{longDate(a.grade.day)}</dd></>}
        <dt>Counts</dt>
        <dd className={s.chips}>
          <button type="button" className={s.chip} aria-pressed={!a.excused} onClick={() => void excuse(false)}>Yes</button>
          <button type="button" className={s.chip} aria-pressed={Boolean(a.excused)} onClick={() => void excuse(true)}>Excused</button>
        </dd>
      </dl>
      {a.excused && <p className={s.metaLine}>Its weight goes to the rest of the class instead.</p>}

      <div className={s.panelActions}>
        <Button onClick={() => setDialog("edit")}>Edit</Button>
        <Button variant="danger" onClick={() => void remove()}>Delete</Button>
      </div>
      <AssignmentDialog open={dialog === "edit"} book={book} snap={snap} editing={a} today={today} onClose={() => setDialog(null)} onSaved={(title) => { setDialog(null); say(`${title} saved.`); }} />
      <NewTaskDialog open={dialog === "task"} start={taskStart(snap, a, today)} snap={snap} today={today} onClose={() => setDialog(null)} onCreated={() => say("Task created.")} />
    </SidePanel>
  );
}

/** The grade box. Saving it empty removes the grade. The notice says what the grade did to the class's average. */
function GradeForm({ listed: { assignment: a, book }, snap, focus, say }: { listed: Listed; snap: Snapshot; /** Starts in the box. */ focus: boolean; say: Say }) {
  const dispatch = useDispatch();
  const saved = a.grade ? marksText(a.grade) : "";
  const [text, setText] = useState(saved);
  const [error, setError] = useState<string>();
  useEffect(() => setText(saved), [saved]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const marks = parseMarks(text);
    const removing = a.grade !== undefined && text.trim() === "";
    if (!marks && !removing) return setError("Type marks like 18/20, or a percentage like 90.");
    const r = await dispatch(setGrade, { id: a.id, marks });
    if (!r.ok) return setError(r.error);
    setText(marks ? marksText(marks) : "");
    const next = applyToSnapshot(snap, r.changes);
    const note = standingNote(book, next);
    if (!marks) return say(`${a.title}: grade removed.${note ? ` ${note}` : ""}`);
    const after = gradebooks(next).find((b) => b.id === book.id);
    say(`${a.title}: ${decimal((marks.score / marks.outOf) * 100)}%. ${note ?? averageChange(book.name, average(book), after ? average(after) : null)}`);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Field label={a.grade ? "Your grade" : "Add your grade"} id={`grade-${a.id}`} error={error}>
        {(p) => (
          <div className={s.gradeForm}>
            <input {...p} autoFocus={focus} placeholder="18/20 or 90" autoComplete="off" value={text} onChange={(e) => { setText(e.target.value); setError(undefined); }} />
            <Button type="submit" variant="primary" icon="check">Save</Button>
          </div>
        )}
      </Field>
    </form>
  );
}

function averageChange(name: string, before: number | null, after: number | null): string {
  if (after === null) return "";
  if (before === null) return `${name} is at ${decimal(after)}%.`;
  return decimal(before) === decimal(after) ? `${name} stays at ${decimal(after)}%.` : `${name} goes from ${decimal(before)}% to ${decimal(after)}%.`;
}
