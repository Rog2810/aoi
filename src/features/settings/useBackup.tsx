"use client";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { backupFileName, makeBackup, noteBackup, readBackup, replaceAll, type Backup } from "@/core/commands/backup";
import { isEmptyData } from "@/core/commands/data";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { useSync } from "@/store/syncReact";
import { Button, Dialog, formStyles } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { dataCounts, momentText } from "./view";
import s from "./settings.module.css";

/** Far more than any real backup. Stops a video picked by mistake from being read into memory. */
const MAX_FILE_MB = 100;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000); // the browser may still be reading it
}

/**
 * Making a backup file and restoring one. `save` makes one straight away; `choose` opens the file picker, checks the
 * file and asks before replacing anything. `parts` must be rendered.
 */
export function useBackup(snap: Snapshot, say: Notice): { save: () => void; choose: () => void; parts: ReactNode } {
  const dispatch = useDispatch();
  const input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<Backup | null>(null);

  const save = () => {
    const now = new Date();
    const file = makeBackup(snap, now);
    const name = backupFileName(now);
    download(name, file);
    void dispatch(noteBackup, { at: now.toISOString() });
    // Read it back at once: better to hear about a problem now than on the day the backup is needed.
    const check = readBackup(file);
    if (check.ok) say(`Backup made: ${name}`);
    else say(`The file was saved, but Aoi can’t read it back. ${check.error}`, "error");
  };

  const open = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be chosen again
    if (!file) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) return say("That file is too big to be an Aoi backup.", "error");
    try {
      const r = readBackup(await file.text());
      if (r.ok) setFound(r.backup);
      else say(r.error, "error");
    } catch {
      say("That file couldn’t be opened.", "error");
    }
  };

  const restore = async (backup: Backup) => {
    const before = snap;
    const put = async (next: Snapshot, done: string, undo?: () => void) => {
      try {
        const r = await dispatch(replaceAll, next);
        say(r.ok ? done : r.error, r.ok ? "info" : "error", r.ok && undo ? { label: "Undo", onClick: undo } : undefined);
      } catch {
        say("That didn’t work, so nothing was changed.", "error"); // it is saved all together or not at all
      }
    };
    setFound(null);
    await put(backup.snap, "Backup restored.", () => void put(before, "Your data is back as it was."));
  };

  const parts = (
    <>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void open(e)} />
      <Dialog open={found !== null} title="Restore this backup?" onClose={() => setFound(null)}>
        {found && <RestoreQuestion backup={found} snap={snap} onSave={save} onCancel={() => setFound(null)} onRestore={() => void restore(found)} />}
      </Dialog>
    </>
  );
  return { save, choose: () => input.current?.click(), parts };
}

/** What is in the file next to what is in Aoi now, since restoring replaces one with the other. */
function RestoreQuestion({ backup, snap, onSave, onCancel, onRestore }: { backup: Backup; snap: Snapshot; onSave: () => void; onCancel: () => void; onRestore: () => void }) {
  const synced = useSync().account !== null;
  const now = [...dataCounts(snap), ["Layouts", snap.layouts.length] as const];
  const then = [...dataCounts(backup.snap), ["Layouts", backup.snap.layouts.length] as const];
  const empty = isEmptyData(snap) && !snap.layouts.length;
  return (
    <>
      <p>This backup was made on <strong>{momentText(backup.savedAt)}</strong>.</p>
      <table className={s.compare}>
        <thead><tr><td /><th scope="col">In Aoi now</th><th scope="col">In the backup</th></tr></thead>
        <tbody>
          {now.map(([name, n], i) => <tr key={name}><th scope="row">{name}</th><td>{n}</td><td>{then[i][1]}</td></tr>)}
        </tbody>
      </table>
      <p>{empty ? "Your settings are replaced too." : "Restoring replaces everything in Aoi now, including your settings and layouts. The two are not combined."}{synced && " Your other synced devices follow."}</p>
      <div className={formStyles.actions}>
        <Button onClick={onCancel}>Cancel</Button>
        {!empty && <SaveFirst onSave={onSave} />}
        <Button variant={empty ? "primary" : "danger"} onClick={onRestore}>Restore</Button>
      </div>
    </>
  );
}

/** Offered before anything that deletes a lot. It says when it's done itself: a notice would be hidden behind the dialog. */
export function SaveFirst({ onSave }: { onSave: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <Button icon={saved ? "check" : undefined} onClick={() => { onSave(); setSaved(true); }}>
      <span role="status">{saved ? "Backup made" : "Back up first"}</span>
    </Button>
  );
}
