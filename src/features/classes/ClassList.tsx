"use client";
import { average, standing, weightTotal, worth, type Gradebook } from "@/core/grades";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { plural, shortDate } from "@/ui/format";
import { Icon } from "@/ui/icons";
import { Button, Divider, Panel, Tabs, Tag } from "@/ui/parts";
import { ClassMark, DaysLeft, GradeBar, Percent } from "./bits";
import { activeGroups, classGroups, comingUp, decimal, goalNote, semesterName, TITLE_ID, waitingForGrades, type Listed, type ListView } from "./view";
import s from "./classes.module.css";

/** How many assignments "Coming up" lists besides the overdue ones. */
const NEXT_MAX = 12;

interface Props {
  books: Gradebook[];
  snap: Snapshot;
  today: DateKey;
  view: ListView;
  onView: (view: ListView) => void;
  selected: ID | null;
  onOpenClass: (id: ID) => void;
  onOpenAssignment: (id: ID) => void;
  onNew: () => void;
}

/** The classes at a glance (the active ones, or all of them by semester or year), with the grades to fill in and what is due next beside them. */
export default function ClassList({ books, snap, today, view, onView, selected, onOpenClass, onOpenAssignment, onNew }: Props) {
  const waiting = waitingForGrades(books);
  const next = comingUp(books);
  const listed = next.filter((x) => x.assignment.dueDate! < today).length + NEXT_MAX;
  const groups = view === "active" ? activeGroups(books) : classGroups(books, view);
  const count = { active: 0, pending: 0, archived: 0 };
  for (const b of books) count[standing(b)]++;
  const card = (b: Gradebook) => <ClassCard key={b.id} book={b} tagged={view !== "active"} today={today} waiting={waiting.filter((x) => x.book.id === b.id).length} onOpen={() => onOpenClass(b.id)} />;
  return (
    <div className={s.page}>
      <div className={s.toolbar} data-surface="page">
        <h1 id={TITLE_ID} tabIndex={-1} className={s.pageTitle}>Classes</h1>
        <span className={s.hint}>{count.active} active{count.pending > 0 && ` · ${count.pending} pending`}{count.archived > 0 && ` · ${count.archived} archived`}</span>
        <span className={s.grow} />
        <div className={s.views} data-guide="classes-views">
          <Tabs<ListView> idBase="classes" label="Which classes to show" value={view} onChange={onView}
            tabs={[{ id: "active", label: "Active" }, { id: "semester", label: "Semester" }, { id: "year", label: "Year" }]} />
        </div>
        <span data-guide="classes-new"><Button variant="primary" icon="plus" onClick={onNew}>New class</Button></span>
      </div>
      <div className={s.cols}>
        <div className={s.shown} id="classes-panel" role="tabpanel" aria-labelledby={`classes-tab-${view}`} data-guide="classes-cards">
          {groups.length === 0 ? (
            <p className={s.empty}>Every class is archived. Find them under Semester or Year.</p>
          ) : view === "active" && !count.pending ? (
            <div className={s.cards} data-scroll="">{groups[0].books.map(card)}</div>
          ) : (
            <div className={s.groups} data-scroll="">
              {groups.map((g) => (
                <section key={g.label} className={s.group} aria-label={g.label}>
                  <Divider label={g.label} right={<span className={s.code}>{g.books.length}</span>} />
                  <div className={s.groupCards}>{g.books.map(card)}</div>
                </section>
              ))}
            </div>
          )}
        </div>
        <div className={s.aside} data-guide="classes-aside">
          {waiting.length > 0 && (
            <Panel title="Got these back?" id="classes-waiting" count={waiting.length}>
              <div className={s.short} data-scroll="">
                {waiting.map((x) => (
                  <Row key={x.assignment.id} x={x} selected={selected} onOpen={onOpenAssignment} note={`${x.book.name} · completed ${shortDate(x.assignment.completedDay!)}`}>
                    <AddGrade />
                  </Row>
                ))}
              </div>
            </Panel>
          )}
          <Panel title="Coming up" id="classes-next" delay={60}>
            <div className={s.list} data-scroll="">
              {next.slice(0, listed).map((x) => (
                <Row key={x.assignment.id} x={x} selected={selected} onOpen={onOpenAssignment} note={`${shortDate(x.assignment.dueDate!)} · worth ${decimal(worth(x.book, x.part, x.assignment))}%`}>
                  <DaysLeft due={x.assignment.dueDate!} today={today} />
                </Row>
              ))}
              {next.length === 0 && <p className={s.empty}>Nothing left with a due date. Open a class to add dates.</p>}
              {next.length > listed && <p className={s.empty}>And {next.length - listed} later.</p>}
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

/** `tagged` says on the card where the class is, for when no heading above it does. */
function ClassCard({ book, tagged, today, waiting, onOpen }: { book: Gradebook; tagged: boolean; today: DateKey; waiting: number; onOpen: () => void }) {
  const now = average(book);
  const next = comingUp([book])[0];
  const total = weightTotal(book.parts);
  const where = standing(book);
  const archived = where === "archived";
  return (
    <button type="button" className={s.card} onClick={onOpen}>
      <span className={s.cardHead}>
        <ClassMark color={book.color} />
        <span className={s.cardTitle}>{book.name}</span>
        {tagged && where !== "active" && <Tag soft>{archived ? "Archived" : "Grades pending"}</Tag>}
        <span className={s.rule} aria-hidden="true" />
        {book.code && <span className={s.code}>{book.code}</span>}
      </span>
      <span className={s.cardMain}>
        <span className={s.big}>
          <Percent value={now} />
          <span className={s.label}><i className={s.keyAverage} aria-hidden="true" />{archived ? "Final grade" : "Average so far"}</span>
        </span>
        <span className={s.goalNote}><GoalText book={book} now={now} /></span>
      </span>
      <GradeBar book={book} />
      <span className={s.cardFoot}>
        <span>{book.semester && `${semesterName(book.semester)} · `}{archived ? "Everything graded" : where === "pending" ? "Everything completed" : next ? `${next.assignment.dueDate! < today ? "Overdue" : "Next"}: ${next.assignment.title}, ${shortDate(next.assignment.dueDate!)}` : "Nothing coming up"}</span>
        {waiting > 0 ? (
          <span className={s.needsYou}><Icon name="edit" size={14} />{plural(waiting, "grade")} to add</span>
        ) : total !== 100 ? (
          <span className={s.needsYou}><Icon name="alert" size={14} />{book.parts.length ? `Weights: ${decimal(total)}%` : "No grading yet"}</span>
        ) : null}
      </span>
    </button>
  );
}

/** What the class's goal asks of the biggest thing left. */
export function GoalText({ book, now }: { book: Gradebook; now: number | null }) {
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
