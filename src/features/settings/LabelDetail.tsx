// src/features/settings/LabelDetail.tsx
"use client";
import { useState, type FormEvent } from "react";
import { renameLabel, setLabelNotes, type LabelKind } from "@/core/commands/labels";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { dayName } from "@/ui/format";
import { Button, CatMark, Divider, Field, SidePanel, Tag } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { KIND_WORDS, labelDetail, type Label } from "./view";
import s from "./settings.module.css";

interface Props {
  snap: Snapshot;
  kind: LabelKind;
  label: Label;
  today: DateKey;
  nowMinute: number;
  onClose: () => void;
  onMerge: () => void;
  onDelete: () => void;
  onNotice: Notice;
}

/**
 * One label in the side panel: four numbers, your notes, what's coming up with it, and Rename / Merge / Delete.
 * Same layout and behaviour as the task and event panels (SidePanel does the fade and the outside-click close).
 */
export default function LabelDetail({ snap, kind, label, today, nowMinute, onClose, onMerge, onDelete, onNotice }: Props) {
  const dispatch = useDispatch();
  const [notes, setNotes] = useState(label.notes ?? "");
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(label.name);
  const [nameError, setNameError] = useState<string>();
  const words = KIND_WORDS[kind];
  const detail = labelDetail(snap, kind, label.id, today, nowMinute);

  // Notes are kept in the box while you type and saved when you leave it.
  const saveNotes = async () => {
    if (notes.trim() === (label.notes ?? "")) return;
    const r = await dispatch(setLabelNotes, { kind, id: label.id, notes });
    onNotice(r.ok ? "Notes saved." : r.error, r.ok ? "info" : "error");
  };

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(renameLabel, { kind, id: label.id, name });
    if (!r.ok) return setNameError(r.fields?.name ?? r.error);
    setRenaming(false);
    onNotice("Renamed. Everything using it shows the new name.");
  };

  return (
    <SidePanel title={label.name} onClose={onClose}>
      {renaming && (
        <form className={s.rename} onSubmit={rename} noValidate>
          <Field label="New name" id="label-rename" error={nameError}>
            {(p) => <input {...p} value={name} onChange={(e) => { setName(e.target.value); setNameError(undefined); }} autoFocus maxLength={40} />}
          </Field>
          <Button type="submit" variant="primary" icon="check" aria-label="Save name" style={{ marginTop: 16 }} />
        </form>
      )}
      <span className={s.kind}>
        {kind === "category" && <CatMark color={categoryColor([label.id], snap.categories)} />}
        {words.one}
      </span>

      <div className={s.stats}>
        {detail.stats.map((x) => (
          <span key={x.label} className={`${s.stat} ${x.value === null ? s.noValue : ""}`}>
            <b>{x.value ?? "—"}</b>
            <small>{x.label}</small>
          </span>
        ))}
      </div>

      <Field label="Notes" id="label-notes">
        {(p) => <textarea {...p} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => void saveNotes()}
          placeholder={`Anything about this ${words.one}: what goes in it, links, reminders to yourself.`} />}
      </Field>

      <Divider label="Coming up" right={<span className={s.help}>{detail.upcomingTotal > detail.upcoming.length ? `${detail.upcoming.length} of ${detail.upcomingTotal}` : detail.upcomingTotal}</span>} />
      {detail.upcoming.length === 0 ? (
        <p className={s.empty}>No open tasks or upcoming events with this {words.one}.</p>
      ) : (
        <ul className={s.upcoming}>
          {detail.upcoming.map((u) => (
            <li key={u.key}>
              <b className={u.overdue ? s.late : ""}>{u.overdue ? "Overdue" : dayName(u.date, today)}</b>
              <span><Tag soft={u.kind === "Event"}>{u.kind}</Tag></span>
              <span>{u.title}</span>
            </li>
          ))}
        </ul>
      )}

      <div className={s.panelActions}>
        <Button onClick={() => { setName(label.name); setNameError(undefined); setRenaming((v) => !v); }}>{renaming ? "Cancel" : "Rename"}</Button>
        <Button onClick={onMerge}>Merge</Button>
        <Button variant="danger" onClick={onDelete}>Delete</Button>
      </div>
    </SidePanel>
  );
}
