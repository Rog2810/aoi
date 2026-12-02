"use client";
import { useState, type FormEvent } from "react";
import { addTaskSession } from "@/core/commands/tasks";
import { estimateMinutes, sessionsOf, spentMinutes } from "@/core/derive";
import type { DateKey, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { categoryColor, namesOf } from "@/ui/categories";
import { daysLeft, duration, longDate } from "@/ui/format";
import { Button, CatMark, Divider, Field, Label, RemainingBadge, SidePanel } from "@/ui/parts";
import { sessionCount, sessionItems } from "./view";
import s from "./tasks.module.css";

const STATE_WORDS = { done: "done", started: "started", scheduled: "scheduled", missed: "missed", waiting: "not scheduled", dropped: "dropped" } as const;

interface Props {
  task: Task;
  snap: Snapshot;
  today: DateKey;
  onClose: () => void;
  onOpen: (id: string) => void;
  onToggle: (task: Task) => void;
}

/** Everything about one task, in the side panel. */
export default function TaskDetail({ task, snap, today, onClose, onOpen, onToggle }: Props) {
  const dispatch = useDispatch();
  const [minutes, setMinutes] = useState(String(task.preferredSessionMinutes ?? 30));
  const [error, setError] = useState<string>();

  const own = sessionsOf(task.id, snap.sessions);
  const items = sessionItems(snap, task.id, today);
  const count = sessionCount(own);
  const left = daysLeft(task.dueDate, today);
  const parent = snap.tasks.find((t) => t.id === task.parentId);
  const project = snap.projects.find((p) => p.id === task.projectId);
  const subtasks = snap.tasks.filter((t) => t.parentId === task.id);
  const badge = task.closed
    ? { label: task.closed.kind === "completed" ? "Completed" : "Cancelled", value: longDate(task.closed.day) }
    : left.late
      ? { label: "Overdue", value: String(left.n), late: true }
      : left.n === 0
        ? { label: "Due", value: "Today" }
        : { label: "Remaining", value: String(left.n) };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(addTaskSession, { taskId: task.id, minutes: Number(minutes) });
    setError(r.ok ? undefined : r.error);
  };

  return (
    <SidePanel title={task.title} onClose={onClose}>
      <div className={s.sub}>
        <RemainingBadge {...badge} />
        <span className={s.metaLine}>Due {longDate(task.dueDate)}{task.dueTime ? `, ${task.dueTime}` : ""}</span>
      </div>
      {parent && (
        <span className={s.metaLine}>
          Subtask of <button className={s.linkish} onClick={() => onOpen(parent.id)}>{parent.title}</button>
        </span>
      )}
      {project && <span className={s.metaLine}>Project: {project.title}</span>}
      {task.notes && <p className={s.notes}>{task.notes}</p>}

      <Divider label="Sessions" right={<Label>{count.done} / {count.total}</Label>} />
      {items.length ? (
        <ul className={s.sessions}>
          {items.map((i) => (
            <li key={i.id}>
              <span className={s.seg} data-state={i.state} aria-hidden="true" />
              <span className={s.sn}>Session {i.number}<span className="sr-only">, {STATE_WORDS[i.state]}</span></span>
              <span className={s.sw}>{i.when}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={s.metaLine}>No sessions.</p>
      )}
      {!task.closed && (
        <form className={s.addSession} onSubmit={add} noValidate>
          <Field label="Add a session (minutes)" id={`add-${task.id}`} error={error}>
            {(p) => <input {...p} inputMode="numeric" value={minutes} onChange={(e) => { setMinutes(e.target.value); setError(undefined); }} />}
          </Field>
          <Button type="submit" icon="plus">Add</Button>
        </form>
      )}

      <Divider label="Details" />
      <dl className={s.kv}>
        <dt>Estimate</dt><dd>{duration(estimateMinutes(own))}</dd>
        <dt>Worked</dt><dd>{duration(spentMinutes(own))}</dd>
        <dt>Type</dt><dd>{snap.taskTypes.find((t) => t.id === task.typeId)?.name ?? "None"}</dd>
        <dt>Category</dt><dd>{namesOf(task.categoryIds, snap.categories) ? <><CatMark color={categoryColor(task.categoryIds, snap.categories)} /> {namesOf(task.categoryIds, snap.categories)}</> : "None"}</dd>
        <dt>Tags</dt><dd>{namesOf(task.tagIds, snap.tags) || "None"}</dd>
      </dl>

      {subtasks.length > 0 && (
        <>
          <Divider label="Subtasks" />
          <ul className={s.subtasks}>
            {subtasks.map((t) => (
              <li key={t.id}>
                <button onClick={() => onOpen(t.id)}>
                  <CatMark color={categoryColor(t.categoryIds, snap.categories)} />
                  <span className={t.closed ? s.doneSub : undefined}>{t.title}</span>
                  {t.closed && <span className="sr-only">, {t.closed.kind}</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className={s.panelActions}>
        <Button variant="primary" icon={task.closed ? "undo" : "check"} onClick={() => onToggle(task)}>
          {task.closed ? "Reopen task" : "Complete task"}
        </Button>
      </div>
    </SidePanel>
  );
}
