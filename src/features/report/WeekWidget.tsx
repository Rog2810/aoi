"use client";
import { memo, useMemo } from "react";
import { weekStartOf } from "@/core/day";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { Panel } from "@/ui/parts";
import { categoryLooks, shortTime, weekReport } from "./view";
import WeekChart from "./WeekChart";

/** The Report page's chart for this week, as a widget for the Layouts page. */
export default memo(function WeekWidget({ snap, today }: { snap: Snapshot; today: DateKey }) {
  const report = useMemo(() => weekReport(snap, weekStartOf(today, snap.settings.weekStart), today, null), [snap, today]);
  const looks = useMemo(() => categoryLooks(snap.categories), [snap.categories]);
  return (
    <Panel title="This week" id="week-widget" count={shortTime(report.week.minutes)} guide="week">
      <WeekChart report={report} looks={looks} label="Time worked each day this week" empty="No time worked this week." />
    </Panel>
  );
});
