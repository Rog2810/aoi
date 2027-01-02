"use client";
import { duration } from "@/ui/format";
import GroupCode from "./GroupCode";
import { fullDay, sessionText, type Looks, type WeekReport } from "./view";
import s from "./report.module.css";

/** The same week in words: each day's sessions, in the order they are stacked in the chart. */
export default function WeekList({ report, looks, empty }: { report: WeekReport; looks: Looks; empty: string }) {
  const days = report.days.filter((d) => d.blocks.length > 0);
  if (days.length === 0) return <p className={s.listEmpty}>{empty}</p>;
  return (
    <div className={s.list} role="region" aria-label="Sessions this week" tabIndex={0} data-scroll="">
      {days.map((d) => (
        <section key={d.date} className={s.listDay}>
          <h3><span>{fullDay(d.date)}</span><span className={s.rule} aria-hidden="true" /><span>{duration(d.minutes)}</span></h3>
          <ul>
            {d.blocks.map((b) => (
              <li key={b.sessionId} className={s.listRow}>
                <GroupCode look={looks.get(b.group)} />
                <span className={s.listWhat}><b>{b.title}</b><small>{sessionText(b)} · {b.groupNames}</small></span>
                <span className={s.listTime}>{duration(b.minutes)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
