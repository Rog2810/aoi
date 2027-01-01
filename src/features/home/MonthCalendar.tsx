"use client";
import { useState, type CSSProperties } from "react";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { longDate, plural } from "@/ui/format";
import { Button, Panel } from "@/ui/parts";
import { calendarMonth, calendarUrl, monthTitle, shiftMonth, weekdayNames } from "./view";
import s from "./home.module.css";

const MAX_LINES = 4;
const MAX_DUES = 3;

/**
 * The month at a glance. Darker days carry more open work; the short lines on a day are open tasks running
 * through it (from their start date to their due date) and the diamonds are due dates. Hovering or opening
 * a task lights up its span and dims the rest.
 */
export default function MonthCalendar({ snap, today, active, onHover }: { snap: Snapshot; today: DateKey; active: ID | null; onHover: (id: ID | null) => void }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const weeks = calendarMonth(snap, month, today);
  const title = monthTitle(month);
  const dim = (id: ID) => (active && id !== active ? s.dim : "");
  const titleOf = (id: ID) => snap.tasks.find((t) => t.id === id)?.title ?? "";

  return (
    <Panel
      title={title}
      href={month === today.slice(0, 7) ? "/calendar" : calendarUrl(month)}
      id="home-cal"
      decor
      guide="calendar"
      style={{ gridArea: "cal" }}
      actions={
        <>
          {/* Today sits left of the arrows, so the arrows never move when it appears. */}
          {month !== today.slice(0, 7) && <Button size="small" onClick={() => setMonth(today.slice(0, 7))}>Today</Button>}
          <Button size="small" className={s.navBtn} icon="left" aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))} />
          <Button size="small" className={s.navBtn} icon="right" aria-label="Next month" onClick={() => setMonth((m) => shiftMonth(m, 1))} />
        </>
      }
    >
      <table className={s.cal} aria-label={`${title}. Darker days have more open work.`}>
        <thead>
          <tr>{weekdayNames(snap.settings.weekStart).map((d) => <th key={d} scope="col">{d}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0].date}>
              {week.map((c) => {
                const lit = active ? c.spans.find((x) => x.taskId === active) : undefined;
                const label = [longDate(c.date), c.dues.length && `${c.dues.length} due`, c.spans.length && plural(c.spans.length, "open task")].filter(Boolean).join(", ");
                return (
                  <td
                    key={c.date}
                    data-level={c.level}
                    className={[!c.inMonth && s.out, c.isToday && s.today, lit && s.lit].filter(Boolean).join(" ")}
                    style={lit ? ({ "--litc": lit.color } as CSSProperties) : undefined}
                    aria-label={label}
                    aria-current={c.isToday ? "date" : undefined}
                  >
                    <span className={s.dn}>{c.day}</span>
                    <span className={s.lines} aria-hidden="true">
                      {c.spans.slice(0, MAX_LINES).map((x) => <span key={x.taskId} className={`${s.ln} ${dim(x.taskId)}`} style={{ background: x.color }} />)}
                      {c.spans.length > MAX_LINES && <span className={s.more}>+{c.spans.length - MAX_LINES}</span>}
                    </span>
                    {/* Hovering a due diamond lights the task up, like hovering it in the agenda. */}
                    <span className={s.dues} aria-hidden="true" onMouseLeave={() => onHover(null)}>
                      {c.dues.slice(0, MAX_DUES).map((x) => (
                        <span key={x.taskId} className={s.dueHit} title={`${titleOf(x.taskId)} · due`} onMouseEnter={() => onHover(x.taskId)}>
                          <span className={`${s.due} ${dim(x.taskId)}`} style={{ background: x.color }} />
                        </span>
                      ))}
                      {c.dues.length > MAX_DUES && <span className={s.more} title={c.dues.slice(MAX_DUES).map((x) => titleOf(x.taskId)).join(", ")}>+{c.dues.length - MAX_DUES}</span>}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
