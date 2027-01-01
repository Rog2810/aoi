"use client";
import { useMemo, useState } from "react";
import { weekStartOf } from "@/core/day";
import type { DateKey, ID } from "@/core/model";
import { addDays } from "@/lib/dates";
import { useClock, useSnapshot } from "@/store/react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, Panel, Tabs } from "@/ui/parts";
import CategoriesPanel from "./CategoriesPanel";
import LifetimeDialog from "./LifetimeDialog";
import TotalsPanel from "./TotalsPanel";
import { categoryLooks, categoryTimes, firstWeek, NO_CATEGORY, weekRange, weekReport, type Filter } from "./view";
import WeekChart from "./WeekChart";
import WeekList from "./WeekList";
import s from "./report.module.css";

const GUIDE: GuideStep[] = [
  { target: "report-week", title: "The week", body: "Each bar is a day and each block is one session, in its category's colour. Hover or tap a block to see what it was, or use the arrow keys. The dashed line is this week's daily average and the dotted line is your average for all time. List shows the same sessions in words." },
  { target: "report-totals", title: "Totals", body: "The week next to all time, counted from the first day you worked on anything. Averages count days off as zero and leave out days still to come. The session average is the time worked divided by the sessions you worked on. All-time stats opens more about all time: when it began, the days you worked, your best week and the time in each category." },
  { target: "report-categories", title: "Categories", body: "Click a category to see only its sessions and numbers, and Everything to go back. A task with two categories counts under its first one, so the times add up to the total." },
];

/** The Report page: a week of work as a bar chart, with its totals and time per category beside it. Fits the window. */
export default function ReportPage() {
  const snap = useSnapshot();
  const clock = useClock();
  // Null means "this week", so a page left open over the weekend moves on with the days.
  const [picked, setPicked] = useState<DateKey | null>(null);
  const [chosen, setChosen] = useState<Filter>(null);
  const [view, setView] = useState<"chart" | "list">("chart");
  const [hover, setHover] = useState<ID | null>(null);
  const [lifetimeOpen, setLifetimeOpen] = useState(false);
  usePageGuide(GUIDE);

  const today = clock?.today;
  const shown = useMemo(() => {
    if (!snap || !today) return null;
    const { weekStart } = snap.settings;
    const thisWeek = weekStartOf(today, weekStart);
    // Lined up again in case the week start was changed in another tab.
    const from = picked ? weekStartOf(picked, weekStart) : thisWeek;
    // A category deleted in another tab falls back to everything.
    const filter = chosen === null || chosen === NO_CATEGORY || snap.categories.some((c) => c.id === chosen) ? chosen : null;
    return {
      thisWeek, from, filter,
      first: firstWeek(snap) ?? thisWeek,
      report: weekReport(snap, from, today, filter),
      times: categoryTimes(snap, from),
      looks: categoryLooks(snap.categories),
    };
  }, [snap, today, picked, chosen]);

  if (!shown || !today) return <p role="status">Loading…</p>;
  const { thisWeek, from, first, filter, report, times, looks } = shown;
  const range = weekRange(from, today);
  const go = (week: DateKey) => setPicked(week === thisWeek ? null : week);
  const of = filter === null ? undefined : looks.get(filter)?.name;
  const everWorked = report.all.minutes > 0;
  const empty = of ? `No time worked in “${of}” this week.` : everWorked ? "No time worked this week." : "No time worked yet. It shows up here once you use the session timer.";

  return (
    <div className={s.page}>
      <div className={s.toolbar}>
        <h1 className={s.pageTitle} data-surface="page">Report</h1>
        <div className={s.weekNav}>
          <Button size="small" icon="left" aria-label="Previous week" disabled={from <= first} onClick={() => go(addDays(from, -7))} />
          <span className={s.range} data-surface="page" aria-live="polite">{range}</span>
          <Button size="small" icon="right" aria-label="Next week" disabled={from >= thisWeek} onClick={() => go(addDays(from, 7))} />
        </div>
        {from !== thisWeek && <Button size="small" onClick={() => go(thisWeek)}>This week</Button>}
      </div>
      <div className={s.cols}>
        <Panel title="Time worked" id="report-week" guide="report-week" count={of}
          actions={<div className={s.views}><Tabs idBase="report-view" label="Show the week as" value={view} onChange={setView} tabs={[{ id: "chart", label: "Chart" }, { id: "list", label: "List" }]} /></div>}>
          <div className={s.view} id="report-view-panel" role="tabpanel" aria-labelledby={`report-view-tab-${view}`}>
            {view === "chart"
              ? <WeekChart key={from} report={report} looks={looks} label={`Time worked each day, ${range}${of ? `, ${of}` : ""}`} empty={empty} highlight={filter === null ? hover : null} />
              : <WeekList report={report} looks={looks} empty={empty} />}
          </div>
          <p className={s.note}>Averages count days off as zero and leave out days still to come.</p>
        </Panel>
        <div className={s.side}>
          <TotalsPanel report={report} thisWeek={from === thisWeek} of={of} onLifetime={() => setLifetimeOpen(true)} />
          <CategoriesPanel times={times} looks={looks} filter={filter} onFilter={setChosen} onHover={setHover} />
        </div>
      </div>
      <LifetimeDialog open={lifetimeOpen} onClose={() => setLifetimeOpen(false)} snap={snap!} today={today} all={report.all} looks={looks} filter={filter} />
    </div>
  );
}
