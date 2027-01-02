"use client";
import { useMemo, useState } from "react";
import { weekStartOf } from "@/core/day";
import type { DateKey, ID } from "@/core/model";
import { minutesWorked } from "@/core/worked";
import { addDays } from "@/lib/dates";
import { useClock, useSnapshot } from "@/store/react";
import { usePageGuide, type GuideStep } from "@/ui/guide";
import { Button, Panel, Tabs } from "@/ui/parts";
import GroupsPanel from "./GroupsPanel";
import LifetimeDialog from "./LifetimeDialog";
import TotalsPanel from "./TotalsPanel";
import { categoryLooks, firstWeek, groupTimes, NO_GROUP, tagLooks, weekRange, weekReport, type Filter, type GroupBy } from "./view";
import WeekChart from "./WeekChart";
import WeekList from "./WeekList";
import s from "./report.module.css";

const GUIDE: GuideStep[] = [
  { target: "report-week", title: "The week", body: "Each bar is a day and each block is one session, in the colour of its category or tag. Hover or tap a block to see what it was, or use the arrow keys. The dashed line is this week's daily average and the dotted line is your average for all time. List shows the same sessions in words." },
  { target: "report-totals", title: "Totals", body: "The week next to all time, counted from the first day you worked on anything. Averages count days off as zero and leave out days still to come. The session average is the time worked divided by the sessions you worked on. All-time stats opens more about all time: when it began, the days you worked, your best week and the time in each category or tag." },
  { target: "report-groups", title: "Time by category or tag", body: "Choose whether the page sorts your time by category or by tag. Click one to see only its sessions and numbers, and Everything to go back. A task with two categories counts under its first one, so the times add up to the total. A task with several tags counts in full under each of them, so the tags can add up to more." },
];

/** The Report page: a week of work as a bar chart, with its totals and time per category or tag beside it. Fits the window. */
export default function ReportPage() {
  const snap = useSnapshot();
  const clock = useClock();
  // Null means "this week", so a page left open over the weekend moves on with the days.
  const [picked, setPicked] = useState<DateKey | null>(null);
  const [chosen, setChosen] = useState<Filter>(null);
  const [by, setBy] = useState<GroupBy>("categories");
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
    // A category or tag deleted in another tab falls back to everything.
    const filter = chosen === null || chosen === NO_GROUP || snap[by].some((c) => c.id === chosen) ? chosen : null;
    return {
      thisWeek, from, filter,
      first: firstWeek(snap) ?? thisWeek,
      report: weekReport(snap, from, today, filter, by),
      times: groupTimes(snap, from, by),
      total: minutesWorked(snap, from, 7),
      looks: by === "tags" ? tagLooks(snap.tags) : categoryLooks(snap.categories),
    };
  }, [snap, today, picked, chosen, by]);

  if (!shown || !today) return <p role="status">Loading…</p>;
  const { thisWeek, from, first, filter, report, times, total, looks } = shown;
  const range = weekRange(from, today);
  const sortBy = (next: GroupBy) => {
    setBy(next);
    setChosen(null);
  };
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
          <GroupsPanel by={by} onBy={sortBy} total={total} times={times} looks={looks} filter={filter} onFilter={setChosen} onHover={setHover} />
        </div>
      </div>
      <LifetimeDialog open={lifetimeOpen} onClose={() => setLifetimeOpen(false)} snap={snap!} today={today} all={report.all} looks={looks} filter={filter} by={by} />
    </div>
  );
}
