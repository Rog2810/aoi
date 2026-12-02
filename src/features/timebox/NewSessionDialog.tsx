"use client";
import { useState, type FormEvent } from "react";
import { addTaskSession } from "@/core/commands/tasks";
import { isDropped, sessionsOf } from "@/core/derive";
import type { ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { byDue } from "@/features/tasks/view";
import { shortDate } from "@/ui/format";
import { Button, Dialog, Field, formStyles } from "@/ui/parts";
import { Select } from "@/ui/pickers";

interface Props {
  /** null = closed; "" = open with no task chosen; an id = open for that task. */
  taskId: ID | "" | null;
  snap: Snapshot;
  onClose: () => void;
  onAdded: (message: string) => void;
}

/** Adds one more waiting session to an open task. Its estimate grows with it (estimates are the sum of sessions). */
export default function NewSessionDialog({ taskId, snap, onClose, onAdded }: Props) {
  return (
    <Dialog open={taskId !== null} title="New session" onClose={onClose}>
      {taskId !== null && <Form key={taskId} initial={taskId} snap={snap} onClose={onClose} onAdded={onAdded} />}
    </Dialog>
  );
}

function Form({ initial, snap, onClose, onAdded }: { initial: ID | ""; snap: Snapshot; onClose: () => void; onAdded: (message: string) => void }) {
  const dispatch = useDispatch();
  const open = snap.tasks.filter((t) => !t.closed).sort(byDue);
  const [taskId, setTaskId] = useState<ID | "">(initial);
  const task = open.find((t) => t.id === taskId);
  const [minutes, setMinutes] = useState(String(task?.preferredSessionMinutes ?? 30));
  const [errors, setErrors] = useState<{ task?: string; minutes?: string }>({});

  const pick = (id: string) => {
    setTaskId(id);
    const t = open.find((x) => x.id === id);
    if (t?.preferredSessionMinutes) setMinutes(String(t.preferredSessionMinutes));
    setErrors({});
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!task) return setErrors({ task: "Choose a task." });
    const r = await dispatch(addTaskSession, { taskId: task.id, minutes: Number(minutes) });
    if (!r.ok) return setErrors({ minutes: r.fields?.minutes ?? r.error });
    // A new waiting session is numbered after all of the task's others.
    const n = sessionsOf(task.id, snap.sessions).filter((s) => !isDropped(s)).length + 1;
    onAdded(`Added session ${n} (${minutes} min) to ${task.title}. It's in Unscheduled.`);
    onClose();
  };
  const twins = (title: string) => open.filter((t) => t.title.toLowerCase() === title.toLowerCase()).length > 1;

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <Field label="Task" id="ns-task" error={errors.task}>
        {(p) => (
          <Select id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={taskId} onChange={pick} placeholder="Type to find a task"
            options={open.map((t) => ({ value: t.id, label: twins(t.title) ? `${t.title} (due ${shortDate(t.dueDate)})` : t.title, hint: `Due ${shortDate(t.dueDate)}` }))} />
        )}
      </Field>
      <Field label="Length (minutes)" id="ns-min" error={errors.minutes}>
        {(p) => <input {...p} inputMode="numeric" value={minutes} onChange={(e) => { setMinutes(e.target.value); setErrors({}); }} />}
      </Field>
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon="plus">Add session</Button>
      </div>
    </form>
  );
}
