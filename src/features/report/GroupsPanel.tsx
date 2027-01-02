import type { ReactNode } from "react";
import type { ID } from "@/core/model";
import { Panel, Tabs } from "@/ui/parts";
import GroupCode from "./GroupCode";
import { shortTime, type Filter, type GroupBy, type GroupTime, type Looks } from "./view";
import s from "./report.module.css";

/** Time per category or per tag. Choosing one shows only that one on the whole page; hovering one picks it out in the chart. */
export default function GroupsPanel({ by, onBy, total, times, looks, filter, onFilter, onHover }: {
  by: GroupBy; onBy: (by: GroupBy) => void;
  /** All of the week's time. Not the sum of `times`, because work with two tags is in both. */
  total: number;
  times: GroupTime[]; looks: Looks; filter: Filter; onFilter: (f: Filter) => void; onHover: (id: ID | null) => void;
}) {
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
    <Panel title="Time by" id="report-groups" guide="report-groups" className={s.groups} delay={120}
      actions={<div className={s.groupTabs}><Tabs idBase="report-by" label="Sort the time by" value={by} onChange={onBy} tabs={[{ id: "categories", label: "Category" }, { id: "tags", label: "Tag" }]} /></div>}>
      <div className={s.groupList} id="report-by-panel" role="tabpanel" aria-labelledby={`report-by-tab-${by}`}>
        <ul className={s.cats} data-scroll="">
          {row(null, <span className={`${s.code} ${s.codeAll}`} aria-hidden="true">All</span>, "Everything", total)}
          {times.map((t) => {
            const look = looks.get(t.id);
            return row(t.id, <GroupCode look={look} />, look?.name ?? "", t.minutes, look?.color);
          })}
        </ul>
      </div>
    </Panel>
  );
}
