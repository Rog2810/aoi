import type { Snapshot } from "@/core/snapshot";
import { colorVar } from "@/ui/categories";
import { CatMark, Panel } from "@/ui/parts";
import s from "./calendar.module.css";

const SAMPLE = colorVar("none");

/** What the marks on a day mean, and which colour belongs to which category. */
export default function Legend({ snap }: { snap: Snapshot }) {
  return (
    <Panel title="Legend" id="calendar-legend" guide="calendar-legend" className={s.legend}>
      <ul className={s.keys}>
        <li><span className={s.key} aria-hidden="true">{[1, 2, 3, 4].map((n) => <span key={n} className={s.swatch} data-level={n} />)}</span><span>Darker days have more open tasks.</span></li>
        <li><span className={s.key} aria-hidden="true"><span className={s.ln} style={{ background: SAMPLE }} /></span><span>An open task, until its due date.</span></li>
        <li><span className={s.key} aria-hidden="true"><span className={s.due} style={{ background: SAMPLE }} /></span><span>A task is due.</span></li>
        <li><span className={`${s.key} ${s.ev}`} aria-hidden="true"><CatMark color={SAMPLE} /><b>09:00</b></span><span>An event and its start time.</span></li>
      </ul>
      {snap.categories.length > 0 && (
        <ul className={s.cats} aria-label="Category colours">
          {snap.categories.map((c) => <li key={c.id}><CatMark color={colorVar(c.color)} /><span>{c.name}</span></li>)}
        </ul>
      )}
    </Panel>
  );
}
