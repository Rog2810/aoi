// src/features/settings/DataPanel.tsx
"use client";
import { useState } from "react";
import { brokenLinks, clearAllData, isEmptyData, loadDemoData, removeBrokenLinks } from "@/core/commands/data";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { plural } from "@/ui/format";
import { Button, Dialog, Field, Panel, formStyles } from "@/ui/parts";
import s from "./settings.module.css";

type Notice = (message: string, tone?: "info" | "error") => void;

/** Tidying up broken links, loading demo data into an empty Aoi, and clearing everything. */
export default function DataPanel({ snap, onNotice }: { snap: Snapshot; onNotice: Notice }) {
  const dispatch = useDispatch();
  const [clearing, setClearing] = useState(false);
  const broken = brokenLinks(snap);
  const brokenTotal = broken.tasks + broken.events + broken.projects;
  const empty = isEmptyData(snap);

  const fixLinks = async () => {
    const r = await dispatch(removeBrokenLinks, undefined);
    onNotice(r.ok ? "Broken links removed." : r.error, r.ok ? "info" : "error");
  };
  const loadDemo = async () => {
    const r = await dispatch(loadDemoData, undefined);
    onNotice(r.ok ? "Demo data loaded." : r.error, r.ok ? "info" : "error");
  };

  // Only the parts that have something in them, e.g. "2 events and 1 task".
  const brokenWords = [broken.tasks && plural(broken.tasks, "task"), broken.events && plural(broken.events, "event"), broken.projects && plural(broken.projects, "project")].filter(Boolean).join(" and ");

  return (
    <Panel title="Data" id="settings-data" code="03 / DATA" style={{ gridArea: "data" }} guide="settings-data">
      {brokenTotal > 0 && (
        <div className={`${s.dataRow} ${s.warn}`}>
          <b>Broken links</b>
          <Button size="small" onClick={() => void fixLinks()}>Remove them</Button>
          <p className={s.help}>{brokenWords} {brokenTotal === 1 ? "points" : "point"} at categories, tags or task types that no longer exist. They already show as having none; this tidies them up for good.</p>
        </div>
      )}
      <div className={s.dataRow}>
        <b>Demo data</b>
        <Button size="small" disabled={!empty} onClick={() => void loadDemo()}>Load demo data</Button>
        <p className={s.help}>{empty ? "Sample tasks, events and reminders to look around with. Clear them again any time." : "Only into an empty Aoi. Clear your data first."}</p>
      </div>
      <div className={s.dataRow}>
        <b>Clear all data</b>
        <Button size="small" variant="danger" disabled={empty} onClick={() => setClearing(true)}>Clear…</Button>
        <p className={s.help}>Deletes every task, event, session and label. Settings stay.</p>
      </div>

      <ClearDialog open={clearing} snap={snap} onClose={() => setClearing(false)} onNotice={onNotice} />
    </Panel>
  );
}

/** Lists what would be deleted and asks you to type CLEAR, since this can't be undone. */
function ClearDialog({ open, snap, onClose, onNotice }: { open: boolean; snap: Snapshot; onClose: () => void; onNotice: Notice }) {
  const dispatch = useDispatch();
  const [typed, setTyped] = useState("");
  const close = () => {
    setTyped("");
    onClose();
  };
  const clear = async () => {
    const r = await dispatch(clearAllData, undefined);
    close();
    onNotice(r.ok ? "All data cleared." : r.error, r.ok ? "info" : "error");
  };
  const counts = [
    ["Tasks", snap.tasks.length],
    ["Events", snap.events.length],
    ["Sessions", snap.sessions.length],
    ["Reminders", snap.reminders.length],
    ["Projects", snap.projects.length],
    ["Labels", snap.categories.length + snap.tags.length + snap.taskTypes.length],
  ] as const;

  return (
    <Dialog open={open} title="Clear all data?" onClose={close}>
      <ul className={s.counts} aria-label="This deletes">
        {counts.map(([name, n]) => <li key={name}><span>{name}</span><b>{n}</b></li>)}
      </ul>
      <p>It can’t be undone. Your settings (theme, day end, week start, sounds) stay.</p>
      <Field label="Type CLEAR to confirm" id="clear-confirm">
        {(p) => <input {...p} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="CLEAR" autoComplete="off" />}
      </Field>
      <div className={formStyles.actions}>
        <Button onClick={close}>Cancel</Button>
        <Button variant="danger" disabled={typed.trim().toUpperCase() !== "CLEAR"} onClick={() => void clear()}>Clear everything</Button>
      </div>
    </Dialog>
  );
}
