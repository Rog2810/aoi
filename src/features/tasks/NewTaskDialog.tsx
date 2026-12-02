"use client";
import { useState, type FormEvent } from "react";
import type { Command } from "@/core/command";
import { createCategory, createTag, createTaskType, type NewLabel } from "@/core/commands/labels";
import { createTask, LIMITS } from "@/core/commands/tasks";
import { typicalMinutes } from "@/core/derive";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { colorVar } from "@/ui/categories";
import { duration, shortDate } from "@/ui/format";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, MultiSelect, Select, TimeInput } from "@/ui/pickers";
import { parseTimeText } from "@/ui/timeText";
import s from "./tasks.module.css";

interface Form {
  title: string;
  parentId: string;
  projectId: string;
  typeId: string;
  dueDate: string;
  dueTime: string;
  estimate: string;
  preferred: string;
  categoryIds: string[];
  tagIds: string[];
  notes: string;
}
const empty = (today: DateKey): Form => ({ title: "", parentId: "", projectId: "", typeId: "", dueDate: today, dueTime: "", estimate: "60", preferred: "", categoryIds: [], tagIds: [], notes: "" });

interface Props { open: boolean; onClose: () => void; snap: Snapshot; today: DateKey }

/**
 * New task form. Checks happen in the createTask command; its per-field messages show under each field.
 * Categories, tags and task types can be created right here by typing a new name.
 */
