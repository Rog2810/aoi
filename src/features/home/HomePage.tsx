"use client";
import { useRouter } from "next/navigation";
import { Fragment, useMemo } from "react";
import { openLayout } from "@/core/commands/layouts";
import { homeLayout } from "@/core/layout";
import LayoutView from "@/features/layouts/LayoutView";
import { useDispatch } from "@/store/react";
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

/** The first stop when a layout has taken Home's place. Stops for widgets that aren't on it are left out. */
const LAYOUT_STEP: GuideStep = { target: "layouts-page", title: "Your own Home", body: "This is one of your layouts. To change it, or to bring the original Home back, open Layouts from the menu." };

/** Home: the dashboard, or the layout chosen to take its place. Every widget reads the same snapshot, so they always agree. */
export default function HomePage() {
  const { props, overlays } = useDashboard();
  const router = useRouter();
  const dispatch = useDispatch();
  const layout = props ? homeLayout(props.snap) : undefined;
  const guide = useMemo(() => (layout ? [LAYOUT_STEP, ...GUIDE.filter((g) => layout.widgets.some((w) => w.widget === g.target))] : GUIDE), [layout]);
  usePageGuide(guide);
  if (!props) return <p role="status">Loading…</p>;

  if (layout) {
    return (
      <>
        <h1 className="sr-only">Home</h1>
        <LayoutView
          key={layout.id}
          layout={layout}
          props={props}
          editing={false}
          asHome
          bar={() => null}
          onEdit={async () => {
            await dispatch(openLayout, { id: layout.id });
            router.push("/layouts");
          }}
          onDone={() => {}}
          onDelete={() => {}}
          onError={props.onError}
        />
        {overlays}
      </>
    );
  }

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
