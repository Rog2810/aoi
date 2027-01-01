"use client";
import Link from "next/link";
import { memo } from "react";
import { average, gradebooks, isArchived, worth } from "@/core/grades";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { ClassMark, DaysLeft, Percent } from "@/features/classes/bits";
import { AddGrade, GoalText } from "@/features/classes/ClassList";
import { classUrl, comingUp, decimal, waitingForGrades, type Listed } from "@/features/classes/view";
import { shortDate } from "@/ui/format";
import { Panel } from "@/ui/parts";
import s from "./widgets.module.css";

const HIDDEN = "Classes is hidden. You can show it again in Settings.";
const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** Each class still going: the average so far against its goal, and what the goal still asks. Opens the class. */
export const GradesWidget = memo(function GradesWidget({ snap }: { snap: Snapshot }) {
  const shown = snap.settings.showClasses;
  const books = shown ? gradebooks(snap).filter((b) => !isArchived(b)) : [];
  return (
    <Panel title="Grades" id="grades-widget" count={books.length || undefined}>
      {books.length === 0 ? (
        <p className={s.empty}>{!shown ? HIDDEN : snap.classes.length ? "Every class is archived." : <>No classes yet. Add one on the <Link href="/classes">Classes page</Link>.</>}</p>
      ) : (
        <ul className={s.lines} data-scroll="">
          {books.map((b) => {
            const now = average(b);
            return (
              <li key={b.id}>
                <Link href={classUrl(b.id)} className={s.line}>
                  <span className={s.lineHead}>
                    <span className={s.name}><ClassMark color={b.color} /><span>{b.name}</span></span>
                    <span className={s.big}><Percent value={now} /></span>
                  </span>
                  <span className={s.meter} aria-hidden="true">
                    <i style={{ width: `${clamp(now ?? 0)}%` }} />
                    {b.goal !== undefined && <u style={{ left: `${clamp(b.goal)}%` }} />}
                  </span>
                  <span className={s.note}><GoalText book={b} now={now} /></span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
});

/** Completed work still waiting for its grade, then what is overdue or due next in every class. Opens the assignment. */
export const GradedWorkWidget = memo(function GradedWorkWidget({ snap, today, selected, onOpen }: { snap: Snapshot; today: DateKey; selected: ID | null; onOpen: (id: ID) => void }) {
  const shown = snap.settings.showClasses;
  const books = shown ? gradebooks(snap) : [];
  const waiting = waitingForGrades(books);
  const next = comingUp(books);
  const row = (x: Listed, right: React.ReactNode) => {
    const a = x.assignment;
    return (
      <li key={a.id}>
        <button type="button" className={`${s.row} ${a.id === selected ? s.sel : ""}`} onClick={() => onOpen(a.id)}>
          <span className={s.text}>
            <span className={s.name}><ClassMark color={x.book.color} /><span>{a.title}</span></span>
            <small>{x.book.name} · {a.completedDay ? `completed ${shortDate(a.completedDay)}` : shortDate(a.dueDate!)} · {decimal(worth(x.book, x.part, a))}%</small>
          </span>
          {right}
        </button>
      </li>
    );
  };
  return (
    <Panel title="Graded work" id="graded-work-widget" count={waiting.length + next.length || undefined}>
      {waiting.length + next.length === 0 ? (
        <p className={s.empty}>{shown ? "Nothing with a due date coming up." : HIDDEN}</p>
      ) : (
        <ul className={s.list} data-scroll="">
          {waiting.map((x) => row(x, <AddGrade />))}
          {next.map((x) => row(x, <DaysLeft due={x.assignment.dueDate!} today={today} />))}
        </ul>
      )}
    </Panel>
  );
});
