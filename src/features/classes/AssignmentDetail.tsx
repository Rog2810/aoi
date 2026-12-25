"use client";
import { useEffect, useState, type FormEvent } from "react";
import { deleteAssignment, restoreAssignment, setExcused, setGrade } from "@/core/commands/classes";
import { assignmentMinutes, assignmentTasks, assignmentType, isWaitingForGrade, usualMinutes } from "@/core/classWork";
import { sessionsFor, spentMinutes } from "@/core/derive";
import { average, droppedIds, gradebooks, marksText, parseMarks, percentOf, worthEach } from "@/core/grades";
import type { DateKey, ID } from "@/core/model";
import { applyToSnapshot, type Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { daysLeft, duration, longDate } from "@/ui/format";
import { Button, Divider, Field, RemainingBadge, SidePanel, type Say } from "@/ui/parts";
import AssignmentDialog from "./AssignmentDialog";
import { ClassMark } from "./bits";
import { decimal, inSentence, type Listed } from "./view";
import s from "./classes.module.css";

interface Props {
  listed: Listed;
  snap: Snapshot;
  today: DateKey;
  onClose: () => void;
  onOpenTask: (id: ID) => void;
  say: Say;
}

/** One assignment in the side panel: its grade box first, then the time and tasks behind it. */
export default function AssignmentDetail({ listed: { assignment: a, part, book }, snap, today, onClose, onOpenTask, say }: Props) {
  const dispatch = useDispatch();
  const [editing, setEditing] = useState(false);
  const percent = percentOf(a);
  const minutes = assignmentMinutes(snap, a.id);
  const typeId = assignmentType(snap, a.id);
  const usual = typeId ? usualMinutes(snap, typeId, a.id) : null;
  const typeName = snap.taskTypes.find((t) => t.id === typeId)?.name;
  const tasks = assignmentTasks(snap, a.id);
  const left = a.dueDate ? daysLeft(a.dueDate, today) : null;
  const badge = percent !== null
    ? { label: "Graded", value: `${decimal(percent)}%` }
    : isWaitingForGrade(snap, a, today)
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
    if (!r.ok) say(r.error, "error");
  };

  return (
    <SidePanel title={a.title} onClose={onClose}>
      <div className={s.sub}>
        <RemainingBadge {...badge} />
        <span className={s.metaLine}><ClassMark color={book.color} /> {book.name}, {inSentence(part.name)}</span>
      </div>
      <GradeForm listed={{ assignment: a, part, book }} snap={snap} say={say} />
      {droppedIds(book).has(a.id) && (
        <p className={s.metaLine}>Not counted right now: this class drops the lowest {part.dropLowest === 1 ? "one" : part.dropLowest} of its {inSentence(part.name)}.</p>
      )}

      <Divider label="Time" />
      {minutes === 0 ? (
        <p className={s.metaLine}>No time tracked for this yet.</p>
      ) : usual && typeName ? (
        <Compare minutes={minutes} usual={usual} typeName={typeName} />
      ) : (
        <p className={s.metaLine}>{duration(minutes)} worked on this.</p>
      )}

      <Divider label="Tasks" />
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
        <dt>Worth</dt><dd>{a.excused ? "Nothing, it’s excused" : `${decimal(worthEach(book, part))}% of the final grade`}</dd>
        <dt>Due</dt><dd>{a.dueDate ? longDate(a.dueDate) : "No date yet"}</dd>
        {a.grade && <><dt>Graded</dt><dd>{longDate(a.grade.day)}</dd></>}
        <dt>Counts</dt>
        <dd className={s.chips}>
          <button type="button" className={s.chip} aria-pressed={!a.excused} onClick={() => void excuse(false)}>Yes</button>
          <button type="button" className={s.chip} aria-pressed={Boolean(a.excused)} onClick={() => void excuse(true)}>Excused</button>
        </dd>
      </dl>
      {a.excused && <p className={s.metaLine}>Its weight goes to the rest of the class instead.</p>}

      <div className={s.panelActions}>
        <Button onClick={() => setEditing(true)}>Edit</Button>
        <Button variant="danger" onClick={() => void remove()}>Delete</Button>
      </div>
      <AssignmentDialog open={editing} book={book} snap={snap} editing={a} today={today} onClose={() => setEditing(false)} onSaved={(title) => { setEditing(false); say(`${title} saved.`); }} />
    </SidePanel>
  );
}

/** The grade box. Saving it empty removes the grade. The notice says what the grade did to the class's average. */
function GradeForm({ listed: { assignment: a, book }, snap, say }: { listed: Listed; snap: Snapshot; say: Say }) {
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
    if (!marks) return say(`${a.title}: grade removed.`);
    const after = gradebooks(applyToSnapshot(snap, r.changes)).find((b) => b.id === book.id);
    say(`${a.title}: ${decimal((marks.score / marks.outOf) * 100)}%. ${averageChange(book.name, average(book), after ? average(after) : null)}`);
  };
  return (
    <form onSubmit={submit} noValidate>
      <Field label={a.grade ? "Your grade" : "Add your grade"} id={`grade-${a.id}`} error={error}>
        {(p) => (
          <div className={s.gradeForm}>
            <input {...p} placeholder="18/20 or 90" autoComplete="off" value={text} onChange={(e) => { setText(e.target.value); setError(undefined); }} />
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

/** This assignment's time beside the usual time for graded work of its type. */
function Compare({ minutes, usual, typeName }: { minutes: number; usual: { minutes: number; count: number }; typeName: string }) {
  const most = Math.max(minutes, usual.minutes);
  const off = minutes - usual.minutes;
  return (
    <>
      <div className={s.compare}>
        <span>This one</span><i className={s.mine} style={{ width: `${(minutes / most) * 100}%` }} aria-hidden="true" /><strong>{duration(minutes)}</strong>
        <span>Usual</span><i style={{ width: `${(usual.minutes / most) * 100}%` }} aria-hidden="true" /><span>{duration(usual.minutes)}</span>
      </div>
      <p className={s.metaLine}>{off === 0 ? "The same as" : `${duration(Math.abs(off))} ${off > 0 ? "longer" : "shorter"} than`} your usual {inSentence(typeName)} ({usual.count} graded).</p>
    </>
  );
}
