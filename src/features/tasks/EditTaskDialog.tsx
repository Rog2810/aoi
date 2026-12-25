"use client";
import { useState, type FormEvent } from "react";
import { createTaskType } from "@/core/commands/labels";
import { updateTask } from "@/core/commands/tasks";
import { estimateMinutes, sessionsFor } from "@/core/derive";
import { replan } from "@/core/estimate";
import type { DateKey, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import ClassFields from "@/features/classes/ClassFields";
import { choiceOf, linkFrom } from "@/features/classes/view";
import { useDispatch } from "@/store/react";
import { duration } from "@/ui/format";
import { LabelFields, useLabelCreator } from "@/ui/LabelFields";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, Select, TimeInput } from "@/ui/pickers";
import { parseTimeText } from "@/ui/timeText";
import { lengthsText, parentChoices, projectChoices } from "./view";
import s from "./tasks.module.css";

interface Props { task: Task; open: boolean; onClose: () => void; snap: Snapshot; today: DateKey }

/**
 * Edit everything about a task. Checks happen in the updateTask command. New categories, tags and types can be
 * created here by typing, as in the New task form.
 */
export default function EditTaskDialog({ task, open, onClose, snap, today }: Props) {
  return (
    <Dialog open={open} title="Edit task" onClose={onClose}>
      {open && <EditForm key={task.id} task={task} onClose={onClose} snap={snap} today={today} />}
    </Dialog>
  );
}

const numberOf = (text: string) => (text.trim() === "" ? undefined : Number(text));

