"use client";
import { memo } from "react";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import type { WidgetProps } from "@/features/home/useDashboard";
import { shortTime } from "@/features/report/view";
import { range } from "@/features/timebox/view";
import { duration, plural } from "@/ui/format";
import { Icon } from "@/ui/icons";
import { Button, CatMark, Divider, Panel } from "@/ui/parts";
import { doneToday, type WorkedRow } from "./view";
import s from "./widgets.module.css";

/** A look back at today: time worked, what was completed or worked on, and the sessions that didn't happen. */
export default memo(function DoneToday({ snap, today, nowMinute, selected, onOpen, onSchedule }: {
  snap: Snapshot; today: DateKey; nowMinute: number; selected: ID | null; onOpen: (id: ID) => void; onSchedule: WidgetProps["onSchedule"];
}) {
  const d = doneToday(snap, today, nowMinute);
  const row = ({ owner, task, minutes, sessions, left }: WorkedRow, done: boolean) => {
    const inside = (
      <>
        {done && <span className={s.tick}><Icon name="check" size={14} /></span>}
        <span className={s.text}>
          <span className={s.name}><CatMark color={owner.color} /><span>{owner.title}</span></span>
          <small>{[sessions ? plural(sessions, "session") : "No time tracked", left > 0 && `${left} left`].filter(Boolean).join(" · ")}</small>
        </span>
        {minutes > 0 && <span className={s.amount}>{duration(minutes)}</span>}
      </>
    );
    return (
      <li key={owner.id}>
        {task ? <button type="button" className={`${s.row} ${task.id === selected ? s.sel : ""}`} onClick={() => onOpen(task.id)}>{inside}</button> : <div className={s.row}>{inside}</div>}
      </li>
    );
  };
  const nothing = d.completed.length + d.worked.length + d.missed.length === 0;
  return (
    <Panel title="Done today" id="done-today-widget">
      <dl className={s.stats}>
        <div><dt>Worked</dt><dd>{shortTime(d.minutes)}</dd></div>
        <div><dt>Tasks completed</dt><dd>{d.completed.length}</dd></div>
        <div><dt>Sessions done</dt><dd>{d.finished}{d.planned > d.finished && ` of ${d.planned}`}</dd></div>
      </dl>
      <div className={s.groups} data-scroll="">
        {nothing && <p className={s.empty}>Nothing yet today. What you finish shows up here.</p>}
        {d.completed.length > 0 && <><Divider label="Completed" /><ul className={s.group}>{d.completed.map((r) => row(r, true))}</ul></>}
        {d.worked.length > 0 && <><Divider label={d.completed.length ? "Also worked on" : "Worked on"} /><ul className={s.group}>{d.worked.map((r) => row(r, false))}</ul></>}
        {d.missed.length > 0 && (
          <>
            <Divider label="Missed" />
            <ul className={s.group}>
              {d.missed.map((b) => {
                const title = `${b.owner.title}, session ${b.number}`;
                return (
                  <li key={b.sessionId} className={s.row}>
                    <span className={s.text}>
                      <span className={s.name}><CatMark color={b.owner.color} /><span>{b.owner.title}</span></span>
                      <small>{duration(b.planned)} · was at {range(b.start, b.end)}</small>
                    </span>
                    <Button size="small" icon="timebox" className={s.rowBtn} aria-label={`Schedule ${title} again`} title="Schedule again"
                      onClick={() => onSchedule({ kind: "session", sessionId: b.sessionId, minutes: b.planned, worked: b.worked }, title)} />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Panel>
  );
});
