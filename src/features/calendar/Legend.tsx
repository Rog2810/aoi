import { allEvents } from "@/core/classTimes";
import type { Snapshot } from "@/core/snapshot";
import { ClassMark } from "@/features/classes/bits";
import { colorVar } from "@/ui/categories";
import { CatMark, Panel } from "@/ui/parts";
import type { CalendarView } from "./view";
import s from "./calendar.module.css";

const SAMPLE = colorVar("none");

/** What the marks in this view mean, and which colour belongs to which category. */
export default function Legend({ snap, view }: { snap: Snapshot; view: CalendarView }) {
  // Only classes with times are on the calendar.
  const shown = new Set(allEvents(snap).map((e) => e.fromClass?.id));
  const classes = snap.classes.filter((c) => shown.has(c.id));
  return (
    <Panel title="Legend" id="calendar-legend" guide="calendar-legend" className={s.legend}>
      {view === "month" ? (
        <ul className={s.keys}>
          <li><span className={s.key} aria-hidden="true">{[1, 2, 3, 4].map((n) => <span key={n} className={s.swatch} data-level={n} />)}</span><span>Darker days have more open tasks.</span></li>
          <li><span className={s.key} aria-hidden="true"><span className={s.ln} style={{ background: SAMPLE }} /></span><span>An open task, start to due date.</span></li>
          <li><span className={s.key} aria-hidden="true"><span className={s.due} style={{ background: SAMPLE }} /></span><span>A task is due.</span></li>
          <li><span className={`${s.key} ${s.ev}`} aria-hidden="true"><CatMark color={SAMPLE} /><b>09:00</b></span><span>An event and its start time.</span></li>
        </ul>
      ) : (
        <ul className={s.keys}>
          <li><span className={s.key} aria-hidden="true"><span className={`${s.sample} ${s.event}`} /></span><span>An event or class.</span></li>
          <li><span className={s.key} aria-hidden="true"><span className={`${s.sample} ${s.event} ${s.parallel}`} /></span><span>An event you can work alongside.</span></li>
          <li><span className={s.key} aria-hidden="true"><span className={`${s.sample} ${s.session}`} /></span><span>A session from the Timebox.</span></li>
          <li><span className={s.key} aria-hidden="true"><span className={s.due} style={{ background: SAMPLE }} /></span><span>A task is due.</span></li>
        </ul>
      )}
      {snap.categories.length + classes.length > 0 && (
        <ul className={s.cats} aria-label="Category and class colours">
          {snap.categories.map((c) => <li key={c.id}><CatMark color={colorVar(c.color)} /><span>{c.name}</span></li>)}
          {classes.map((c) => <li key={c.id}><ClassMark color={c.color} /><span>{c.name}</span></li>)}
        </ul>
      )}
    </Panel>
  );
}
