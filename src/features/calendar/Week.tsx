"use client";
import { Fragment, useMemo, useRef, type CSSProperties } from "react";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { withPlace } from "@/features/events/view";
import { weekdayNames } from "@/features/home/view";
import { nowMinute, range } from "@/features/timebox/view";
import { categoryColor, colorVar } from "@/ui/categories";
import { hm, longDate, plural } from "@/ui/format";
import { Button, Panel } from "@/ui/parts";
import { useDayKeys } from "./useDayKeys";
import { calendarWeek, weekTitle, type Lane, type WeekDay } from "./view";
import s from "./calendar.module.css";

/** Due tasks named under a date. With more, the last line says how many are left out. */
const MAX_DUES = 3;
/** Blocks this long or shorter show only their title, on one line; ones this long or longer have room for a long title. */
const SHORT_UP_TO = 40;
const TALL_FROM = 75;
const STATE_WORDS = { done: ", finished", started: ", started", scheduled: "", missed: ", missed", waiting: "", dropped: "" } as const;

interface Props {
  snap: Snapshot;
  today: DateKey;
  now: Date;
  /** The chosen day. The week shown is the one it is in. */
  selected: DateKey;
  /** The task to light up: its due date and sessions stay, and other tasks fade. */
  active: ID | null;
  /** Move this many weeks from the one shown. */
  onStep: (by: number) => void;
  onPick: (date: DateKey) => void;
  onToday: () => void;
  onOpenTask: (id: ID) => void;
  onOpenEvent: (id: ID, date: DateKey) => void;
}

