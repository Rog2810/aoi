"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";
import { LEAVING, useExit } from "./useExit";
import s from "./shell.module.css";

interface Props {
  tone: "late" | "today";
  icon: IconName;
  label: string;
  /** "overdue" or "due today", for screen readers. */
  words: string;
  tasks: number;
  reminders: number;
}

/**
 * A quiet top-bar tag with the total of tasks and reminders that need attention (only its icon and number take the
 * signal's colour). Pressing it opens a small box with the total split in two: Tasks (opens the Tasks page) and
 * Reminders (opens Home at the Reminders widget). The box closes on Esc, an outside press, or moving to another page.
 * Nothing shows when the total is 0.
 */
export default function AttentionTag({ tone, icon, label, words, tasks, reminders }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const path = usePathname();
  const id = useId();
  const shown = useExit(open);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const total = tasks + reminders;
  if (total === 0) return null;
  const cls = `${s.tag} ${tone === "late" ? s.late : s.due}`;
  const rows = [
    { key: "tasks", n: tasks, name: tasks === 1 ? "Task" : "Tasks", href: "/tasks" },
    { key: "reminders", n: reminders, name: reminders === 1 ? "Reminder" : "Reminders", href: "/#reminders" },
  ];

  return (
    <span className={s.attention} ref={box}>
      <button type="button" className={cls} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        aria-label={`${total} ${words}: ${tasks} ${tasks === 1 ? "task" : "tasks"}, ${reminders} ${reminders === 1 ? "reminder" : "reminders"}. Show the breakdown.`}>
        <Icon name={icon} size={16} />
        <b>{total}</b>
        <small>{label}</small>
      </button>
      {shown.mounted && (
        <span className={`${s.breakdown} ${shown.leaving ? LEAVING : ""}`} id={id}>
          {rows.map((r) => (
            <Link key={r.key} href={r.href} className={`${cls} ${r.n === 0 ? s.zero : ""}`} onClick={() => setOpen(false)} aria-label={`${r.n} ${r.name.toLowerCase()} ${words}. Open ${r.key === "tasks" ? "Tasks" : "Home reminders"}.`}>
              <Icon name={icon} size={16} />
              <b>{r.n}</b>
              <small>{r.name}</small>
              <Icon name="right" size={14} />
            </Link>
          ))}
        </span>
      )}
    </span>
  );
}
