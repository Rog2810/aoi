"use client";
import { useState } from "react";
import { brokenLinks, clearAllData, isEmptyData, loadDemoData, removeBrokenLinks } from "@/core/commands/data";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { useSync } from "@/store/syncReact";
import { plural } from "@/ui/format";
import { Button, Dialog, Field, Panel, formStyles } from "@/ui/parts";
import CalendarRow from "./CalendarRow";
import GoogleRow from "./GoogleRow";
import SyncRow, { DeleteAccountRow } from "./SyncRow";
import { SaveFirst, useBackup } from "./useBackup";
import type { Notice } from "./useLabelActions";
import { dataCounts, momentText } from "./view";
import s from "./settings.module.css";

/** Syncing, the calendar connections, backing up and restoring, tidying up broken links, loading demo data into an empty Aoi, clearing everything, and deleting the account. */
export default function DataPanel({ snap, onNotice }: { snap: Snapshot; onNotice: Notice }) {
  const dispatch = useDispatch();
  const [clearing, setClearing] = useState(false);
  const backup = useBackup(snap, onNotice);
  const last = snap.settings.lastBackupAt;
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
    <Panel title="Data" id="settings-data" style={{ gridArea: "data" }} guide="settings-data">
      {brokenTotal > 0 && (
        <div className={`${s.dataRow} ${s.warn}`}>
          <b>Broken links</b>
          <Button size="small" onClick={() => void fixLinks()}>Remove them</Button>
          <p className={s.help}>{brokenWords} {brokenTotal === 1 ? "points" : "point"} at categories, tags, task types or classes that no longer exist. They already show as having none; this tidies them up for good.</p>
        </div>
      )}
      <SyncRow onNotice={onNotice} onSave={backup.save} />
      <GoogleRow onNotice={onNotice} />
      <CalendarRow onNotice={onNotice} />
      <div className={s.dataRow}>
        <b>Back up</b>
        <Button size="small" onClick={backup.save}>Back up now</Button>
        <p className={s.help}>Saves everything in Aoi to a file, with your settings and layouts. {last ? `Last backup: ${momentText(last)}.` : "You haven’t made one yet."}</p>
      </div>
      <div className={s.dataRow}>
        <b>Restore</b>
        <Button size="small" onClick={backup.choose}>Choose a file…</Button>
        <p className={s.help}>Puts a backup back in place of what’s here. You see what’s in it first.</p>
      </div>
      <div className={s.dataRow}>
        <b>Demo data</b>
        <Button size="small" disabled={!empty} onClick={() => void loadDemo()}>Load demo data</Button>
        <p className={s.help}>{empty ? "Sample tasks, events, reminders and a class to look around with. Clear them again any time." : "Only into an empty Aoi. Clear your data first."}</p>
      </div>
      <div className={s.dataRow}>
        <b>Clear all data</b>
        <Button size="small" variant="danger" disabled={empty} onClick={() => setClearing(true)}>Clear…</Button>
        <p className={s.help}>Deletes every task, event, session, class and label. Settings and layouts stay.</p>
      </div>
      <DeleteAccountRow onNotice={onNotice} />

      <ClearDialog open={clearing} snap={snap} onClose={() => setClearing(false)} onNotice={onNotice} onSave={backup.save} />
      {backup.parts}
    </Panel>
  );
}

/** Lists what would be deleted and asks you to type CLEAR, since this can't be undone. */
function ClearDialog({ open, snap, onClose, onNotice, onSave }: { open: boolean; snap: Snapshot; onClose: () => void; onNotice: Notice; onSave: () => void }) {
  const dispatch = useDispatch();
  const synced = useSync().account !== null;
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

  return (
    <Dialog open={open} title="Clear all data?" onClose={close}>
      <ul className={s.counts} aria-label="This deletes">
        {dataCounts(snap).map(([name, n]) => <li key={name}><span>{name}</span><b>{n}</b></li>)}
      </ul>
      <p>It can’t be undone. Your settings (theme, day end, week start) and layouts stay.{synced && " Your other synced devices are cleared too."}</p>
      <Field label="Type CLEAR to confirm" id="clear-confirm">
        {(p) => <input {...p} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="CLEAR" autoComplete="off" />}
      </Field>
      <div className={formStyles.actions}>
        <Button onClick={close}>Cancel</Button>
        <SaveFirst onSave={onSave} />
        <Button variant="danger" disabled={typed.trim().toUpperCase() !== "CLEAR"} onClick={() => void clear()}>Clear everything</Button>
      </div>
    </Dialog>
  );
}
