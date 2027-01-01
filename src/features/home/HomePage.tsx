"use client";
import { Fragment } from "react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { useDashboard } from "./useDashboard";
import { HOME_WIDGETS, widgetById } from "./widgets";
import s from "./home.module.css";

/** The ⓘ guide's stops, in order. Each `target` matches a widget's `guide` prop. */
const GUIDE: GuideStep[] = [
  { target: "calendar", title: "Month view", body: "Darker days carry more open work. Short lines on a day are open tasks running through it, diamonds are due dates. Hover a task in the agenda to light up its span. Click the month's name to open it in Calendar." },
  { target: "agenda", title: "Agenda", body: "Open tasks by due date, with today's completions at the bottom. The Events tab lists every event still to come, soonest first; keep scrolling to see further ahead. Your classes are grouped there, with the next time of each one. Click a task or event for its details, or the tick to complete a task. Open Tasks and Open Events go to the full page for the tab you're on." },
  { target: "timebox", title: "Today's timebox", body: "Events and sessions placed today. Hatched events allow parallel work. The orange line is now. Click an event or a session for its details; Plan opens the full Timebox." },
  { target: "session", title: "Session", body: "The current session from today's queue. Start, pause or skip it. Finishing asks you to sign off on the minutes you really worked." },
  { target: "reminders", title: "Reminders", body: "Things with no deadline that come round again. Each shows the days since you last did it: orange on the day it's due again, red once it's overdue. Press Done to reset it." },
];

/** Home: the dashboard. Every widget reads the same snapshot, so they always agree. */
export default function HomePage() {
  const { props, overlays } = useDashboard();
  usePageGuide(GUIDE);
  if (!props) return <p role="status">Loading…</p>;

  return (
    <>
      <h1 className="sr-only">Home</h1>
      <div className={s.grid}>
        {HOME_WIDGETS.map((id) => <Fragment key={id}>{widgetById(id)?.render(props)}</Fragment>)}
      </div>
      {overlays}
    </>
  );
}