export default function NewTaskDialog({ open, onClose, snap, today }: Props) {
  const dispatch = useDispatch();
  const [form, setForm] = useState<Form>(() => empty(today));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const parents = snap.tasks.filter((t) => !t.parentId && !t.closed).sort((a, b) => a.title.localeCompare(b.title) || a.dueDate.localeCompare(b.dueDate));
  /** Every parent shows its due date; tasks that share a title also carry it in their name, so the choice is never ambiguous. */
  const parentOptions = parents.map((t) => {
    const twin = parents.some((o) => o.id !== t.id && o.title.toLowerCase() === t.title.toLowerCase());
    return { value: t.id, label: twin ? `${t.title} (due ${shortDate(t.dueDate)})` : t.title, hint: `Due ${shortDate(t.dueDate)}` };
  });
  const projects = snap.projects.filter((p) => p.status !== "archived");
  const type = snap.taskTypes.find((t) => t.id === form.typeId);
  const typical = type ? typicalMinutes(type.id, snap.tasks, snap.sessions) : null;

  const close = () => {
    setForm(empty(today));
    setErrors({});
    setGeneral(undefined);
    onClose();
  };
  /** Makes a category, tag or type from typed text; returns its id so the field can select it. */
  const creator = (command: Command<NewLabel>) => async (name: string) => {
    const id = crypto.randomUUID();
    const r = await dispatch(command, { id, name });
    if (r.ok) return id;
    setGeneral(r.error);
    return null;
  };
  /** A subtask starts with its parent's due date, categories, tags and project. They stay independent afterwards. */
  const pickParent = (id: string) => {
    const p = parents.find((x) => x.id === id);
    setForm((f) => (p ? { ...f, parentId: id, dueDate: p.dueDate, categoryIds: p.categoryIds, tagIds: p.tagIds, projectId: p.projectId ?? f.projectId } : { ...f, parentId: id }));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(createTask, {
      title: form.title,
      dueDate: form.dueDate,
      dueTime: (parseTimeText(form.dueTime) ?? form.dueTime) || undefined, // an impossible time is passed on, and the command explains it
      estimateMinutes: form.estimate.trim() === "" ? NaN : Number(form.estimate),
      preferredSessionMinutes: form.preferred.trim() === "" ? undefined : Number(form.preferred),
      categoryIds: form.categoryIds,
      tagIds: form.tagIds,
      typeId: form.typeId || undefined,
      parentId: form.parentId || undefined,
      projectId: form.projectId || undefined,
      notes: form.notes,
    });
    if (r.ok) return close();
    setErrors(r.fields ?? {});
    setGeneral(r.fields ? undefined : r.error);
  };

  return (
    <Dialog open={open} title="New task" onClose={close}>
      <form className={formStyles.form} onSubmit={submit} noValidate>
        <Field label="Title" id="nt-title" error={errors.title}>
          {(p) => <input {...p} value={form.title} onChange={(e) => set("title", e.target.value)} autoFocus />}
        </Field>
        <div className={formStyles.row}>
          <Field label="Due date" id="nt-due" error={errors.dueDate}>
            {(p) => <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.dueDate} onChange={(v) => set("dueDate", v)} today={today} weekStart={snap.settings.weekStart} />}
          </Field>
          <Field label="Due time (optional)" id="nt-time" error={errors.dueTime}>
            {(p) => (
              <TimeInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.dueTime} onChange={(v) => set("dueTime", v)}
                onValidate={(message) => setErrors((x) => ({ ...x, dueTime: message ?? "" }))} />
            )}
          </Field>
        </div>
        <div className={formStyles.row}>
          <Field label="Task type (optional)" id="nt-type" error={errors.typeId}>
            {(p) => (
              <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.typeId} onChange={(v) => set("typeId", v)} onCreate={creator(createTaskType)}
                placeholder="Essay, Lab report…" options={[{ value: "", label: "None" }, ...snap.taskTypes.map((t) => ({ value: t.id, label: t.name }))]} />
            )}
          </Field>
          <Field label="Estimate (minutes)" id="nt-est" error={errors.estimateMinutes}>
            {(p) => <input {...p} inputMode="numeric" value={form.estimate} onChange={(e) => set("estimate", e.target.value)} />}
          </Field>
        </div>
        {type && (
          <div className={s.suggest} role="status">
            {typical ? (
              <>
                <span>
                  {type.name} usually takes about <strong>{duration(typical.minutes)}</strong>
                  <span className={s.suggestNote}> · based on {typical.count} completed</span>
                </span>
                {String(typical.minutes) !== form.estimate.trim() && (
                  <Button size="small" onClick={() => set("estimate", String(typical.minutes))}>Use {duration(typical.minutes)}</Button>
                )}
              </>
            ) : (
              <span className={s.suggestNote}>No completed {type.name} tasks yet. A suggestion appears once you finish one.</span>
            )}
          </div>
        )}
        <div className={formStyles.row}>
          <Field label="Session length (optional)" id="nt-pref" error={errors.preferredSessionMinutes}>
            {(p) => <input {...p} inputMode="numeric" placeholder="One session" value={form.preferred} onChange={(e) => set("preferred", e.target.value)} />}
          </Field>
          <Field label="Parent task (optional)" id="nt-parent" error={errors.parentId}>
            {(p) => (
              <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.parentId} onChange={pickParent}
                options={[{ value: "", label: "None" }, ...parentOptions]} />
            )}
          </Field>
        </div>
        {projects.length > 0 && (
          <Field label="Project (optional)" id="nt-project" error={errors.projectId}>
            {(p) => (
              <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.projectId} onChange={(v) => set("projectId", v)}
                options={[{ value: "", label: "None" }, ...projects.map((x) => ({ value: x.id, label: x.title }))]} />
            )}
          </Field>
        )}
        <Field label={`Categories (up to ${LIMITS.categories})`} id="nt-cats" error={errors.categoryIds}>
          {(p) => (
            <MultiSelect id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} values={form.categoryIds} onChange={(v) => set("categoryIds", v)} max={LIMITS.categories}
              onCreate={creator(createCategory)} placeholder="School, Work…" options={snap.categories.map((c) => ({ value: c.id, label: c.name, color: colorVar(c.color) }))} />
          )}
        </Field>
        <Field label="Tags" id="nt-tags" error={errors.tagIds}>
          {(p) => (
            <MultiSelect id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} values={form.tagIds} onChange={(v) => set("tagIds", v)}
              onCreate={creator(createTag)} placeholder="Reading, Group work…" options={snap.tags.map((t) => ({ value: t.id, label: t.name }))} />
          )}
        </Field>
        <Field label="Notes (optional)" id="nt-notes">
          {(p) => <textarea {...p} rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}
        </Field>
        {general && <FieldError>{general}</FieldError>}
        <div className={formStyles.actions}>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" icon="plus">Create task</Button>
        </div>
      </form>
    </Dialog>
  );
}
