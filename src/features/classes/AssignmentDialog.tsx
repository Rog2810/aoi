"use client";
import { useState, type FormEvent } from "react";
import { saveAssignment } from "@/core/commands/classes";
import { evenShare, type Gradebook } from "@/core/grades";
import type { Assignment, DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, Select } from "@/ui/pickers";
import { decimal, numberOf } from "./view";
import s from "./classes.module.css";

interface Props {
  open: boolean;
  book: Gradebook;
  snap: Snapshot;
  /** The assignment to change. Missing means a new one. */
  editing?: Assignment;
  today: DateKey;
  onClose: () => void;
  onSaved: (title: string) => void;
}

/** Add an assignment to a class, or change its name, date, part or weight. */
export default function AssignmentDialog({ open, ...rest }: Props) {
  return (
    <Dialog open={open} title={rest.editing ? "Edit assignment" : "Add an assignment"} onClose={rest.onClose}>
      {open && <AssignmentForm {...rest} />}
    </Dialog>
  );
}

function AssignmentForm({ book, snap, editing, today, onClose, onSaved }: Omit<Props, "open">) {
  const dispatch = useDispatch();
  const [title, setTitle] = useState(editing?.title ?? "");
  const [partId, setPartId] = useState(editing?.partId ?? book.parts[0].id);
  const [dueDate, setDueDate] = useState(editing?.dueDate ?? "");
  const [weight, setWeight] = useState(editing?.weight === undefined ? "" : String(editing.weight));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();

  const part = book.parts.find((x) => x.id === partId)!;
  const others = part.assignments.filter((a) => a.id !== editing?.id);
  /** What it gets with the box left empty. */
  const share = evenShare(part.weight, others.length + 1, part.dropLowest, others.flatMap((a) => a.weight ?? []));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(saveAssignment, { id: editing?.id, classId: book.id, partId, title, dueDate: dueDate || undefined, weight: weight.trim() === "" ? undefined : numberOf(weight) });
    if (r.ok) return onSaved(title.trim());
    setErrors(r.fields ?? {});
    setGeneral(r.fields ? undefined : r.error);
  };

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <Field label="Name" id="as-title" error={errors.title}>
        {(p) => <input {...p} value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" autoFocus />}
      </Field>
      <Field label="Part of the grade" id="as-part" error={errors.partId}>
        {(p) => <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={partId} onChange={(id) => { setPartId(id); setWeight(""); }} options={book.parts.map((x) => ({ value: x.id, label: x.name, hint: `${decimal(x.weight)}%` }))} />}
      </Field>
      <Field label="Due date (optional)" id="as-due" error={errors.dueDate}>
        {(p) => <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={dueDate} onChange={setDueDate} today={today} weekStart={snap.settings.weekStart} placeholder="No date" clearable />}
      </Field>
      {/* The only one in a part always has the whole weight. */}
      {others.length > 0 && (
        <Field label="Own weight in % (optional)" id="as-weight" error={errors.weight}>
          {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder={share === null ? "" : decimal(share)} />}
        </Field>
      )}
      {others.length > 0 && <p className={s.help}>Left empty, it shares the weight of {part.name} evenly with the others.</p>}
      {general && <FieldError>{general}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon={editing ? "check" : "plus"}>{editing ? "Save" : "Add"}</Button>
      </div>
    </form>
  );
}
