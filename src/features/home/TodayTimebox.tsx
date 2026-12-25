"use client";
import { memo } from "react";
import { useRouter } from "next/navigation";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { hm } from "@/ui/format";
import { Button, Panel } from "@/ui/parts";
import { eventsInDay, nowMinute, range, sessionsInDay } from "@/features/timebox/view";
import { todayRange } from "./view";
import s from "./home.module.css";

const STATE_CLASS = { done: s.done, started: s.started, scheduled: "", missed: s.missed, waiting: "", dropped: s.done } as const;
const STATE_WORDS = { done: ", finished", started: ", started", scheduled: "", missed: ", missed", waiting: "", dropped: "" } as const;

/** Today's events and placed sessions, read-only. Clicking an event or a task's session opens its details; planning happens on the Timebox page. */
export default memo(function TodayTimebox({ snap, today, now, onOpen, onOpenEvent }: { snap: Snapshot; today: DateKey; now: Date; onOpen: (taskId: ID) => void; onOpenEvent: (eventId: ID) => void }) {
  const router = useRouter();
  const { from, to } = todayRange(snap, today, now);
  const span = to - from;
  const pos = (m: number) => `${((m - from) / span) * 100}%`;
  const len = (a: number, b: number) => `${((b - a) / span) * 100}%`;
  const events = eventsInDay(snap, today).filter((e) => e.end > from && e.start < to);
  const sessions = sessionsInDay(snap, today, today).filter((b) => b.state !== "dropped");
  const nowM = nowMinute(today, today, now);
  const hours = Array.from({ length: span / 60 }, (_, i) => from + i * 60);

  return (
    <Panel
      title="Timebox"
      id="home-day"
      guide="timebox"
      style={{ gridArea: "day" }}
      actions={<Button size="small" onClick={() => router.push("/timebox")}>Plan</Button>}
    >
      <div className={s.tb} aria-label={`Today's timebox, ${hm(from)} to ${hm(to)}`} role="group">
        {hours.map((h) => <div key={h} className={s.hr} style={{ top: pos(h) }}><span>{hm(h)}</span></div>)}
        {events.map((e) => (
          <button key={e.id} type="button" className={`${s.blk} ${e.parallel ? s.parallel : s.event}`} style={{ top: pos(Math.max(e.start, from)), height: len(Math.max(e.start, from), Math.min(e.end, to)) }}
            onClick={() => onOpenEvent(e.eventId)} aria-label={`${e.title}, ${range(e.start, e.end)}${e.parallel ? ", allows parallel work" : ""}. Open details.`}>
            <span className={s.bt}>{e.title}</span>
            <span className={s.bm}>{range(e.start, e.end)}</span>
          </button>
        ))}
        {sessions.map((b) => {
          const cls = [s.blk, s.ses, STATE_CLASS[b.state], b.beside && s.beside].filter(Boolean).join(" ");
          const style = { top: pos(b.start), height: len(b.start, b.end) };
          const label = `${b.owner.title} · Session ${b.number}, ${range(b.start, b.end)}${STATE_WORDS[b.state]}`;
          const inner = (
            <>
              <span className={s.bt}>{b.owner.title} · S{b.number}</span>
              <span className={s.bm}>{range(b.start, b.end)}</span>
            </>
          );
          return b.owner.type === "task" ? (
            <button key={b.sessionId} type="button" className={cls} style={style} onClick={() => onOpen(b.owner.id)} aria-label={`${label}. Open the task.`}>{inner}</button>
          ) : (
            <div key={b.sessionId} className={cls} style={style} aria-label={label}>{inner}</div>
          );
        })}
        {nowM !== null && nowM >= from && nowM <= to && (
          <div className={s.now} style={{ top: pos(nowM) }} aria-label={`Now, ${hm(nowM)}`}><span>{hm(nowM)}</span></div>
        )}
      </div>
    </Panel>
  );
});
