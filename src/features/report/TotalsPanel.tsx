import type { ReactNode } from "react";
import { shortDate } from "@/ui/format";
import { Button, Panel } from "@/ui/parts";
import { shortTime, weekday, type Totals, type WeekReport } from "./view";
import s from "./report.module.css";

const time = (minutes: number | null) => (minutes === null ? "–" : shortTime(minutes));
const best = (b: Totals["best"], day: (date: string) => string): ReactNode => (b ? <>{shortTime(b.minutes)}<small>{day(b.date)}</small></> : "–");

/** The week's numbers next to the same ones for all time. */
export default function TotalsPanel({ report: { week, all }, thisWeek, of, onLifetime }: { report: WeekReport; thisWeek: boolean; of?: string; onLifetime: () => void }) {
  const rows: { name: string; week: ReactNode; all: ReactNode; className?: string }[] = [
    { name: "Time worked", week: time(week.minutes), all: time(all.minutes), className: s.main },
    { name: "Daily average", week: time(week.dailyAverage), all: time(all.dailyAverage) },
    { name: "Session average", week: time(week.sessionAverage), all: time(all.sessionAverage) },
    { name: "Sessions finished", week: week.finished, all: all.finished },
    { name: "Sessions missed", week: week.missed, all: all.missed, className: week.missed > 0 ? s.missed : undefined },
    { name: "Best day", week: best(week.best, weekday), all: best(all.best, shortDate) },
  ];
  return (
    <Panel title="Totals" id="report-totals" guide="report-totals" count={of} className={s.totals} delay={60}
      actions={<Button size="small" aria-haspopup="dialog" onClick={onLifetime}>All-time stats</Button>}>
      <table className={s.table}>
        <thead>
          <tr><td /><th scope="col">{thisWeek ? "This week" : "Week"}</th><th scope="col">All time</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => <tr key={r.name} className={r.className}><th scope="row">{r.name}</th><td>{r.week}</td><td>{r.all}</td></tr>)}
        </tbody>
      </table>
    </Panel>
  );
}
