"use client";
import { useState, type FormEvent } from "react";
import { addTaskSessions } from "@/core/commands/tasks";
import { isDropped, sessionsOf } from "@/core/derive";
import type { ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import type { useDispatch } from "@/store/react";
import { byDue } from "@/features/tasks/view";
import { shortDate } from "@/ui/format";
import { Button, Dialog, Field, formStyles } from "@/ui/parts";
import { Select } from "@/ui/pickers";

interface Props {
  /** null = closed; "" = open with no task chosen; an id = open for that task. */
  taskId: ID | "" | null;
  snap: Snapshot;
  /** Sends the command: to the draft while one is open, else to the real plan. */
  change: ReturnType<typeof useDispatch>;
  onClose: () => void;
  onAdded: (message: string) => void;
}

/** Adds one or more waiting sessions of the same length to an open task. Its estimate grows with them. */
export default function NewSessionDialog({ taskId, snap, change, onClose, onAdded }: Props) {
  return (
    <Dialog open={taskId !== null} title="New sessions" onClose={onClose}>
      {taskId !== null && <Form key={taskId} initial={taskId} snap={snap} change={change} onClose={onClose} onAdded={onAdded} />}
    </Dialog>
  );
}

function Form({ initial, snap, change, onClose, onAdded }: Omit<Props, "taskId"> & { initial: ID | "" }) {
  const open = snap.tasks.filter((t) => !t.closed).sort(byDue);
  const [taskId, setTaskId] = useState<ID | "">(initial);
  const task = open.find((t) => t.id === taskId);
  const [minutes, setMinutes] = useState(String(task?.preferredSessionMinutes ?? 30));
  const [count, setCount] = useState("1");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const pick = (id: string) => {
    setTaskId(id);
    const t = open.find((x) => x.id === id);
    if (t?.preferredSessionMinutes) setMinutes(String(t.preferredSessionMinutes));
    setErrors({});
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!task) return setErrors({ task: "Choose a task." });
    const r = await change(addTaskSessions, { taskId: task.id, minutes: Number(minutes), count: Number(count) });
    if (!r.ok) return setErrors(r.fields ?? { task: r.error });
    // A new waiting session is numbered after all of the task's others.
    const n = sessionsOf(task.id, snap.sessions).filter((s) => !isDropped(s)).length + 1;
    onAdded(Number(count) === 1 ? `Added session ${n} (${minutes} min) to ${task.title}. It's in Unscheduled.` : `Added ${Number(count)} sessions of ${minutes} min to ${task.title}. They're in Unscheduled.`);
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
      <div className={formStyles.row}>
        <Field label="How many" id="ns-count" error={errors.count}>
          {(p) => <input {...p} inputMode="numeric" value={count} onChange={(e) => { setCount(e.target.value); setErrors({}); }} />}
        </Field>
        <Field label="Minutes each" id="ns-min" error={errors.minutes}>
          {(p) => <input {...p} inputMode="numeric" value={minutes} onChange={(e) => { setMinutes(e.target.value); setErrors({}); }} />}
        </Field>
      </div>
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" icon="plus">{Number(count) > 1 ? "Add sessions" : "Add session"}</Button>
      </div>
    </form>
  );
}
