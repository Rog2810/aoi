"use client";
import { assignmentMinutes, assignmentTasks, linkOf, usualMinutes } from "@/core/classWork";
import { gradebooks, isWaitingForGrade, percentOf } from "@/core/grades";
import type { ID, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { Button, Divider } from "@/ui/parts";
import { ClassMark, Compare } from "./bits";
import { decimal, findAssignment } from "./view";
import s from "./classes.module.css";

/** The class part of a task's side panel: its class, what it counts for, and the grade that came of it. Nothing for a task without a class. */
export default function TaskClass({ task, snap, onOpen }: { task: Task; snap: Snapshot; onOpen: (classId: ID, assignmentId?: ID) => void }) {
  const link = linkOf(task, snap.tasks.find((t) => t.id === task.parentId));
  const book = gradebooks(snap).find((b) => b.id === link.classId);
  if (!book || !snap.settings.showClasses) return null;
  const a = link.assignmentId ? findAssignment(snap, link.assignmentId)?.assignment : undefined;
  const percent = a ? percentOf(a) : null;
  const minutes = a ? assignmentMinutes(snap, a.id) : 0;
  const usual = a && task.closed && task.typeId && minutes > 0 ? usualMinutes(snap, task.typeId, a.id) : null;
  const typeName = snap.taskTypes.find((t) => t.id === task.typeId)?.name;
  return (
    <>
      <Divider label="Class" />
      <dl className={s.kv}>
        <dt>Class</dt>
        <dd><Button size="small" className={s.linkBtn} onClick={() => onOpen(book.id)}><ClassMark color={book.color} /><span>{book.name}</span></Button></dd>
        <dt>Counts for</dt>
        <dd>{a ? <Button size="small" className={s.linkBtn} onClick={() => onOpen(book.id, a.id)}><span>{a.title}</span></Button> : "Not graded"}</dd>
        {a && (
          <>
            <dt>Grade</dt>
            <dd>
              {percent !== null ? <b className={s.taskGrade}>{decimal(percent)}%</b>
                : a.excused ? "Excused"
                : isWaitingForGrade(a) ? <Button size="small" icon="edit" onClick={() => onOpen(book.id, a.id)}>Add grade</Button>
                : "Not yet"}
            </dd>
          </>
        )}
      </dl>
      {a && usual && typeName && <Compare minutes={minutes} usual={usual} typeName={typeName} tasks={assignmentTasks(snap, a.id).length} />}
    </>
  );
}
