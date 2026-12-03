"use client";
import { useState } from "react";
import { claimMission } from "@/core/commands/home";
import type { DateKey } from "@/core/model";
import { missions, type Mission, type MissionPeriod } from "@/core/missions";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { Button, Panel, Stamp, Tabs, Tag } from "@/ui/parts";
import s from "./home.module.css";

/** Weekly minute goals read better in hours: "6.5 / 10". */
const amount = (m: Mission, n: number) => (m.unit === "minutes" && m.period === "weekly" ? String(Math.round((n / 60) * 10) / 10) : String(n));

/** Daily and weekly goals. A reached mission shows Complete; claimed ones are stamped and sink to the bottom. */
export default function Missions({ snap, today, onError }: { snap: Snapshot; today: DateKey; onError: (message: string) => void }) {
  const dispatch = useDispatch();
  const [tab, setTab] = useState<MissionPeriod>("daily");
  const all = missions(snap, today);
  const ready = (p: MissionPeriod) => all.some((m) => m.period === p && m.claimable);
  const list = all.filter((m) => m.period === tab).sort((a, b) => Number(a.claimed) - Number(b.claimed) || Number(b.claimable) - Number(a.claimable));

  const claim = async (m: Mission) => {
    const r = await dispatch(claimMission, { key: m.key });
    if (!r.ok) onError(r.error);
  };

  return (
    <Panel title="Missions" id="home-missions" code="05 / OBJ" guide="missions" style={{ gridArea: "missions" }}>
      <div style={{ position: "relative" }}>
        <Tabs idBase="missions" label="Daily or weekly missions" value={tab} onChange={setTab} tabs={[{ id: "daily", label: "Daily" }, { id: "weekly", label: "Weekly" }]} />
        {/* The orange diamond marks a tab with something ready to claim. */}
        {ready("daily") && <span className={s.ready} style={{ right: "calc(50% + 12px)" }} aria-hidden="true" />}
        {ready("weekly") && <span className={s.ready} aria-hidden="true" />}
      </div>
      <ul className={s.list} id="missions-panel" role="tabpanel" aria-labelledby={`missions-tab-${tab}`} data-scroll="drag">
        {list.map((m) => (
          <li key={m.key} className={`${s.mr} ${m.claimed ? s.claimed : ""}`}>
            <div className={s.mt}>
              <span><Tag>{m.period === "daily" ? "Daily" : "Weekly"}</Tag></span>
              <span>{m.text}</span>
            </div>
            {m.claimable ? (
              <Button variant="attention" onClick={() => void claim(m)}>Complete</Button>
            ) : (
              <div className={s.prog} aria-label={`${amount(m, m.have)} of ${amount(m, m.need)}${m.claimed ? ", completed" : ""}`}>
                <span className={s.n}>{amount(m, m.have)}<small>/{amount(m, m.need)}</small></span>
                <span className={s.bar2}><i style={{ width: `${Math.round((m.have / m.need) * 100)}%` }} /></span>
              </div>
            )}
            {m.claimed && <Stamp />}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
