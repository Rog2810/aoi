"use client";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import type { DateKey, ID, Task } from "@/core/model";
import type { ShownEvent } from "@/core/classTimes";
import type { Snapshot } from "@/core/snapshot";
import { EventMark } from "@/features/events/bits";
import { eventLabel, withPlace } from "@/features/events/view";
import { categoryColor, namesOf } from "@/ui/categories";
import { dayName, hm, longDate, plural, shortDate } from "@/ui/format";
import { Button, CatMark, Panel } from "@/ui/parts";
import { dayDetail } from "./view";
import s from "./calendar.module.css";

interface Props {
  snap: Snapshot;
  date: DateKey;
  today: DateKey;
  onOpenTask: (id: ID) => void;
  onOpenEvent: (id: ID, date: DateKey) => void;
  onHover: (id: ID | null) => void;
}

/** The chosen day: overdue tasks (on today only), events, cancelled events, tasks due, and tasks running through it. */
export default function DayPanel({ snap, date, today, onOpenTask, onOpenEvent, onHover }: Props) {
  const router = useRouter();
  const d = dayDetail(snap, date, today);
  const empty = !d.overdue.length && !d.events.length && !d.cancelled.length && !d.due.length && !d.running.length;

  const taskItem = (t: Task, left: string, late = false) => (
    <Item key={t.id} left={left} late={late} title={t.title} mark={<CatMark color={categoryColor(t.categoryIds, snap.categories)} />} sub={namesOf(t.categoryIds, snap.categories) || "No category"}
      label={`${t.title}, due ${dayName(t.dueDate, today)}. Open details.`} onOpen={() => onOpenTask(t.id)} onHover={(on) => onHover(on ? t.id : null)} />
  );

  const eventItem = (e: ShownEvent, cancelled = false) => (
    <Item key={e.id} left={`${hm(e.startMinute)}–${hm(e.endMinute)}`} off={cancelled} title={e.title} mark={<EventMark event={e} snap={snap} />} sub={withPlace(eventLabel(e, snap), e)}
      label={`${e.title}, ${hm(e.startMinute)} to ${hm(e.endMinute)}${e.place ? `, ${e.place}` : ""}${cancelled ? ", cancelled" : ""}. Open details.`} onOpen={() => onOpenEvent(e.id, date)} />
  );

  return (
    <Panel title={dayName(date, today)} id="calendar-day" guide="calendar-day" className={s.dayPanel}>
      <p className={s.sub}>{longDate(date)} · {plural(d.events.length, "event")} · {d.due.length} due · {d.running.length} running</p>
      <div className={s.list} data-scroll="drag" key={date}>
        <Group label="Overdue" late>{d.overdue.map((t) => taskItem(t, shortDate(t.dueDate), true))}</Group>
        <Group label="Events">{d.events.map((e) => eventItem(e))}</Group>
        <Group label="Cancelled">{d.cancelled.map((e) => eventItem(e, true))}</Group>
        <Group label="Due">{d.due.map((t) => taskItem(t, t.dueTime ?? "Due"))}</Group>
        <Group label="Running">{d.running.map((t) => taskItem(t, shortDate(t.dueDate)))}</Group>
        {empty && <p className={s.empty}>Nothing on this day.</p>}
      </div>
      <Button variant="primary" icon="timebox" className={s.toTimebox} onClick={() => router.push(`/timebox?day=${date}`)}>Open in Timebox</Button>
    </Panel>
  );
}

/** A labelled part of the list. Draws nothing when it has no items. */
function Group({ label, late, children }: { label: string; late?: boolean; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section className={s.group} aria-label={label}>
      <div className={s.groupHead}>
        <span className={`${s.chip} ${late ? s.chipLate : ""}`}>{label}</span>
        <span className={s.rule} aria-hidden="true" />
        <span className={s.code}>{children.length}</span>
      </div>
      {children}
    </section>
  );
}

function Item({ left, late, off, title, mark, sub, label, onOpen, onHover }: {
  left: string; late?: boolean; off?: boolean; title: string; mark: ReactNode; sub: string; label: string; onOpen: () => void; onHover?: (on: boolean) => void;
}) {
  return (
    <button type="button" className={`${s.item} ${off ? s.off : ""}`} aria-label={label} onClick={onOpen}
      onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onFocus={() => onHover?.(true)} onBlur={() => onHover?.(false)}>
      <span className={`${s.when} ${late ? s.late : ""}`}>{left}</span>
      <span className={s.what}>
        <span className={s.itemTitle}>{mark}<span>{title}</span></span>
        <span className={s.meta}>{sub}</span>
      </span>
    </button>
  );
}
