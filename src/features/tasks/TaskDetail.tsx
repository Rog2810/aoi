"use client";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { addTaskSessions } from "@/core/commands/tasks";
import { estimateMinutes, plannedTotal, sessionsOf, spentMinutes } from "@/core/derive";
import type { DateKey, ID, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import TaskClass from "@/features/classes/TaskClass";
import { classUrl } from "@/features/classes/view";
import { useDispatch } from "@/store/react";
import { categoryColor, namesOf } from "@/ui/categories";
import { daysLeft, duration, longDate, shortDate, timeOf } from "@/ui/format";
import { Button, CatMark, Divider, Field, FieldError, Label, RemainingBadge, SidePanel, type Say } from "@/ui/parts";
import { SessionMark, SessionMarksFigure, toMarks } from "@/ui/SessionMarks";
import { useResolvedLook } from "@/ui/themes/useLook";
import EditTaskDialog from "./EditTaskDialog";
import { useDeleteSession } from "./useDeleteSession";
import type { TaskActions } from "./useTaskActions";
import { sessionCount, sessionItems } from "./view";
import s from "./tasks.module.css";

const STATE_WORDS = { done: "done", started: "started", scheduled: "scheduled", missed: "missed", waiting: "not scheduled", dropped: "dropped" } as const;

interface Props {
  task: Task;
  snap: Snapshot;
  today: DateKey;
  onClose: () => void;
  onOpen: (id: string) => void;
  /** From useTaskActions, which also draws the questions they ask. */
  actions: TaskActions;
  onNotice: Say;
  /** Opens the task's class, or the assignment it counts for. Goes to the Classes page unless that page says otherwise. */
  onOpenClass?: (classId: ID, assignmentId?: ID) => void;
}

/** Everything about one task, in the side panel. */
export default function TaskDetail({ task, snap, today, onClose, onOpen, actions, onNotice, onOpenClass }: Props) {
  const dispatch = useDispatch();
  const router = useRouter();
  const onTasksPage = usePathname() === "/tasks";
  const [count, setCount] = useState("1");
  const [minutes, setMinutes] = useState(String(task.preferredSessionMinutes ?? 30));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { remove: removeSession, dialog: sessionDialog } = useDeleteSession(snap, onNotice);
  const [editing, setEditing] = useState(false);

  const own = sessionsOf(task.id, snap.sessions);
  const items = sessionItems(snap, task.id, today);
  const progress = sessionCount(own);
  const { theme } = useResolvedLook(snap.settings);
  const left = daysLeft(task.dueDate, today);
  const parent = snap.tasks.find((t) => t.id === task.parentId);
  const project = snap.projects.find((p) => p.id === task.projectId);
  const subtasks = snap.tasks.filter((t) => t.parentId === task.id);
  const badge = task.closed
    ? { label: task.closed.kind === "completed" ? "Completed" : "Cancelled", value: `${shortDate(task.closed.day)}, ${timeOf(task.closed.at)}` }
    : left.late
      ? { label: "Overdue", value: String(left.n), late: true }
      : left.n === 0
        ? { label: "Due", value: "Today" }
        : { label: "Remaining", value: String(left.n) };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await dispatch(addTaskSessions, { taskId: task.id, minutes: Number(minutes), count: Number(count) });
    if (!r.ok) return setErrors(r.fields ?? { minutes: r.error });
    setErrors({});
    setCount("1");
  };

  return (
    <SidePanel title={task.title} onClose={onClose}>
      <div className={s.sub}>
        <RemainingBadge {...badge} />
        <span className={s.metaLine}>Due {longDate(task.dueDate)}{task.dueTime ? `, ${task.dueTime}` : ""}</span>
      </div>
      {parent && (
        <div className={s.parentRow}>
          <span className={s.metaLine}>Subtask of</span>
          <Button size="small" className={s.parentBtn} onClick={() => onOpen(parent.id)} aria-label={`Subtask of ${parent.title}. Open the parent task.`}>
            <CatMark color={categoryColor(parent.categoryIds, snap.categories)} />
            <span>{parent.title}</span>
          </Button>
        </div>
      )}
      {project && <span className={s.metaLine}>Project: {project.title}</span>}
      {task.notes && <p className={s.notes}>{task.notes}</p>}
      <TaskClass task={task} snap={snap} onOpen={onOpenClass ?? ((classId, assignmentId) => router.push(classUrl(classId, assignmentId)))} />

      <Divider label="Sessions" right={<Label>{progress.done} / {progress.total}</Label>} />
      {items.length ? (
        <>
        <div className={s.figure}><SessionMarksFigure items={toMarks(items)} taskId={task.id} /></div>
        <ul className={s.sessions}>
          {items.map((i) => (
            <li key={i.id}>
              {theme.listMarks ? <SessionMark state={i.state} /> : <span className={s.seg} data-state={i.state} aria-hidden="true" />}
              <span className={s.sn}>Session {i.number}<span className="sr-only">, {STATE_WORDS[i.state]}</span></span>
              <span className={s.sw}>{i.when}</span>
              {!task.closed && <Button size="small" icon="close" className={s.drop} aria-label={`Delete session ${i.number}`} title="Delete" onClick={() => removeSession(i.id)} />}
            </li>
          ))}
        </ul>
        </>
      ) : (
        <p className={s.metaLine}>No sessions.</p>
      )}
      {!task.closed && (
        <form className={s.addSession} onSubmit={add} noValidate>
          <Field label="Add sessions" id={`add-n-${task.id}`}>
            {(p) => <input {...p} inputMode="numeric" aria-invalid={Boolean(errors.count)} aria-describedby={`add-err-${task.id}`} value={count} onChange={(e) => { setCount(e.target.value); setErrors({}); }} />}
          </Field>
          <Field label="Minutes each" id={`add-${task.id}`}>
            {(p) => <input {...p} inputMode="numeric" aria-invalid={Boolean(errors.minutes)} aria-describedby={`add-err-${task.id}`} value={minutes} onChange={(e) => { setMinutes(e.target.value); setErrors({}); }} />}
          </Field>
          <Button type="submit" icon="plus">Add</Button>
          {/* Under both boxes: they are too narrow for a message each. */}
          {(errors.count || errors.minutes) && <FieldError id={`add-err-${task.id}`}>{errors.count ?? errors.minutes}</FieldError>}
        </form>
      )}

      <Divider label="Details" />
      <dl className={s.kv}>
        {task.startDate && <><dt>Start date</dt><dd>{longDate(task.startDate)}</dd></>}
        {task.closed && <><dt>{task.closed.kind === "completed" ? "Completed" : "Cancelled"}</dt><dd>{longDate(task.closed.day)}, {timeOf(task.closed.at)}</dd></>}
        {task.closed ? <><dt>Planned</dt><dd>{duration(plannedTotal(own))}</dd></> : <><dt>Estimate</dt><dd>{duration(estimateMinutes(own))}</dd></>}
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
        {/* On the Tasks page this spot holds Edit; elsewhere it takes you to the task there. */}
        {onTasksPage ? <Button onClick={() => setEditing(true)}>Edit</Button> : <Button icon="tasks" onClick={() => router.push(`/tasks?task=${task.id}`)}>Open in Tasks</Button>}
        <Button variant="primary" icon={task.closed ? "undo" : "check"} onClick={() => actions.toggle(task)}>
          {task.closed ? "Reopen task" : "Complete task"}
        </Button>
        {!task.closed && <Button onClick={() => actions.cancel(task)}>Cancel task</Button>}
        <Button variant="danger" onClick={() => actions.remove(task)}>Delete</Button>
      </div>
      <EditTaskDialog task={task} open={editing} onClose={() => setEditing(false)} snap={snap} today={today} />
      {sessionDialog}
    </SidePanel>
  );
}
