import type { ReactNode } from "react";
import type { ID } from "@/core/model";
import { Panel } from "@/ui/parts";
import CategoryCode from "./CategoryCode";
import { shortTime, type CategoryTime, type Filter, type Looks } from "./view";
import s from "./report.module.css";

/** Time per category. Choosing one shows only that category on the whole page; hovering one picks it out in the chart. */
export default function CategoriesPanel({ times, looks, filter, onFilter, onHover }: {
  times: CategoryTime[]; looks: Looks; filter: Filter; onFilter: (f: Filter) => void; onHover: (id: ID | null) => void;
}) {
  const total = times.reduce((n, t) => n + t.minutes, 0);
  const row = (id: Filter, code: ReactNode, name: string, minutes: number, color?: string) => (
    <li key={id ?? "all"}>
      <button type="button" className={`${s.cat} ${filter === id ? s.catOn : ""}`} aria-pressed={filter === id} onClick={() => onFilter(id)}
        onPointerEnter={(e) => e.pointerType === "mouse" && onHover(id)} onPointerLeave={() => onHover(null)}>
        {code}
        <span className={s.catName}>{name}</span>
        <span className={s.catTime}>{shortTime(minutes)}</span>
        {color && <span className={s.share} aria-hidden="true"><span style={{ width: `${total > 0 ? (minutes / total) * 100 : 0}%`, background: color }} /></span>}
      </button>
    </li>
  );
  return (
    <Panel title="Categories" id="report-categories" guide="report-categories" className={s.categories} delay={120}>
      <ul className={s.cats} data-scroll="">
        {row(null, <span className={`${s.code} ${s.codeAll}`} aria-hidden="true">All</span>, "Everything", total)}
        {times.map((t) => {
          const look = looks.get(t.id);
          return row(t.id, <CategoryCode look={look} />, look?.name ?? "", t.minutes, look?.color);
        })}
      </ul>
    </Panel>
  );
}
