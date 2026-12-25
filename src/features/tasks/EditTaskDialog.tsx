"use client";
import { useState, type FormEvent } from "react";
import { createTaskType } from "@/core/commands/labels";
import { updateTask } from "@/core/commands/tasks";
import type { DateKey, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { LabelFields, useLabelCreator } from "@/ui/LabelFields";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, Select, TimeInput } from "@/ui/pickers";
import { parseTimeText } from "@/ui/timeText";

interface Props { task: Task; open: boolean; onClose: () => void; snap: Snapshot; today: DateKey }

/**
 * Edit a task's name, due date and time, type, categories and tags. Checks happen in the updateTask command.
 * New categories, tags and types can be created here by typing, as in the New task form.
 */
export default function EditTaskDialog({ task, open, onClose, snap, today }: Props) {
  return (
    <Dialog open={open} title="Edit task" onClose={onClose}>
      {open && <EditForm key={task.id} task={task} onClose={onClose} snap={snap} today={today} />}
    </Dialog>
  );
}

function EditForm({ task, onClose, snap, today }: Omit<Props, "open">) {
  const dispatch = useDispatch();
  const [form, setForm] = useState({
    title: task.title, dueDate: task.dueDate, dueTime: task.dueTime ?? "", typeId: task.typeId ?? "", categoryIds: task.categoryIds, tagIds: task.tagIds,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string>();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const creator = useLabelCreator(setGeneral);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(updateTask, {
      taskId: task.id,
      title: form.title,
      dueDate: form.dueDate,
      dueTime: (parseTimeText(form.dueTime) ?? form.dueTime) || undefined,
      typeId: form.typeId || undefined,
      categoryIds: form.categoryIds,
      tagIds: form.tagIds,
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
      <Field label="Task type (optional)" id="et-type" error={errors.typeId}>
        {(p) => (
          <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={form.typeId} onChange={(v) => set("typeId", v)} onCreate={creator(createTaskType)}
            placeholder="Essay, Lab report…" options={[{ value: "", label: "None" }, ...snap.taskTypes.map((t) => ({ value: t.id, label: t.name }))]} />
        )}
      </Field>
      <LabelFields idBase="et" snap={snap} value={form} onChange={set} errors={errors} tagExample="Reading, Group work…" onError={setGeneral} />
      {general && <FieldError>{general}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon="check">Save changes</Button>
      </div>
    </form>
  );
}