/** Seven days hour by hour: tasks due under each date, then events and Timebox sessions at their times. To look at; planning happens in the Timebox. */
export default function Week({ snap, today, now, selected, active, onStep, onPick, onToday, onOpenTask, onOpenEvent }: Props) {
  const { days, from, to } = useMemo(() => calendarWeek(snap, selected, today), [snap, selected, today]);
  const head = useRef<HTMLDivElement>(null);
  const onKeyDown = useDayKeys(head, selected, true, onPick);
  const names = weekdayNames(snap.settings.weekStart);
  const title = weekTitle(days[0].date);
  const nowM = nowMinute(today, today, now) ?? from;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);

  const top = (m: number) => `${((m - from) / (to - from)) * 100}%`;
  const place = (b: { start: number; end: number } & Lane, color: string) => ({
    top: top(b.start), height: `${((b.end - b.start) / (to - from)) * 100}%`,
    left: `${(b.lane / b.lanes) * 100}%`, width: `calc(${100 / b.lanes}% - 1px)`, "--mark": color,
  }) as CSSProperties;
  const dim = (id: ID) => active !== null && id !== active && s.dim;
  const cls = (...names: (string | false)[]) => names.filter(Boolean).join(" ");
  const size = (b: { start: number; end: number }) => (b.end - b.start <= SHORT_UP_TO ? s.short : b.end - b.start >= TALL_FROM && s.tall);

  return (
    <Panel
      title={title}
      id="calendar-week"
      guide="calendar-week"
      actions={
        <>
          {selected !== today && <Button size="small" onClick={onToday}>Today</Button>}
          <Button size="small" className={s.navBtn} icon="left" aria-label="Previous week" onClick={() => onStep(-1)} />
          <Button size="small" className={s.navBtn} icon="right" aria-label="Next week" onClick={() => onStep(1)} />
        </>
      }
    >
      <div ref={head} className={s.weekHead} role="group" aria-label={`${title}. Choose a day to see it.`}>
        {days.map((d, i) => (
          <Fragment key={d.date}>
            <button
              type="button"
              data-date={d.date}
              className={cls(s.dayHead, d.isToday && s.today, d.date === selected && s.sel)}
              style={{ gridColumn: i + 2 }}
              tabIndex={d.date === selected ? 0 : -1}
              aria-label={dayLabel(d)}
              aria-pressed={d.date === selected}
              aria-current={d.isToday ? "date" : undefined}
              onKeyDown={onKeyDown}
              onClick={() => onPick(d.date)}
            >
              <span className={s.dn}>{Number(d.date.slice(8))}</span>
              <span className={s.wd}>{names[i]}</span>
            </button>
            <div className={s.dues} style={{ gridColumn: i + 2 }}>
              {d.dues.slice(0, d.dues.length > MAX_DUES ? MAX_DUES - 1 : MAX_DUES).map(({ task, color }) => (
                <button key={task.id} type="button" className={cls(s.dueTask, dim(task.id))} title={task.title} aria-label={`${task.title}, due. Open details.`} onClick={() => onOpenTask(task.id)}>
                  <span className={s.due} style={{ background: color }} />
                  <span>{task.title}</span>
                </button>
              ))}
              {d.dues.length > MAX_DUES && (
                <button type="button" className={`${s.moreDue} ${s.more}`} aria-label={`${d.dues.length - MAX_DUES + 1} more due. Show the day.`} onClick={() => onPick(d.date)}>+{d.dues.length - MAX_DUES + 1}</button>
              )}
            </div>
          </Fragment>
        ))}
      </div>
      <div className={s.scroller} data-scroll="drag">
        <div className={s.hours} style={{ "--hours": (to - from) / 60 } as CSSProperties}>
          {hours.map((h) => <div key={h} className={s.hour} style={{ top: top(h) }} aria-hidden="true"><span>{hm(h)}</span></div>)}
          {days.map((d, i) => (
            <div key={d.date} className={cls(s.dayCol, d.date === selected && s.colSel)} style={{ gridColumn: i + 2 }} role="group" aria-label={longDate(d.date)}>
              {d.events.map((b) => (
                <button key={b.id} type="button" className={cls(s.blk, s.event, b.parallel && s.parallel, size(b))} title={withPlace(`${b.title}, ${range(b.start, b.end)}`, b.event)}
                  style={place(b, b.event.fromClass ? colorVar(b.event.fromClass.color) : categoryColor(b.event.categoryIds, snap.categories))}
                  aria-label={`${b.title}, ${range(b.start, b.end)}${b.parallel ? ", allows parallel work" : ""}${b.event.place ? `, ${b.event.place}` : ""}. Open details.`} onClick={() => onOpenEvent(b.eventId, b.date)}>
                  <span className={s.bt}>{b.title}</span>
                  <span className={s.bm}>{range(b.start, b.end)}</span>
                </button>
              ))}
              {d.sessions.map((b) => {
                const look = { className: cls(s.blk, s.session, b.state === "started" && s.started, b.state === "done" && s.done, b.state === "missed" && s.missed, size(b), dim(b.owner.id)), style: place(b, b.owner.color), title: `${b.owner.title}, ${range(b.start, b.end)}` };
                const label = `${b.owner.title}, session ${b.number}, ${range(b.start, b.end)}${STATE_WORDS[b.state]}`;
                const inner = <><span className={s.bt}>{b.owner.title}</span><span className={s.bm}>{range(b.start, b.end)}</span></>;
                return b.owner.type === "task"
                  ? <button key={b.sessionId} type="button" {...look} aria-label={`${label}. Open the task.`} onClick={() => onOpenTask(b.owner.id)}>{inner}</button>
                  : <div key={b.sessionId} {...look} role="group" aria-label={label}>{inner}</div>;
              })}
              {d.isToday && nowM >= from && nowM <= to && <div className={s.now} style={{ top: top(nowM) }} aria-hidden="true" />}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

const dayLabel = (d: WeekDay): string =>
  [longDate(d.date), d.dues.length && `${d.dues.length} due`, d.events.length && plural(d.events.length, "event"), d.sessions.length && plural(d.sessions.length, "session")].filter(Boolean).join(", ");
