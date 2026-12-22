"use client";
import { useCallback, useDeferredValue, useState } from "react";
import type { DateKey, ID } from "@/core/model";
import EventDetail from "@/features/events/EventDetail";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskToggle } from "@/features/tasks/useTaskToggle";
import { monthTitle, shiftMonth } from "@/features/home/view";
import { nowMinute } from "@/features/timebox/view";
import { useClock, useSnapshot } from "@/store/react";
import { plural } from "@/ui/format";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Toast } from "@/ui/parts";
import BigMonth from "./BigMonth";
import DayPanel from "./DayPanel";
import Legend from "./Legend";
import { monthCounts } from "./view";
import s from "./calendar.module.css";

const GUIDE: GuideStep[] = [
  { target: "calendar-month", title: "The month", body: "Click a day to see it on the right. With the keyboard, the arrow keys move between days and Page Up and Page Down change the month." },
  { target: "calendar-legend", title: "Legend", body: "What the shading, lines and diamonds on each day mean, and which colour belongs to which category." },
  { target: "calendar-day", title: "The chosen day", body: "Its events, the tasks due, and the tasks running through it. Hover a task to light up its days, or click anything for its details. Open in Timebox plans that day." },
];

/** The Calendar page: a large month, with the legend and the chosen day beside it. Fits the window. */
export default function CalendarPage() {
  const snap = useSnapshot();
  const clock = useClock();
  // Null means "today" / "this month", so a page left open overnight moves on with the day.
  const [picked, setPicked] = useState<DateKey | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [hover, setHover] = useState<ID | null>(null);
  // One side panel at a time: opening an event closes the task panel and the other way round.
  const [open, setOpen] = useState<{ kind: "task" | "event"; id: ID } | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "info" | "error" }>();
  const clearNotice = useCallback(() => setNotice(undefined), []);
  const { toggle, dialog } = useTaskToggle(snap, clock?.today, (message) => setNotice(message ? { message, tone: "error" } : undefined));
  usePageGuide(GUIDE);

  const month = shown ?? clock?.today.slice(0, 7) ?? "";
  // Clicking through months quickly updates the title at once; the grid only draws the month you land on.
  const gridMonth = useDeferredValue(month);

  if (!snap || !clock) return <p role="status">Loading…</p>;
  const { today, now } = clock;
  const selected = picked ?? today;
  const counts = monthCounts(snap, month);
  const task = open?.kind === "task" ? snap.tasks.find((t) => t.id === open.id) : undefined;
  const event = open?.kind === "event" ? snap.events.find((e) => e.id === open.id) : undefined;
  const openTask = (id: ID) => setOpen({ kind: "task", id });
  const close = () => setOpen(null);
  const pick = (date: DateKey) => setPicked(date === today ? null : date);
  const thisMonth = today.slice(0, 7);
  const show = (m: string) => setShown(m === thisMonth ? null : m);
  // Counts from the latest value, so no click is lost however fast they come.
  const step = (by: number) => setShown((m) => { const to = shiftMonth(m ?? thisMonth, by); return to === thisMonth ? null : to; });

  return (
    <div className={s.page}>
      <div className={s.toolbar} data-surface="page">
        <h1 className={s.pageTitle}>Calendar</h1>
        <span className={s.count}>{plural(counts.due, "task")} due · {plural(counts.events, "event")} in {monthTitle(month)}</span>
      </div>
      <div className={s.cols}>
        <BigMonth
          snap={snap}
          today={today}
          month={month}
          gridMonth={gridMonth || month}
          selected={selected}
          active={hover ?? (task && !task.closed ? task.id : null)}
          onMonth={show}
          onStep={step}
          onPick={pick}
          onToday={() => { setPicked(null); setShown(null); }}
        />
        <div className={s.side}>
          <Legend snap={snap} />
          <DayPanel snap={snap} date={selected} today={today} onOpenTask={openTask} onOpenEvent={(id) => setOpen({ kind: "event", id })} onHover={setHover} />
        </div>
      </div>
      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={close} onOpen={openTask} onToggle={(t) => void toggle(t)} />}
      {event && <EventDetail key={event.id} event={event} snap={snap} today={today} nowMinute={nowMinute(today, today, now) ?? 0} onClose={close} onNotice={(message, tone = "info") => setNotice({ message, tone })} />}
      {dialog}
      {notice && <Toast message={notice.message} tone={notice.tone} onDone={clearNotice} />}
    </div>
  );
}
