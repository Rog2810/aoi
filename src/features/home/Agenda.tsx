"use client";
import { memo, useMemo, useState, type UIEvent } from "react";
import { useRouter } from "next/navigation";
import { isEmptyData, loadDemoData } from "@/core/commands/data";
import { sessionsFor } from "@/core/derive";
import type { DateKey, ID, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { useDispatch } from "@/store/react";
import { categoryColor } from "@/ui/categories";
import { hm } from "@/ui/format";
import { Button, Panel, Tabs, Tag } from "@/ui/parts";
import { EventMark } from "@/features/events/bits";
import TaskRow from "@/features/tasks/TaskRow";
import { byDue, sessionItems, taskBoard } from "@/features/tasks/view";
import { toMarks } from "@/ui/SessionMarks";
import { AGENDA_STEP, agendaDay, RECURRENCE_WORDS, upcomingEvents, type AgendaEvent } from "./view";
import s from "./home.module.css";

type Tab = "tasks" | "events";

interface Props {
  snap: Snapshot;
  today: DateKey;
  nowMinute: number;
  selected: ID | null;
  onOpen: (id: ID) => void;
  /** The event whose panel is open, and opening one. */
  selectedEvent: ID | null;
  onOpenEvent: (id: ID) => void;
  onToggle: (t: Task) => void;
  onHover: (id: ID | null) => void;
  onError: (message: string) => void;
}

/** Open tasks by due date (ones closed today at the bottom), or every event still to come, soonest first. */
export default memo(function Agenda({ snap, today, nowMinute, selected, onOpen, selectedEvent, onOpenEvent, onToggle, onHover, onError }: Props) {
  const dispatch = useDispatch();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("tasks");
  const board = taskBoard(snap, today);
  const tasks = [...[...board.notStarted, ...board.inProgress].sort(byDue), ...board.closedToday];
  const [shown, setShown] = useState(AGENDA_STEP);
  const events = useMemo(() => upcomingEvents(snap, today, nowMinute, shown), [snap, today, nowMinute, shown]);
  /** Repeating events can go on forever, so the list gets longer as its end comes near. */
  const onScroll = (e: UIEvent<HTMLElement>) => {
    const box = e.currentTarget;
    if (events.length === shown && box.scrollHeight - box.scrollTop - box.clientHeight < 600) setShown(shown + AGENDA_STEP);
  };

  const eventRow = ({ key, event: e, date }: AgendaEvent) => (
    <li key={key}>
      <button type="button" className={`${s.ev} ${e.id === selectedEvent ? s.evSel : ""}`} onClick={() => onOpenEvent(e.id)}
        aria-label={`${e.title}, ${agendaDay(date, today)} ${hm(e.startMinute)} to ${hm(e.endMinute)}. Open details.`}>
        <span className={s.evTitle}><EventMark event={e} snap={snap} />{e.title}</span>
        <span className={s.meta}>{agendaDay(date, today)} {hm(e.startMinute)}–{hm(e.endMinute)} · {RECURRENCE_WORDS[e.recurrence]}</span>
        <span>{e.overlapPolicy === "exclusive" ? <Tag>Exclusive</Tag> : <Tag soft>Parallel work</Tag>}</span>
      </button>
    </li>
  );

  return (
    <Panel title="Agenda" id="home-agenda" guide="agenda" style={{ gridArea: "agenda" }}
      actions={<Button size="small" onClick={() => router.push(`/${tab}`)}>{tab === "tasks" ? "Open Tasks" : "Open Events"}</Button>}>
      <Tabs idBase="agenda" label="Tasks or events" value={tab} onChange={setTab} tabs={[{ id: "tasks", label: "Tasks" }, { id: "events", label: "Events" }]} />
      <div id="agenda-panel" role="tabpanel" aria-labelledby={`agenda-tab-${tab}`} className={s.tabBody}>
        {tab === "tasks" ? (
          tasks.length === 0 ? (
            <div className={s.emptyBox}>
              <span>No open tasks.</span>
              {isEmptyData(snap) && <Button onClick={async () => { const r = await dispatch(loadDemoData, undefined); if (!r.ok) onError(r.error); }}>Load demo data</Button>}
            </div>
          ) : (
            <ul className={s.list} data-scroll="drag" onMouseLeave={() => onHover(null)}>
              {tasks.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  own={sessionsFor(snap, t.id)}
                  marks={toMarks(sessionItems(snap, t.id, today))}
                  color={categoryColor(t.categoryIds, snap.categories)}
                  today={today}
                  selected={t.id === selected}
                  onOpen={() => onOpen(t.id)}
                  onToggle={() => onToggle(t)}
                  onHover={(on) => onHover(on && !t.closed ? t.id : null)}
                />
              ))}
            </ul>
          )
        ) : events.length === 0 ? (
          <p className={s.empty}>No events coming up.</p>
        ) : (
          <ul className={`${s.list} ${s.evList}`} data-scroll="drag" onScroll={onScroll}>
            {events.map((row) => "classes" in row ? (
              <li key={row.key}>
                <ul className={s.evClasses} aria-label="Classes">
                  {row.classes.map(({ key, event: e, date }, i) => (
                    <li key={key}>
                      <button type="button" className={`${s.evClass} ${e.id === selectedEvent ? s.evSel : ""}`} onClick={() => onOpenEvent(e.id)}
                        aria-label={`${i === 0 ? "Next: " : ""}${e.title}, ${agendaDay(date, today)} ${hm(e.startMinute)} to ${hm(e.endMinute)}. Open details.`}>
                        <EventMark event={e} snap={snap} />
                        <span className={s.evClassName}>{i === 0 && "Next: "}{e.title}</span>
                        <span className={s.meta}>{agendaDay(date, today)} {hm(e.startMinute)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ) : eventRow(row))}
          </ul>
        )}
      </div>
    </Panel>
  );
});
