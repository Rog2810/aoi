"use client";
import { useDeferredValue, useEffect, useState } from "react";
import { allEvents } from "@/core/classTimes";
import { weekStartOf } from "@/core/day";
import type { DateKey, ID } from "@/core/model";
import EventDetail from "@/features/events/EventDetail";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskActions } from "@/features/tasks/useTaskActions";
import { monthInUrl, monthTitle, shiftMonth } from "@/features/home/view";
import { nowMinute } from "@/features/timebox/view";
import { addDays } from "@/lib/dates";
import { useClock, useSnapshot } from "@/store/react";
import { plural } from "@/ui/format";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Tabs, useToast } from "@/ui/parts";
import BigMonth from "./BigMonth";
import DayPanel from "./DayPanel";
import Legend from "./Legend";
import { monthCounts, weekCounts, weekTitle, type CalendarView } from "./view";
import Week from "./Week";
import s from "./calendar.module.css";

const VIEW_STEP: GuideStep = { target: "calendar-view", title: "Month or 7 days", body: "See the whole month, or one week hour by hour." };
const LEGEND = "calendar-legend";
const DAY_STEP: GuideStep = { target: "calendar-day", title: "The chosen day", body: "Its events, with cancelled ones apart, the tasks due, and the tasks running through it. Hover a task to light up its days, or click anything for its details. Open in Timebox plans that day." };
const MONTH_GUIDE: GuideStep[] = [
  VIEW_STEP,
  { target: "calendar-month", title: "The month", body: "Click a day to see it on the right. With the keyboard, the arrow keys move between days and Page Up and Page Down change the month." },
  { target: LEGEND, title: "Legend", body: "What the shading, lines and diamonds on each day mean, and which colour belongs to which category." },
  DAY_STEP,
];
const WEEK_GUIDE: GuideStep[] = [
  VIEW_STEP,
  { target: "calendar-week", title: "The week", body: "Tasks due are under each date, with events and Timebox sessions at their times below. Click one for its details, or click a day to see it on the right. With the keyboard, the left and right arrow keys move between days, and up and down change the week." },
  { target: LEGEND, title: "Legend", body: "What each kind of block means, and which colour belongs to which category." },
  DAY_STEP,
];

/** The Calendar page: a large month or seven days hour by hour, with the legend and the chosen day beside it. Fits the window. */
export default function CalendarPage() {
  const snap = useSnapshot();
  const clock = useClock();
  const [view, setView] = useState<CalendarView>("month");
  // Null means "today" / "this month", so a page left open overnight moves on with the day.
  const [picked, setPicked] = useState<DateKey | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [hover, setHover] = useState<ID | null>(null);
  // One side panel at a time: opening an event closes the task panel and the other way round.
  const [open, setOpen] = useState<{ kind: "task" | "event"; id: ID; date?: DateKey } | null>(null);
  const { say, toast } = useToast();
  const actions = useTaskActions(snap, clock?.today, say);
  usePageGuide(view === "month" ? MONTH_GUIDE : WEEK_GUIDE);
  // "/calendar?month=2027-03" (from the month's name on Home) opens that month.
  useEffect(() => {
    const m = monthInUrl(window.location.search);
    if (m) setShown(m);
  }, []);

  const month = shown ?? clock?.today.slice(0, 7) ?? "";
  // Clicking through months quickly updates the title at once; the grid only draws the month you land on.
  const gridMonth = useDeferredValue(month);

  if (!snap || !clock) return <p role="status">Loading…</p>;
  const { today, now } = clock;
  const selected = picked ?? today;
  const week = weekStartOf(selected, snap.settings.weekStart);
  const counts = view === "month" ? monthCounts(snap, month) : weekCounts(snap, week);
  const task = open?.kind === "task" ? snap.tasks.find((t) => t.id === open.id) : undefined;
  const event = open?.kind === "event" ? allEvents(snap).find((e) => e.id === open.id) : undefined;
  const openTask = (id: ID) => setOpen({ kind: "task", id });
  const openEvent = (id: ID, date: DateKey) => setOpen({ kind: "event", id, date });
  const close = () => setOpen(null);
  const pick = (date: DateKey) => setPicked(date === today ? null : date);
  const thisMonth = today.slice(0, 7);
  const show = (m: string) => setShown(m === thisMonth ? null : m);
  // Counts from the latest value, so no click is lost however fast they come.
  const step = (by: number) => setShown((m) => { const to = shiftMonth(m ?? thisMonth, by); return to === thisMonth ? null : to; });

  const goToday = () => { setPicked(null); setShown(null); };
  const active = hover ?? (task && !task.closed ? task.id : null);
  // The week shown is the chosen day's, so both views stay on the same day.
  const pickInWeek = (date: DateKey) => { pick(date); show(date.slice(0, 7)); };
  const stepWeek = (by: number) => pickInWeek(addDays(selected, by * 7));
  const changeView = (to: CalendarView) => {
    // From a month without the chosen day, start at that month instead of jumping back.
    if (to === "week" && selected.slice(0, 7) !== month) pick(month === thisMonth ? today : `${month}-01`);
    setView(to);
  };

  return (
    <div className={s.page}>
      <div className={s.toolbar}>
        <h1 className={s.pageTitle} data-surface="page">Calendar</h1>
        <div className={s.views} data-guide="calendar-view">
          <Tabs<CalendarView> idBase="calendar" label="Show the calendar as" value={view} onChange={changeView} tabs={[{ id: "month", label: "Month" }, { id: "week", label: "7 days" }]} />
        </div>
        <span className={s.count} data-surface="page">{plural(counts.due, "task")} due · {plural(counts.events, "event")} in {view === "month" ? monthTitle(month) : weekTitle(week)}</span>
      </div>
      <div className={s.cols}>
        <div className={s.main} id="calendar-panel" role="tabpanel" aria-labelledby={`calendar-tab-${view}`}>
          {view === "month" ? (
            <BigMonth
              snap={snap}
              today={today}
              month={month}
              gridMonth={gridMonth || month}
              selected={selected}
              active={active}
              onMonth={show}
              onStep={step}
              onPick={pick}
              onToday={goToday}
            />
          ) : (
            <Week snap={snap} today={today} now={now} selected={selected} active={active} onStep={stepWeek} onPick={pickInWeek} onToday={goToday}
              onOpenTask={openTask} onOpenEvent={openEvent} />
          )}
        </div>
        <div className={s.side}>
          <Legend snap={snap} view={view} />
          <DayPanel snap={snap} date={selected} today={today} onOpenTask={openTask} onOpenEvent={openEvent} onHover={setHover} />
        </div>
      </div>
      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={close} onOpen={openTask} actions={actions} onNotice={say} />}
      {event && <EventDetail key={`${event.id}@${open?.date}`} event={event} date={open?.date} snap={snap} today={today} nowMinute={nowMinute(today, today, now) ?? 0} onClose={close} onNotice={say} />}
      {actions.dialog}
      {toast}
    </div>
  );
}
