"use client";
import { memo, useMemo } from "react";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { categoryLooks, shortTime } from "@/features/report/view";
import { CatMark, Panel } from "@/ui/parts";
import { categoryWeek } from "./view";
import s from "./widgets.module.css";

/** Where this week's time went, by category. */
export default memo(function CategoryTimeWidget({ snap, today }: { snap: Snapshot; today: DateKey }) {
  const { times, total, lastWeek } = useMemo(() => categoryWeek(snap, today), [snap, today]);
  const looks = useMemo(() => categoryLooks(snap.categories), [snap.categories]);
  return (
    <Panel title="Time by category" id="category-time-widget" count="This week">
      <p className={s.total}><b>{shortTime(total)}</b><span>Last week: {shortTime(lastWeek)}</span></p>
      {times.length === 0 ? (
        <p className={s.empty}>No time worked this week.</p>
      ) : (
        <>
          <div className={s.share} aria-hidden="true">{times.map((t) => <i key={t.id} style={{ flexGrow: t.minutes, background: looks.get(t.id)?.color }} />)}</div>
          <ul className={s.lines} data-scroll="">
            {times.map((t) => (
              <li key={t.id} className={s.cat}>
                <span className={s.name}><CatMark color={looks.get(t.id)?.color ?? ""} /><span>{looks.get(t.id)?.name}</span></span>
                <span className={s.amount}>{shortTime(t.minutes)}</span>
                <small>{Math.round((t.minutes / total) * 100)}%</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
});
