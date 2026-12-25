"use client";
import { average, weightTotal, worth, type Gradebook } from "@/core/grades";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { plural, shortDate } from "@/ui/format";
import { Icon } from "@/ui/icons";
import { Button, Panel } from "@/ui/parts";
import { ClassMark, DaysLeft, GradeBar, Percent } from "./bits";
import { comingUp, decimal, goalNote, TITLE_ID, waitingForGrades, type Listed } from "./view";
import s from "./classes.module.css";

/** How many assignments "Coming up" lists. */
const NEXT_MAX = 12;

interface Props {
  books: Gradebook[];
  snap: Snapshot;
  today: DateKey;
  selected: ID | null;
  onOpenClass: (id: ID) => void;
  onOpenAssignment: (id: ID) => void;
  onNew: () => void;
}

/** Every class at a glance, with the grades to fill in and what is due next beside them. */
export default function ClassList({ books, snap, today, selected, onOpenClass, onOpenAssignment, onNew }: Props) {
  const waiting = waitingForGrades(snap, books, today);
  const next = comingUp(books, today);
  return (
    <div className={s.page}>
      <div className={s.toolbar} data-surface="page">
        <h1 id={TITLE_ID} tabIndex={-1} className={s.pageTitle}>Classes</h1>
        <span className={s.hint}>{books.length} {books.length === 1 ? "class" : "classes"} · average so far in each</span>
        <span className={s.grow} />
        <span data-guide="classes-new"><Button variant="primary" icon="plus" onClick={onNew}>New class</Button></span>
      </div>
      <div className={s.cols}>
        <div className={s.cards} data-scroll="" data-guide="classes-cards">
          {books.map((b) => <ClassCard key={b.id} book={b} today={today} waiting={waiting.filter((x) => x.book.id === b.id).length} onOpen={() => onOpenClass(b.id)} />)}
        </div>
        <div className={s.aside} data-guide="classes-aside">
          {waiting.length > 0 && (
            <Panel title="Got these back?" id="classes-waiting" count={waiting.length}>
              <div className={s.short} data-scroll="">
                {waiting.map((x) => (
                  <Row key={x.assignment.id} x={x} selected={selected} onOpen={onOpenAssignment} note={`${x.book.name} · due ${shortDate(x.assignment.dueDate!)}`}>
                    <AddGrade />
                  </Row>
                ))}
              </div>
            </Panel>
          )}
          <Panel title="Coming up" id="classes-next" delay={60}>
            <div className={s.list} data-scroll="">
              {next.slice(0, NEXT_MAX).map((x) => (
                <Row key={x.assignment.id} x={x} selected={selected} onOpen={onOpenAssignment} note={`${shortDate(x.assignment.dueDate!)} · worth ${decimal(worth(x.book, x.part, x.assignment))}%`}>
                  <DaysLeft due={x.assignment.dueDate!} today={today} />
                </Row>
              ))}
              {next.length === 0 && <p className={s.empty}>Nothing with a due date. Open a class to add dates.</p>}
              {next.length > NEXT_MAX && <p className={s.empty}>And {next.length - NEXT_MAX} later.</p>}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export const AddGrade = () => <span className={s.addGrade}><Icon name="edit" size={14} />Add grade</span>;

function Row({ x, note, selected, onOpen, children }: { x: Listed; note: string; selected: ID | null; onOpen: (id: ID) => void; children: React.ReactNode }) {
  const a = x.assignment;
  return (
    <button type="button" className={`${s.row} ${a.id === selected ? s.sel : ""}`} onClick={() => onOpen(a.id)}>
      <span className={s.text}>
        <span className={s.name}><ClassMark color={x.book.color} /><span>{a.title}</span><span className="sr-only">, {x.book.name}</span></span>
        <small>{note}</small>
      </span>
      {children}
    </button>
  );
}

function ClassCard({ book, today, waiting, onOpen }: { book: Gradebook; today: DateKey; waiting: number; onOpen: () => void }) {
  const now = average(book);
  const next = comingUp([book], today)[0];
  const total = weightTotal(book.parts);
  return (
    <button type="button" className={s.card} onClick={onOpen}>
      <span className={s.cardHead}>
        <ClassMark color={book.color} />
        <span className={s.cardTitle}>{book.name}</span>
        <span className={s.rule} aria-hidden="true" />
        {book.code && <span className={s.code}>{book.code}</span>}
      </span>
      <span className={s.cardMain}>
        <span className={s.big}>
          <Percent value={now} />
          <span className={s.label}><i className={s.keyAverage} aria-hidden="true" />Average so far</span>
        </span>
        <span className={s.goalNote}><GoalText book={book} now={now} /></span>
      </span>
      <GradeBar book={book} />
      <span className={s.cardFoot}>
        <span>{next ? `Next: ${next.assignment.title}, ${shortDate(next.assignment.dueDate!)}` : "Nothing coming up"}</span>
        {waiting > 0 ? (
          <span className={s.needsYou}><Icon name="edit" size={14} />{plural(waiting, "grade")} to add</span>
        ) : total !== 100 ? (
          <span className={s.needsYou}><Icon name="alert" size={14} />Weights: {decimal(total)}%</span>
        ) : null}
      </span>
    </button>
  );
}

function GoalText({ book, now }: { book: Gradebook; now: number | null }) {
  const note = goalNote(book, now);
  const goal = <strong>{decimal(book.goal ?? 0)}%</strong>;
  switch (note.kind) {
    case "no-grades": return "No grades yet";
    case "no-goal": return "No goal set";
    case "all-graded": return <>Goal {goal}</>;
    case "safe": return <>{goal} is safe, whatever you get on the {note.on}</>;
    case "out": return <>{goal} needs more than the {note.on} can give</>;
    case "need": return <><strong>{note.percent}%</strong> on the {note.on} gets you to {goal}</>;
  }
}
