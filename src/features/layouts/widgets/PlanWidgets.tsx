"use client";
import Link from "next/link";
import { memo } from "react";
import { PROJECT_SESSION_MINUTES } from "@/core/commands/schedule";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { DaysLeft } from "@/features/classes/bits";
import type { WidgetProps } from "@/features/home/useDashboard";
import { fullDay, shortTime, weekday } from "@/features/report/view";
import { dayName, duration, hm, plural } from "@/ui/format";
import { Button, CatMark, Panel } from "@/ui/parts";
import { projectRows, toSchedule, weekAhead } from "./view";
import s from "./widgets.module.css";

type OnSchedule = WidgetProps["onSchedule"];

/** Work that has no time yet. The clock button places a task's next session; the rest of the row opens the task. */
export const ToScheduleWidget = memo(function ToScheduleWidget({ snap, today, selected, onOpen, onHover, onSchedule }: {
  snap: Snapshot; today: DateKey; selected: ID | null; onOpen: (id: ID) => void; onHover: (id: ID | null) => void; onSchedule: OnSchedule;
}) {
  const rows = toSchedule(snap, today);
  return (
    <Panel title="To schedule" id="to-schedule-widget" count={rows.length ? shortTime(rows.reduce((n, r) => n + r.minutes, 0)) : undefined}>
      {rows.length === 0 ? (
        <p className={s.empty}>Every open session has a time.</p>
      ) : (
        <ul className={s.list} data-scroll="">
          {rows.map((r) => (
            <li key={r.task.id} className={`${s.row} ${r.task.id === selected ? s.sel : ""}`} onMouseEnter={() => onHover(r.task.id)} onMouseLeave={() => onHover(null)}>
              <DaysLeft due={r.task.dueDate} today={today} />
              <button type="button" className={`${s.text} ${s.cover}`} onClick={() => onOpen(r.task.id)}>
                <span className={s.name}><CatMark color={r.color} /><span>{r.task.title}</span></span>
                <small>{plural(r.sessions, "session")} · {duration(r.minutes)}</small>
              </button>
              <Button size="small" icon="timebox" className={s.rowBtn} aria-label={`Schedule ${r.next.title}`} title="Schedule" onClick={() => onSchedule(r.next.what, r.next.title)} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
});

/** How full the next seven days are. A day opens in the Timebox; what is due under it opens the task. */
export const WeekAheadWidget = memo(function WeekAheadWidget({ snap, today, nowMinute, onOpen, onHover }: {
  snap: Snapshot; today: DateKey; nowMinute: number; onOpen: (id: ID) => void; onHover: (id: ID | null) => void;
}) {
  const days = weekAhead(snap, today, nowMinute);
  const top = Math.max(240, ...days.map((d) => d.sessions + d.events));
  return (
    <Panel title="Week ahead" id="week-ahead-widget" actions={
      <span className={s.key}><i className={s.ses} aria-hidden="true" />Sessions<i className={s.ev} aria-hidden="true" />Events<i className={s.dueMark} aria-hidden="true" />Due</span>
    }>
      <ul className={s.week}>
        {days.map((d) => {
          const total = d.sessions + d.events;
          return (
            <li key={d.date} className={d.date === today ? s.today : undefined}>
              <Link href={`/timebox?day=${d.date}`} className={s.dayLink}
                aria-label={`${fullDay(d.date)}: ${duration(d.sessions)} of sessions, ${duration(d.events)} of events. Open in Timebox.`}>
                <span className={s.plot}>
                  <span className={s.stack} style={{ height: `${(total / top) * 100}%` }}>
                    <b className={total ? undefined : s.none}>{total ? shortTime(total) : "–"}</b>
                    {d.events > 0 && <i className={s.ev} style={{ flexGrow: d.events }} />}
                    {d.sessions > 0 && <i className={s.ses} style={{ flexGrow: d.sessions }} />}
                  </span>
                </span>
                <span className={s.dayName}>{weekday(d.date)} {Number(d.date.slice(8))}</span>
              </Link>
              {d.due.length > 0 && (
                <button type="button" className={s.due} onClick={() => onOpen(d.due[0].task.id)} title={d.due.map((x) => x.task.title).join(", ")}
                  aria-label={`Due: ${d.due.map((x) => x.task.title).join(", ")}. Open ${d.due[0].task.title}.`}
                  onMouseEnter={() => onHover(d.due[0].task.id)} onMouseLeave={() => onHover(null)}>
                  <i className={s.dueMark} style={{ background: d.due[0].color }} aria-hidden="true" /><span>{d.due[0].task.title}</span>{d.due.length > 1 && <b>+{d.due.length - 1}</b>}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
});

/** Each active project's time this week against its target, and when it is planned next. The clock button plans an hour. */
export const ProjectsWidget = memo(function ProjectsWidget({ snap, today, nowMinute, onSchedule }: { snap: Snapshot; today: DateKey; nowMinute: number; onSchedule: OnSchedule }) {
  const rows = projectRows(snap, today, nowMinute);
  return (
    <Panel title="Projects" id="projects-widget" count={rows.length ? "This week" : undefined}>
      {rows.length === 0 ? (
        <p className={s.empty}>No active projects. Create one on the <Link href="/tasks">Tasks page</Link>.</p>
      ) : (
        <ul className={s.lines} data-scroll="">
          {rows.map((p) => {
            const reached = p.target !== undefined && p.weekMinutes >= p.target;
            return (
              <li key={p.project.id} className={s.line}>
                <span className={s.lineHead}>
                  <span className={s.name}><CatMark color={p.owner.color} /><span>{p.project.title}</span></span>
                  <span className={s.amount}>{shortTime(p.weekMinutes)}{p.target ? ` of ${shortTime(p.target)}` : ""}</span>
                  <Button size="small" icon="timebox" aria-label={`Schedule ${p.project.title}, session ${p.next}`} title="Schedule"
                    onClick={() => onSchedule({ kind: "project", projectId: p.project.id, minutes: PROJECT_SESSION_MINUTES }, `${p.project.title}, session ${p.next}`)} />
                </span>
                {p.target !== undefined && <span className={s.meter} aria-hidden="true"><i className={reached ? s.reached : undefined} style={{ width: `${Math.min(100, (p.weekMinutes / p.target) * 100)}%` }} /></span>}
                <span className={s.note}>{reached && "Target reached · "}{p.planned ? `Next: ${dayName(p.planned.date, today)} ${hm(p.planned.start)}` : "Nothing planned"}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
});
