import type { ShownEvent } from "@/core/classTimes";
import type { Arrival } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { ClassMark } from "@/features/classes/bits";
import { categoryColor } from "@/ui/categories";
import { CatMark } from "@/ui/parts";
import type { Attendance } from "./view";
import s from "./events.module.css";

/** The mark in front of an event: its category's, or its class's when it is a lecture, lab or tutorial. */
export const EventMark = ({ event, snap }: { event: ShownEvent; snap: Snapshot }) =>
  event.fromClass ? <ClassMark color={event.fromClass.color} /> : <CatMark color={categoryColor(event.categoryIds, snap.categories)} />;

export const ARRIVAL_NAMES: Record<Arrival, string> = { early: "Early", late: "Late", missed: "Missed" };

/** How often the user was early, late or missed it: a bar, then each as a percentage and a count. */
export const AttendanceBar = ({ total, shares }: Attendance) => (
  <>
    <div className={s.shareBar} aria-hidden="true">
      {shares.filter((x) => x.count).map((x) => <span key={x.how} data-how={x.how} style={{ flexGrow: x.count }} />)}
    </div>
    <dl className={s.shares}>
      {shares.map((x) => (
        <div key={x.how}><dt data-how={x.how}>{ARRIVAL_NAMES[x.how]}</dt><dd><b>{x.percent}%</b> {x.count} of {total}</dd></div>
      ))}
    </dl>
  </>
);
