"use client";
import { useEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent } from "react";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { EventMark } from "@/features/events/bits";
import { monthTitle, weekdayNames } from "@/features/home/view";
import { hm, longDate, plural } from "@/ui/format";
import { Button, Panel } from "@/ui/parts";
import { calendarPage, moveDay, type CalendarDay } from "./view";
import s from "./calendar.module.css";

const MAX_LINES = 4;
const MAX_EVENTS = 2;
const MAX_DUES = 4;

interface Props {
  snap: Snapshot;
  today: DateKey;
  /** The month in the title, and the one the grid draws (it can lag a moment behind while you click quickly). */
  month: string;
  gridMonth: string;
  selected: DateKey;
  /** The task to light up: its days are marked and other tasks fade. */
  active: ID | null;
  onMonth: (month: string) => void;
  /** Move this many months from the one shown. */
  onStep: (by: number) => void;
  onPick: (date: DateKey) => void;
  onToday: () => void;
}

/** The large month. Each day is a button; only one is in the Tab order, and the arrow keys move between them. */
export default function BigMonth({ snap, today, month, gridMonth, selected, active, onMonth, onStep, onPick, onToday }: Props) {
  const days = useMemo(() => calendarPage(snap, gridMonth, today).flat(), [snap, gridMonth, today]);
  const grid = useRef<HTMLDivElement>(null);
  const followFocus = useRef(false);
  const title = monthTitle(month);
  const tabStop = days.some((d) => d.date === selected) ? selected : `${gridMonth}-01`;

  // After a key press, focus follows the chosen day, once the grid has caught up with its month.
  useEffect(() => {
    if (!followFocus.current || gridMonth !== month) return;
    followFocus.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-date="${selected}"]`)?.focus();
  }, [selected, month, gridMonth]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Start from the focused day: after changing month with the buttons, the chosen day may be out of sight.
    const from = (e.target as HTMLElement).dataset.date ?? selected;
    const to = moveDay(from, e.key);
    if (!to) return;
    e.preventDefault();
    followFocus.current = true;
    onPick(to);
    onMonth(to.slice(0, 7));
  };

  return (
    <Panel
      title={title}
      id="calendar-month"
      guide="calendar-month"
      decor
      actions={
        <>
          {/* Today sits left of the arrows, so the arrows never move when it appears. */}
          {(month !== today.slice(0, 7) || selected !== today) && <Button size="small" onClick={onToday}>Today</Button>}
          <Button size="small" className={s.navBtn} icon="left" aria-label="Previous month" onClick={() => onStep(-1)} />
          <Button size="small" className={s.navBtn} icon="right" aria-label="Next month" onClick={() => onStep(1)} />
        </>
      }
    >
      <div className={s.weekdays} aria-hidden="true">
        {weekdayNames(snap.settings.weekStart).map((d) => <span key={d}>{d}</span>)}
      </div>
      <div ref={grid} className={s.grid} role="group" aria-label={`${title}. Choose a day to see it.`} onKeyDown={onKeyDown}>
        {days.map((d) => (
          <DayCell key={d.date} snap={snap} day={d} selected={d.date === selected} tabStop={d.date === tabStop} active={active} onPick={onPick} />
        ))}
      </div>
    </Panel>
  );
}

function DayCell({ snap, day: d, selected, tabStop, active, onPick }: { snap: Snapshot; day: CalendarDay; selected: boolean; tabStop: boolean; active: ID | null; onPick: (date: DateKey) => void }) {
  const lit = active ? d.spans.find((x) => x.taskId === active) : undefined;
  const dim = (id: ID) => (active && id !== active ? s.dim : "");
  const label = [
    longDate(d.date),
    d.events.length && plural(d.events.length, "event"),
    d.dues.length && `${d.dues.length} due`,
    d.spans.length && plural(d.spans.length, "open task"),
  ].filter(Boolean).join(", ");
  return (
    <button
      type="button"
      data-date={d.date}
      data-level={d.level}
      className={[s.cell, !d.inMonth && s.out, d.isToday && s.today, selected && s.sel, lit && s.lit].filter(Boolean).join(" ")}
      style={lit ? ({ "--litc": lit.color } as CSSProperties) : undefined}
      tabIndex={tabStop ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      aria-current={d.isToday ? "date" : undefined}
      onClick={() => onPick(d.date)}
    >
      <span className={s.cellTop}>
        <span className={s.dn}>{d.day}</span>
        <span className={s.lines}>
          {d.spans.length > MAX_LINES && <span className={s.more}>+{d.spans.length - MAX_LINES}</span>}
          <span className={s.stack}>
            {d.spans.slice(0, MAX_LINES).map((x) => <span key={x.taskId} className={`${s.ln} ${dim(x.taskId)}`} style={{ background: x.color }} />)}
          </span>
        </span>
      </span>
      {d.events.slice(0, MAX_EVENTS).map((event) => (
        <span key={event.id} className={s.ev}><EventMark event={event} snap={snap} /><b>{hm(event.startMinute)}</b><span>{event.title}</span></span>
      ))}
      <span className={s.cellEnd}>
        {d.dues.slice(0, MAX_DUES).map((x) => <span key={x.taskId} className={`${s.due} ${dim(x.taskId)}`} style={{ background: x.color }} />)}
        {d.dues.length > MAX_DUES && <span className={s.more}>+{d.dues.length - MAX_DUES}</span>}
        {d.events.length > MAX_EVENTS && <span className={`${s.more} ${s.moreEvents}`}>+{d.events.length - MAX_EVENTS} more</span>}
      </span>
    </button>
  );
}
