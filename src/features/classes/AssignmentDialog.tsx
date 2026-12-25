"use client";
import { useState, type FormEvent } from "react";
import { saveAssignment } from "@/core/commands/classes";
import type { Gradebook } from "@/core/grades";
import type { Assignment, DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, Select } from "@/ui/pickers";
import { decimal } from "./view";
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

/** Add an assignment to a class, or change its name, date or part. */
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(saveAssignment, { id: editing?.id, classId: book.id, partId, title, dueDate: dueDate || undefined });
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
        {(p) => <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={partId} onChange={setPartId} options={book.parts.map((x) => ({ value: x.id, label: x.name, hint: `${decimal(x.weight)}%` }))} />}
      </Field>
      <Field label="Due date (optional)" id="as-due" error={errors.dueDate}>
        {(p) => <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={dueDate} onChange={setDueDate} today={today} weekStart={snap.settings.weekStart} placeholder="No date" clearable />}
      </Field>
      <p className={s.help}>Everything in one part shares its weight evenly.</p>
      {general && <FieldError>{general}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon={editing ? "check" : "plus"}>{editing ? "Save" : "Add"}</Button>
      </div>
    </form>
  );
}
