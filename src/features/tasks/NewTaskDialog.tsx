"use client";
import { useState, type FormEvent } from "react";
import { createTaskType } from "@/core/commands/labels";
import { createTask } from "@/core/commands/tasks";
import { typicalMinutes } from "@/core/derive";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import ClassFields from "@/features/classes/ClassFields";
import { fillFrom, linkFrom, type ClassChoice } from "@/features/classes/view";
import { useDispatch } from "@/store/react";
import { duration } from "@/ui/format";
import { LabelFields, useLabelCreator } from "@/ui/LabelFields";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, Select, TimeInput } from "@/ui/pickers";
import { parseTimeText } from "@/ui/timeText";
import { parentChoices, projectChoices } from "./view";
import s from "./tasks.module.css";

interface Form {
  title: string;
  parentId: string;
  projectId: string;
  typeId: string;
  startDate: string;
  dueDate: string;
  dueTime: string;
  estimate: string;
  preferred: string;
  categoryIds: string[];
  tagIds: string[];
  classId: string;
  countsFor: string;
  notes: string;
}
const empty = (today: DateKey): Form => ({ title: "", classId: "", countsFor: "", parentId: "", projectId: "", typeId: "", startDate: "", dueDate: today, dueTime: "", estimate: "60", preferred: "", categoryIds: [], tagIds: [], notes: "" });

interface Props {
  open: boolean;
  onClose: () => void;
  snap: Snapshot;
  today: DateKey;
  /** Called once the task is saved, just before the window closes. */
  onCreated?: () => void;
  /** What the form starts with, when it's opened from an assignment. */
  start?: Partial<Pick<Form, "title" | "dueDate" | "typeId" | "classId" | "countsFor">>;
}

/** New task. The form is rebuilt each time it opens, so its due date starts on the current day. */
export default function NewTaskDialog(props: Props) {
  return (
    <Dialog open={props.open} title="New task" onClose={props.onClose}>
      {props.open && <TaskForm {...props} />}
    </Dialog>
  );
}

/**
 * Checks happen in the createTask command; its per-field messages show under each field. Categories, tags and
 * task types can be created right here by typing a new name.
 */
function TaskForm({ onClose, onCreated, snap, today, start }: Props) {
  const dispatch = useDispatch();
  const [form, setForm] = useState<Form>(() => {
    const blank = empty(today);
    return { ...blank, ...start, dueDate: start?.dueDate ?? blank.dueDate, typeId: start?.typeId ?? "" };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const projects = projectChoices(snap);
  const type = snap.taskTypes.find((t) => t.id === form.typeId);
  const typical = type ? typicalMinutes(type.id, snap.tasks, snap.sessions) : null;

  const creator = useLabelCreator(setGeneral);
  const parent = snap.tasks.find((t) => t.id === form.parentId);
  /** A subtask starts with its parent's dates, categories, tags and project. They stay independent afterwards. Its class follows the parent's. */
  const pickParent = (id: string) => {
    const p = snap.tasks.find((x) => x.id === id);
    setForm((f) => (p ? {
      ...f, parentId: id, startDate: p.startDate ?? f.startDate, dueDate: p.dueDate, categoryIds: p.categoryIds, tagIds: p.tagIds, projectId: p.projectId ?? f.projectId,
      ...(p.classId && { classId: "", countsFor: "" }),
    } : { ...f, parentId: id }));
  };
  /** Choosing what it counts for fills in that due date, and the type if there is none yet. */
  const pickClass = (choice: ClassChoice) => {
    const fill = choice.countsFor !== form.countsFor ? fillFrom(snap, choice.countsFor, today) : {};
    setForm((f) => ({ ...f, classId: choice.classId, countsFor: choice.countsFor, dueDate: fill.dueDate ?? f.dueDate, typeId: f.typeId || (fill.typeId ?? "") }));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(createTask, {
      title: form.title,
      startDate: form.startDate || undefined,
      dueDate: form.dueDate,
      dueTime: (parseTimeText(form.dueTime) ?? form.dueTime) || undefined, // an impossible time is passed on, and the command explains it
      estimateMinutes: form.estimate.trim() === "" ? NaN : Number(form.estimate),
      preferredSessionMinutes: form.preferred.trim() === "" ? undefined : Number(form.preferred),
      categoryIds: form.categoryIds,
      tagIds: form.tagIds,
      typeId: form.typeId || undefined,
      parentId: form.parentId || undefined,
      projectId: form.projectId || undefined,
      link: linkFrom(form),
      notes: form.notes,
    });
    if (r.ok) {
      onCreated?.();
      return onClose();
    }
    setErrors(r.fields ?? {});
    setGeneral(r.fields ? undefined : r.error);
  };

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <Field label="Title" id="nt-title" error={errors.title}>
        {(p) => <input {...p} value={form.title} onChange={(e) => set("title", e.target.value)} autoFocus />}
      </Field>
      <ClassFields idBase="nt" snap={snap} value={form} parent={parent} errors={errors} onChange={pickClass} />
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
        <Field label="Start date (optional)" id="nt-start" error={errors.startDate}>
          {(p) => (
            <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.startDate} onChange={(v) => set("startDate", v)} today={today} weekStart={snap.settings.weekStart}
              placeholder="Day it's added" clearable />
          )}
        </Field>
        <Field label="Task type (optional)" id="nt-type" error={errors.typeId}>
          {(p) => (
            <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.typeId} onChange={(v) => set("typeId", v)} onCreate={creator(createTaskType)}
              placeholder="Essay, Lab report…" options={[{ value: "", label: "None" }, ...snap.taskTypes.map((t) => ({ value: t.id, label: t.name }))]} />
          )}
        </Field>
      </div>
      <div className={formStyles.row}>
        <Field label="Estimate (minutes)" id="nt-est" error={errors.estimateMinutes}>
          {(p) => <input {...p} inputMode="numeric" value={form.estimate} onChange={(e) => set("estimate", e.target.value)} />}
        </Field>
        <Field label="Session length (optional)" id="nt-pref" error={errors.preferredSessionMinutes}>
          {(p) => <input {...p} inputMode="numeric" placeholder="One session" value={form.preferred} onChange={(e) => set("preferred", e.target.value)} />}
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
      <div className={projects.length > 1 ? formStyles.row : undefined}>
        <Field label="Parent task (optional)" id="nt-parent" error={errors.parentId}>
          {(p) => (
            <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.parentId} onChange={pickParent} options={parentChoices(snap)} />
          )}
        </Field>
        {projects.length > 1 && (
          <Field label="Project (optional)" id="nt-project" error={errors.projectId}>
            {(p) => (
              <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.projectId} onChange={(v) => set("projectId", v)} options={projects} />
            )}
          </Field>
        )}
      </div>
      <LabelFields idBase="nt" snap={snap} value={form} onChange={set} errors={errors} tagExample="Reading, Group work…" onError={setGeneral} />
      <Field label="Notes (optional)" id="nt-notes">
        {(p) => <textarea {...p} rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}
      </Field>
      {general && <FieldError>{general}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon="plus">Create task</Button>
      </div>
    </form>
  );
}
