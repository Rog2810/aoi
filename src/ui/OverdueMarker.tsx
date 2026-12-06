"use client";
import Link from "next/link";
import type { Task } from "@/core/model";
import { Icon } from "./icons";
import s from "./shell.module.css";

/**
 * The top bar's one quiet signal: how many tasks are past their due date. With one, it opens that task;
 * with more, the Tasks page. Nothing shows when nothing is late. Reminders live only in their widget.
 */
export default function OverdueMarker({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) return null;
  const one = tasks.length === 1;
  return (
    <Link
      href={one ? `/tasks?task=${tasks[0].id}` : "/tasks"}
      className={s.overdue}
      aria-label={one ? `1 overdue task: ${tasks[0].title}. Open it.` : `${tasks.length} overdue tasks. Open Tasks.`}
    >
      <Icon name="alert" size={16} />
      <b>{tasks.length}</b>
      <small>overdue</small>
    </Link>
  );
}
