import { useMemo, type ReactNode } from "react";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { longDate, plural } from "@/ui/format";
import { Dialog } from "@/ui/parts";
import GroupCode from "./GroupCode";
import { groupTimes, lifetime, shortTime, weekRange, type Filter, type GroupBy, type Looks, type Totals } from "./view";
import s from "./report.module.css";

interface Props { snap: Snapshot; today: DateKey; all: Totals; looks: Looks; filter: Filter; by: GroupBy }

/** Everything about all time, opened from the Totals panel. It follows the category or tag chosen on the page. */
export default function LifetimeDialog({ open, onClose, ...rest }: Props & { open: boolean; onClose: () => void }) {
  const of = rest.filter === null ? undefined : rest.looks.get(rest.filter)?.name;
  return (
    <Dialog open={open} title={of ? `All-time stats: ${of}` : "All-time stats"} onClose={onClose}>
      {open && <Stats {...rest} />}
    </Dialog>
  );
}

const time = (minutes: number | null) => (minutes === null ? "–" : shortTime(minutes));

function Stats({ snap, today, all, looks, filter, by }: Props) {
  const life = useMemo(() => lifetime(snap, today, filter, by), [snap, today, filter, by]);
  const times = useMemo(() => groupTimes(snap, null, by).filter((t) => t.minutes > 0).sort((a, b) => b.minutes - a.minutes), [snap, by]);
  const rows: { name: string; value: ReactNode; className?: string }[] = [
    { name: "Time worked", value: shortTime(all.minutes), className: s.main },
    { name: "Counted since", value: life.since ? longDate(life.since) : "–" },
    { name: "Days worked", value: life.since ? <>{life.daysWorked}<small>of {plural(life.days, "day")}</small></> : "–" },
    { name: "Daily average", value: time(all.dailyAverage) },
    { name: "Session average", value: time(all.sessionAverage) },
    { name: "Sessions finished", value: all.finished },
    { name: "Sessions missed", value: all.missed },
    { name: "Best day", value: all.best ? <>{shortTime(all.best.minutes)}<small>{longDate(all.best.date)}</small></> : "–" },
    { name: "Best week", value: life.bestWeek ? <>{shortTime(life.bestWeek.minutes)}<small>{weekRange(life.bestWeek.from, today)}</small></> : "–" },
  ];
  return (
    <>
      <table className={s.table}>
        <tbody>{rows.map((r) => <tr key={r.name} className={r.className}><th scope="row">{r.name}</th><td>{r.value}</td></tr>)}</tbody>
      </table>
      {filter === null && times.length > 0 && (
        <>
          <h3 className={s.lifeTitle}>Time per {by === "tags" ? "tag" : "category"}</h3>
          <ul className={s.lifeCats}>
            {times.map((t) => {
              const look = looks.get(t.id);
              return (
                <li key={t.id} className={s.lifeCat}>
                  <GroupCode look={look} />
                  <span className={s.catName}>{look?.name}</span>
                  <span className={s.catTime}>{shortTime(t.minutes)}</span>
                  <span className={s.share} aria-hidden="true"><span style={{ width: `${(t.minutes / all.minutes) * 100}%`, background: look?.color }} /></span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}
