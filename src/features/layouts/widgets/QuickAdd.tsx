"use client";
import { memo, useRef, useState, type FormEvent } from "react";
import { createTask, deleteTask } from "@/core/commands/tasks";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { dayName } from "@/ui/format";
import { Button, Divider, Field, FieldError, Panel } from "@/ui/parts";
import { DateInput } from "@/ui/pickers";
import { canUndoAdd } from "./view";
import s from "./widgets.module.css";

/** The New task form's own starting estimate. */
const ESTIMATE = "60";

/** Adds a task with just a name, a due date and an estimate. The rest can be filled in later on the task itself. */
export default memo(function QuickAdd({ snap, today, onOpen, onError }: { snap: Snapshot; today: DateKey; onOpen: (id: ID) => void; onError: (message: string) => void }) {
  const dispatch = useDispatch();
  const [title, setTitle] = useState("");
  // Until a date is picked it follows the current day, also when the page stays open overnight.
  const [picked, setPicked] = useState<DateKey | null>(null);
  const [estimate, setEstimate] = useState(ESTIMATE);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<ID[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const recent = canUndoAdd(snap, added);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(createTask, { title, dueDate: picked ?? today, estimateMinutes: estimate.trim() === "" ? NaN : Number(estimate), categoryIds: [], tagIds: [] });
    if (!r.ok) {
      setErrors(r.fields ?? {});
      if (!r.fields) onError(r.error);
      return;
    }
    setErrors({});
    setTitle("");
    setAdded((ids) => [...(r.changes.put.tasks ?? []).map((t) => t.id), ...ids]);
    form.current?.querySelector<HTMLInputElement>("#qa-title")?.focus();
  };
  const undo = async (id: ID) => {
    const r = await dispatch(deleteTask, { taskId: id });
    if (!r.ok) onError(r.error);
  };

  return (
    <Panel title="Quick add" id="quick-add-widget">
      <form ref={form} className={s.quick} onSubmit={submit} noValidate>
        <Field label="Task" id="qa-title" error={errors.title}>
          {(p) => <input {...p} value={title} autoComplete="off" onChange={(e) => { setTitle(e.target.value); setErrors({}); }} />}
        </Field>
        <div className={s.quickRow}>
          <Field label="Due" id="qa-due">
            {(p) => <DateInput id={p.id} value={picked ?? today} onChange={(v) => setPicked(v || null)} today={today} weekStart={snap.settings.weekStart} />}
          </Field>
          <Field label="Minutes" id="qa-minutes">
            {(p) => (
              <input {...p} aria-invalid={Boolean(errors.estimateMinutes)} aria-describedby={errors.estimateMinutes ? "qa-minutes-err" : undefined}
                inputMode="numeric" autoComplete="off" value={estimate} onChange={(e) => { setEstimate(e.target.value); setErrors({}); }} />
            )}
          </Field>
          <Button type="submit" variant="primary" icon="plus" aria-label="Add task" />
        </div>
        {errors.estimateMinutes && <FieldError id="qa-minutes-err">{errors.estimateMinutes}</FieldError>}
      </form>
      {recent.length > 0 && (
        <>
          <Divider label="Just added" />
          <ul className={s.list} data-scroll="">
            {recent.map((t) => (
              <li key={t.id} className={s.row}>
                <button type="button" className={`${s.text} ${s.cover}`} onClick={() => onOpen(t.id)}>
                  <span className={s.name}><span>{t.title}</span></span>
                  <small>{dayName(t.dueDate, today)}</small>
                </button>
                <Button size="small" icon="undo" className={s.rowBtn} aria-label={`Undo adding ${t.title}`} title="Undo" onClick={() => void undo(t.id)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
});
