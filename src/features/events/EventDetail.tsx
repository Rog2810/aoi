"use client";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { deleteEvent } from "@/core/commands/events";
import type { ShownEvent } from "@/core/classTimes";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { ClassMark } from "@/features/classes/bits";
import { classUrl } from "@/features/classes/view";
import { categoryColor, namesOf } from "@/ui/categories";
import { dayName, hm, longDate, shortDate } from "@/ui/format";
import { Button, CatMark, Dialog, Divider, RemainingBadge, SidePanel, Tag, formStyles } from "@/ui/parts";
import EventDialog from "./EventDialog";
import { comingUp, isCurrent, isNow, lastDay, ruleText } from "./view";
import s from "./events.module.css";

interface Props {
  event: ShownEvent;
  snap: Snapshot;
  today: DateKey;
  nowMinute: number;
  onClose: () => void;
  onNotice: (message: string, tone?: "info" | "error") => void;
}

const fullDate = (key: DateKey) => new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));

/**
 * One event in the side panel: when it next happens, its rule and settings, the next few dates, then Edit and Delete.
 * Like the task panel, away from the Events page the Edit spot becomes "Open in Events".
 */
export default function EventDetail({ event: e, snap, today, nowMinute, onClose, onNotice }: Props) {
  const dispatch = useDispatch();
  const router = useRouter();
  const onEventsPage = usePathname() === "/events";
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const dates = comingUp(e, today, nowMinute);
  const first = dates[0];
  const happening = first !== undefined && isNow(e, first, today, nowMinute);
  const badge = happening
    ? { label: "Happening", value: "Now" }
    : first
      ? { label: "Next", value: dayName(first, today) }
      : { label: "Ended", value: isCurrent(e, today) ? "Today" : shortDate(lastDay(e)) };
  const repeating = e.recurrence !== "never";
  const categories = namesOf(e.categoryIds, snap.categories);
  const tags = namesOf(e.tagIds, snap.tags);
  const fromClass = e.fromClass && snap.classes.find((c) => c.id === e.fromClass!.id);
  const time = `${hm(e.startMinute)}–${hm(e.endMinute)}`;

  const remove = async () => {
    const r = await dispatch(deleteEvent, { id: e.id });
    setRemoving(false);
    if (!r.ok) return onNotice(r.error, "error");
    onNotice(`${e.title} deleted.`);
    onClose();
  };

  return (
    <SidePanel title={e.title} onClose={onClose}>
      <div className={s.sub}>
        <RemainingBadge {...badge} />
        <span className={s.metaLine}>{time}</span>
      </div>
      {e.notes && <p className={s.notes}>{e.notes}</p>}

      <Divider label="Details" />
      <dl className={s.kv}>
        <dt>Repeats</dt><dd>{ruleText(e)}</dd>
        {repeating && <><dt>Stops</dt><dd>{e.repeatUntil ? `After ${longDate(e.repeatUntil)}` : "Never (no end date)"}</dd></>}
        <dt>{repeating ? "First day" : "Date"}</dt><dd>{longDate(e.date)}</dd>
        <dt>Time</dt><dd>{time}</dd>
        {e.place && <><dt>Location</dt><dd className={s.place}>{e.place}</dd></>}
        <dt>Timebox</dt>
        <dd className={s.policy}>
          <Tag soft={e.overlapPolicy !== "exclusive"}>{e.overlapPolicy === "exclusive" ? "Exclusive" : "Parallel work"}</Tag>
          {e.overlapPolicy === "exclusive" ? "Sessions can't be placed over it" : "Sessions can run alongside it"}
        </dd>
        {fromClass ? (
          <><dt>Class</dt><dd className={s.policy}><ClassMark color={fromClass.color} />{fromClass.name}</dd></>
        ) : (
          <>
            <dt>Category</dt><dd className={s.policy}>{categories && <CatMark color={categoryColor(e.categoryIds, snap.categories)} />}{categories || "None"}</dd>
            <dt>Tags</dt><dd>{tags || "None"}</dd>
          </>
        )}
      </dl>

      <Divider label={repeating ? "Coming up" : "Date"} />
      {repeating && dates.length === 0 ? (
        <p className={s.metaLine}>No more dates. It stopped repeating after {longDate(lastDay(e))}.</p>
      ) : (
        <ul className={s.dates}>
          {(dates.length ? dates : [e.date]).map((d) => (
            <li key={d}><b>{dayName(d, today)}</b><span>{fullDate(d)}</span></li>
          ))}
        </ul>
      )}

      {/* The times of a class are changed or removed with the class. */}
      {fromClass ? (
        <div className={s.panelActions}><Button icon="classes" onClick={() => router.push(classUrl(fromClass.id))}>Open in Classes</Button></div>
      ) : (
        <div className={s.panelActions}>
          {onEventsPage ? <Button onClick={() => setEditing(true)}>Edit</Button> : <Button icon="events" onClick={() => router.push(`/events?event=${e.id}`)}>Open in Events</Button>}
          <Button variant="danger" onClick={() => setRemoving(true)}>Delete</Button>
        </div>
      )}

      <EventDialog open={editing} event={e} snap={snap} today={today} onClose={() => setEditing(false)} onSaved={(m) => onNotice(m)} />
      <Dialog open={removing} title="Delete this event?" onClose={() => setRemoving(false)}>
        <p>“{e.title}”{repeating ? " and every repeat of it" : ""} will be deleted. Sessions already placed stay where they are.</p>
        <div className={formStyles.actions}>
          <Button onClick={() => setRemoving(false)}>Keep it</Button>
          <Button variant="danger" onClick={() => void remove()}>Delete</Button>
        </div>
      </Dialog>
    </SidePanel>
  );
}
