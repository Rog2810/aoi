"use client";
import { useCallback, useState } from "react";
import type { ID } from "@/core/model";
import { useClock, useSnapshot } from "@/store/react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Toast } from "@/ui/parts";
import EventDetail from "@/features/events/EventDetail";
import { nowMinute } from "@/features/timebox/view";
import TaskDetail from "@/features/tasks/TaskDetail";
import { useTaskToggle } from "@/features/tasks/useTaskToggle";
import Agenda from "./Agenda";
import Missions from "./Missions";
import MonthCalendar from "./MonthCalendar";
import Reminders from "./Reminders";
import SessionWidget from "./SessionWidget";
import TodayTimebox from "./TodayTimebox";
import s from "./home.module.css";

/** The ⓘ guide's stops, in order. Each `target` matches a widget's `guide` prop. */
const GUIDE: GuideStep[] = [
  { target: "calendar", title: "Month view", body: "Darker days carry more open work. Short lines on a day are open tasks running through it, diamonds are due dates. Hover a task in the agenda to light up its span." },
  { target: "agenda", title: "Agenda", body: "Open tasks by due date, with today's completions at the bottom. The Events tab lists the coming week. Click a task or event for its details, or the tick to complete a task." },
  { target: "timebox", title: "Today's timebox", body: "Events and sessions placed today. Hatched events allow parallel work. The orange line is now. Click an event or a session for its details; Plan opens the full Timebox." },
  { target: "session", title: "Session", body: "The current session from today's queue. Start, pause or skip it. Finishing asks you to sign off on the minutes you really worked." },
  { target: "missions", title: "Missions", body: "Small daily and weekly goals worked out from what you do. When one is reached, press Complete to claim it. An orange diamond marks a tab with one ready." },
  { target: "reminders", title: "Reminders", body: "Things with no deadline that come round again. Each shows the days since you last did it: orange on the day it's due again, red once it's overdue. Press Done to reset it." },
];

/** Home: the dashboard. Every widget reads the same snapshot, so they always agree. */
export default function HomePage() {
  const snap = useSnapshot();
  const clock = useClock();
  const [selected, setSelected] = useState<ID | null>(null);
  const [hover, setHover] = useState<ID | null>(null);
  // One side panel at a time: opening an event closes the task panel and the other way round.
  const [selectedEvent, setSelectedEvent] = useState<ID | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "info" | "error" }>();
  const clearNotice = useCallback(() => setNotice(undefined), []);
  const [error, setError] = useState<string>();
  const clearError = useCallback(() => setError(undefined), []);
  const { toggle, dialog } = useTaskToggle(snap, clock?.today, setError);
  usePageGuide(GUIDE);

  if (!snap || !clock) return <p role="status">Loading…</p>;
  const { today, now } = clock;
  const task = snap.tasks.find((t) => t.id === selected);
  const event = snap.events.find((e) => e.id === selectedEvent);
  const openTask = (id: ID | null) => { setSelectedEvent(null); setSelected(id); };
  const openEvent = (id: ID) => { setSelected(null); setSelectedEvent(id); };
  const nowMin = now.getHours() * 60 + now.getMinutes();

  return (
    <>
      <h1 className="sr-only">Home</h1>
      <div className={s.grid}>
        <MonthCalendar snap={snap} today={today} active={hover ?? (task && !task.closed ? task.id : null)} onHover={setHover} />
        <Agenda snap={snap} today={today} nowMinute={nowMin} selected={selected} onOpen={openTask} selectedEvent={selectedEvent} onOpenEvent={openEvent} onToggle={(t) => void toggle(t)} onHover={setHover} onError={setError} />
        <TodayTimebox snap={snap} today={today} now={now} onOpen={openTask} onOpenEvent={openEvent} />
        <SessionWidget />
        <Missions snap={snap} today={today} onError={setError} />
        <Reminders snap={snap} today={today} onError={setError} />
      </div>
      {task && <TaskDetail key={task.id} task={task} snap={snap} today={today} onClose={() => setSelected(null)} onOpen={setSelected} onToggle={(t) => void toggle(t)} />}
      {event && <EventDetail key={event.id} event={event} snap={snap} today={today} nowMinute={nowMinute(today, today, now) ?? 0} onClose={() => setSelectedEvent(null)} onNotice={(message, tone = "info") => setNotice({ message, tone })} />}
      {dialog}
      {notice && <Toast message={notice.message} tone={notice.tone} onDone={clearNotice} />}
      {error && <Toast message={error} tone="error" onDone={clearError} />}
    </>
  );
}