function EditForm({ task, onClose, snap, today }: Omit<Props, "open">) {
  const dispatch = useDispatch();
  const current = estimateMinutes(sessionsFor(snap, task.id));
  const [form, setForm] = useState({
    title: task.title, startDate: task.startDate ?? "", dueDate: task.dueDate, dueTime: task.dueTime ?? "", typeId: task.typeId ?? "", estimate: String(current), preferred: String(task.preferredSessionMinutes ?? ""),
    parentId: task.parentId ?? "", projectId: task.projectId ?? "", categoryIds: task.categoryIds, tagIds: task.tagIds, notes: task.notes ?? "",
    ...choiceOf(task),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  // A closed task's sessions are history, so its estimate and session length aren't offered.
  const open = !task.closed;
  const hasSubtasks = snap.tasks.some((t) => t.parentId === task.id);
  const projects = projectChoices(snap, task);
  const estimate = numberOf(form.estimate) ?? NaN;
  const preferred = numberOf(form.preferred);

  const creator = useLabelCreator(setGeneral);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(updateTask, {
      taskId: task.id,
      title: form.title,
      startDate: form.startDate || undefined,
      dueDate: form.dueDate,
      dueTime: (parseTimeText(form.dueTime) ?? form.dueTime) || undefined,
      typeId: form.typeId || undefined,
      estimateMinutes: open ? estimate : undefined,
      preferredSessionMinutes: preferred,
      parentId: form.parentId || undefined,
      projectId: form.projectId || undefined,
      link: linkFrom(form),
      categoryIds: form.categoryIds,
      tagIds: form.tagIds,
      notes: form.notes,
    });
    if (r.ok) return onClose();
    setErrors(r.fields ?? {});
    setGeneral(r.fields ? undefined : r.error);
  };

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <Field label="Title" id="et-title" error={errors.title}>
        {(p) => <input {...p} value={form.title} onChange={(e) => set("title", e.target.value)} autoFocus />}
      </Field>
      <ClassFields idBase="et" snap={snap} value={form} parent={snap.tasks.find((t) => t.id === form.parentId)} errors={errors} onChange={(choice) => setForm((f) => ({ ...f, classId: choice.classId, countsFor: choice.countsFor }))} />
      <div className={formStyles.row}>
        <Field label="Due date" id="et-due" error={errors.dueDate}>
          {(p) => <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.dueDate} onChange={(v) => set("dueDate", v)} today={today} weekStart={snap.settings.weekStart} />}
        </Field>
        <Field label="Due time (optional)" id="et-time" error={errors.dueTime}>
          {(p) => (
            <TimeInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.dueTime} onChange={(v) => set("dueTime", v)}
              onValidate={(message) => setErrors((x) => ({ ...x, dueTime: message ?? "" }))} />
          )}
        </Field>
      </div>
      <div className={formStyles.row}>
        <Field label="Start date (optional)" id="et-start" error={errors.startDate}>
          {(p) => (
            <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.startDate} onChange={(v) => set("startDate", v)} today={today} weekStart={snap.settings.weekStart}
              placeholder="Day it was added" clearable />
          )}
        </Field>
        <Field label="Task type (optional)" id="et-type" error={errors.typeId}>
          {(p) => (
            <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.typeId} onChange={(v) => set("typeId", v)} onCreate={creator(createTaskType)}
              placeholder="Essay, Lab report…" options={[{ value: "", label: "None" }, ...snap.taskTypes.map((t) => ({ value: t.id, label: t.name }))]} />
          )}
        </Field>
      </div>
      {open && (
        <>
          <div className={formStyles.row}>
            <Field label="Estimate (minutes)" id="et-est" error={errors.estimateMinutes}>
              {(p) => <input {...p} inputMode="numeric" value={form.estimate} onChange={(e) => set("estimate", e.target.value)} />}
            </Field>
            <Field label="Session length (optional)" id="et-pref" error={errors.preferredSessionMinutes}>
              {(p) => <input {...p} inputMode="numeric" placeholder="One session" value={form.preferred} onChange={(e) => set("preferred", e.target.value)} />}
            </Field>
          </div>
          <PlanPreview snap={snap} task={task} current={current} estimate={estimate} preferred={preferred} />
        </>
      )}
      {(!hasSubtasks || projects.length > 1) && (
        <div className={!hasSubtasks && projects.length > 1 ? formStyles.row : undefined}>
          {/* A task that has subtasks can't become one itself. */}
          {!hasSubtasks && (
            <Field label="Parent task (optional)" id="et-parent" error={errors.parentId}>
              {(p) => <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.parentId} onChange={(v) => set("parentId", v)} options={parentChoices(snap, task)} />}
            </Field>
          )}
          {projects.length > 1 && (
            <Field label="Project (optional)" id="et-project" error={errors.projectId}>
              {(p) => <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.projectId} onChange={(v) => set("projectId", v)} options={projects} />}
            </Field>
          )}
        </div>
      )}
      <LabelFields idBase="et" snap={snap} value={form} onChange={set} errors={errors} tagExample="Reading, Group work…" onError={setGeneral} />
      <Field label="Notes (optional)" id="et-notes">
        {(p) => <textarea {...p} rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}
      </Field>
      {general && <FieldError>{general}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon="check">Save changes</Button>
      </div>
    </form>
  );
}

/** What saving would do to the task's sessions, once the estimate or session length is changed to something valid. */
function PlanPreview({ snap, task, current, estimate, preferred }: { snap: Snapshot; task: Task; current: number; estimate: number; preferred?: number }) {
  const valid = (n: number) => Number.isInteger(n) && n > 0;
  if ((estimate === current && preferred === task.preferredSessionMinutes) || !valid(estimate) || (preferred !== undefined && !valid(preferred))) return null;
  const plan = replan(snap, task, estimate, preferred);
  return (
    <p className={s.suggest} role="status">
      <span>
        {!plan.ok ? plan.error : plan.lengths.length ? <>Unscheduled sessions become <strong>{lengthsText(plan.lengths)}</strong>.</> : "No unscheduled sessions will be left."}
        {plan.ok && plan.fixed > 0 && <span className={s.suggestNote}> The {duration(plan.fixed)} already finished, started or on the timebox stays as it is.</span>}
      </span>
    </p>
  );
}
