"use client";
import type { DateKey, Session, Task } from "@/core/model";
import { daysLeft, longDate, shortDate, timeOf } from "@/ui/format";
import { Icon } from "@/ui/icons";
import { CatMark } from "@/ui/parts";
import { SessionMarksRow, type MarkItem } from "@/ui/SessionMarks";
import { sessionCount, startsText } from "./view";
import s from "./tasks.module.css";

interface Props {
  task: Task;
  own: Session[];
  parent?: Task;
  /** CSS colour of the task's first category. */
  color: string;
  today: DateKey;
  selected: boolean;
  onOpen: () => void;
  onToggle: () => void;
  /** Called with true while the pointer is over the row (Home lights the task up on its calendar). */
  onHover?: (on: boolean) => void;
  /** The task's sessions as marks, drawn beside the due date (Home's agenda). */
  marks?: MarkItem[];
}

/** One task on the board. A completed or cancelled row fades and its title is struck through; its check becomes an Undo button. */
export default function TaskRow({ task, own, parent, color, today, selected, onOpen, onToggle, onHover, marks }: Props) {
  const done = Boolean(task.closed);
  const left = daysLeft(task.dueDate, today);
  const count = sessionCount(own);
  const closed = task.closed;
  // A closed task says when: "Completed 14:32" today, "Completed Dec 4, 14:32" on another day.
  const meta = closed
    ? `${closed.kind === "completed" ? "Completed" : "Cancelled"} ${closed.day === today ? "" : `${shortDate(closed.day)}, `}${timeOf(closed.at)}`
    : `${shortDate(task.dueDate)}${task.dueTime ? ` ${task.dueTime}` : ""} · ${count.total ? `${count.done}/${count.total} sessions` : "no sessions"}`;
  const starts = startsText(task, today);
  const dueWords = left.late ? `${left.n} ${left.n === 1 ? "day" : "days"} overdue` : left.n === 0 ? "due today" : `${left.n} ${left.n === 1 ? "day" : "days"} left`;

  return (
    <li
      className={[s.row, selected && s.selected, done && s.done].filter(Boolean).join(" ")}
      onMouseEnter={onHover && (() => onHover(true))}
      onMouseLeave={onHover && (() => onHover(false))}
    >
      <button className={s.open} onClick={onOpen} aria-label={`${task.title}${closed ? `, ${closed.kind}` : `, due ${longDate(task.dueDate)}, ${dueWords}${starts ? `, starts ${longDate(task.startDate!)}` : ""}`}. Open details.`}>
        <span className={s.title}><CatMark color={color} />{task.title}</span>
        {marks && marks.length > 0 && !done ? (
          <span className={s.metaRow}><span className={s.meta}>{meta}</span><SessionMarksRow items={marks} taskId={task.id} /></span>
        ) : (
          <span className={s.meta}>{meta}</span>
        )}
        {(starts || parent) && <span className={s.meta}>{[starts, parent && `Subtask of ${parent.title}`].filter(Boolean).join(" · ")}</span>}
      </button>
      {!done && (
        <span className={`${s.days} ${left.late ? s.late : ""}`} aria-hidden="true">
          <b>{left.n}</b>
          <small>{left.label}</small>
        </span>
      )}
      <button className={s.check} onClick={onToggle} aria-label={closed ? `Undo ${closed.kind === "completed" ? "completing" : "cancelling"} ${task.title}` : `Complete ${task.title}`} title={done ? "Undo" : undefined}>
        <Icon name={done ? "undo" : "check"} />
      </button>
    </li>
  );
}
