"use client";
import { useState } from "react";
import { average, range, type Gradebook } from "@/core/grades";
import type { CategoryColor, DateKey } from "@/core/model";
import { colorVar } from "@/ui/categories";
import { daysLeft, duration } from "@/ui/format";
import { decimal, inSentence, numberOf } from "./view";
import s from "./classes.module.css";

/** Small pieces shared by the Classes page's parts. */

/** A class's mark: a cut square, so it never looks like a category's mark. */
export const ClassMark = ({ color }: { color: CategoryColor }) => <span className={s.mark} style={{ background: colorVar(color) }} aria-hidden="true" />;

export const Percent = ({ value }: { value: number | null | undefined }) =>
  value === null || value === undefined ? <b>–</b> : <b>{decimal(value)}<small>%</small></b>;

/** Days to a due date, big, with DAYS, TODAY or LATE under it. */
export function DaysLeft({ due, today, quiet }: { due: DateKey; today: DateKey; quiet?: boolean }) {
  const left = daysLeft(due, today);
  return (
    <span className={`${s.days} ${left.late ? s.late : quiet ? s.quiet : ""}`}>
      <b>{left.n}</b>
      <small>{left.label}</small>
    </span>
  );
}

const within = (n: number) => Math.min(100, Math.max(0, n));

/** The class's 100 points: earned, still open and lost. The goal is a line and the average so far a diamond. */
export function GradeBar({ book }: { book: Gradebook }) {
  const now = average(book);
  if (now === null) {
    return (
      <span className={s.bar}>
        <span className={s.track}><i className={s.openPoints} /></span>
        <span className={s.barKey}><span>All 100 points are still open</span></span>
      </span>
    );
  }
  const { min, max } = range(book);
  const earned = within(min);
  const lost = 100 - within(max);
  const open = 100 - earned - lost;
  return (
    <span className={s.bar}>
      <span className={s.track} role="img" aria-label={`Average ${decimal(now)}%${book.goal === undefined ? "" : `, goal ${decimal(book.goal)}%`}`}>
        <i className={s.earned} style={{ width: `${earned}%` }} />
        <i className={s.openPoints} />
        <i className={s.lost} style={{ width: `${lost}%` }} />
        {book.goal !== undefined && <span className={s.goalLine} style={{ left: `${book.goal}%` }} title={`Goal ${decimal(book.goal)}%`} />}
        <span className={s.averageMark} style={{ left: `${within(now)}%` }} title={`Average so far ${decimal(now)}%`} />
      </span>
      <span className={s.barKey}>
        <span><b>{decimal(earned)}</b> earned</span>
        <span><b>{decimal(open)}</b> still open</span>
        <span><b>{decimal(lost)}</b> lost</span>
      </span>
    </span>
  );
}

/** A box for typing a percentage. While it has focus it shows what was typed, even when that isn't a number yet. */
export function PercentBox({ label, value, max, onValue }: { label: string; value: number; max: number; onValue: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <span className={s.percentBox}>
      <input
        className={s.input}
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        value={typed ?? decimal(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setTyped(e.target.value);
          const n = numberOf(e.target.value);
          if (n >= 0 && n <= max) onValue(n);
        }}
        onBlur={() => setTyped(null)}
      />
      <span aria-hidden="true">%</span>
    </span>
  );
}

/** An assignment's time beside the usual time for graded work of its type. `tasks` is how many tasks the time comes from. */
export function Compare({ minutes, usual, typeName, tasks }: { minutes: number; usual: { minutes: number; count: number }; typeName: string; tasks: number }) {
  const most = Math.max(minutes, usual.minutes);
  const off = minutes - usual.minutes;
  return (
    <>
      <div className={s.compare}>
        <span>{tasks > 1 ? `Its ${tasks} tasks` : "This one"}</span><i className={s.mine} style={{ width: `${(minutes / most) * 100}%` }} aria-hidden="true" /><strong>{duration(minutes)}</strong>
        <span>Usual</span><i style={{ width: `${(usual.minutes / most) * 100}%` }} aria-hidden="true" /><span>{duration(usual.minutes)}</span>
      </div>
      <p className={s.metaLine}>{off === 0 ? "The same as" : `${duration(Math.abs(off))} ${off > 0 ? "longer" : "shorter"} than`} your usual {inSentence(typeName)} ({usual.count} graded).</p>
    </>
  );
}
