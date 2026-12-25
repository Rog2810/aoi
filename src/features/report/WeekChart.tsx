"use client";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { ID } from "@/core/model";
import { duration } from "@/ui/format";
import { CatMark } from "@/ui/parts";
import { blockLabel, fullDay, moveSpot, sessionText, shortTime, timeAxis, weekday, type Block, type Looks, type ReportDay, type Spot, type WeekReport } from "./view";
import s from "./report.module.css";

const same = (a: Spot | null, date: string, sessionId: ID) => a?.date === date && a.sessionId === sessionId;
/** A block needs about this share of the chart's height to have room for its letters. */
const ROOM_FOR_CODE = 0.055;

/**
 * The week as bars: one per day, made of one block per session, with a line for the week's daily average and one for
 * all time. Fills the box it is put in. The blocks are one stop for the Tab key; arrow keys move between them.
 */
export default function WeekChart({ report, looks, label, empty, highlight = null }: {
  report: WeekReport;
  looks: Looks;
  /** What the chart is of, for screen readers. */
  label: string;
  /** Shown instead of bars when the week has no work. */
  empty: string;
  /** The category to pick out: the other blocks fade. */
  highlight?: ID | null;
}) {
  const { days, week, all } = report;
  const box = useRef<HTMLDivElement>(null);
  // The block under the mouse, and the one that was focused or tapped. The mouse wins until the focus moves.
  const [hover, setHover] = useState<Spot | null>(null);
  const [open, setOpen] = useState<Spot | null>(null);
  // Where Tab lands: the block used last, or the week's first.
  const [last, setLast] = useState<Spot | null>(null);

  // A press anywhere but on a block closes the details.
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!(box.current?.contains(t) && t?.closest("[data-block]"))) setOpen(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);

  const worked = week.minutes > 0;
  const weekLine = worked ? week.dailyAverage : null;
  const allLine = all.minutes > 0 ? all.dailyAverage : null;
  const { top, ticks } = timeAxis(Math.max(...days.map((d) => d.minutes), weekLine ?? 0, allLine ?? 0));
  const pc = (minutes: number) => `${(minutes / top) * 100}%`;

  const find = (spot: Spot | null): { day: number; from: number; block: Block } | null => {
    const day = days.findIndex((d) => d.date === spot?.date);
    const i = day < 0 ? -1 : days[day].blocks.findIndex((b) => b.sessionId === spot!.sessionId);
    return i < 0 ? null : { day, from: days[day].blocks.slice(0, i).reduce((n, b) => n + b.minutes, 0), block: days[day].blocks[i] };
  };
  const shown = find(hover) ?? find(open);
  const firstDay = days.find((d) => d.blocks.length > 0);
  const tabStop: Spot | null = find(last) ? last : firstDay ? { date: firstDay.date, sessionId: firstDay.blocks[0].sessionId } : null;

  const onKey = (e: KeyboardEvent, at: Spot) => {
    if (e.key === "Escape") {
      setHover(null);
      return setOpen(null);
    }
    const next = moveSpot(days, at, e.key);
    if (!next) return;
    e.preventDefault();
    box.current?.querySelector<HTMLElement>(`[data-block="${CSS.escape(`${next.date} ${next.sessionId}`)}"]`)?.focus();
  };

  return (
    <div className={s.chart} ref={box} role="group" aria-label={`${label}. Use the arrow keys to move between sessions.`}>
      <div className={s.axis} aria-hidden="true">
        {ticks.map((m) => <span key={m} style={{ bottom: pc(m) }}>{m === 0 ? "0" : shortTime(m)}</span>)}
      </div>

      <div className={s.plot}>
        {ticks.slice(1).map((m) => <span key={m} className={s.gridline} style={{ bottom: pc(m) }} aria-hidden="true" />)}
        <div className={s.bars}>
          {days.map((d) => {
            let from = 0;
            return (
              <div key={d.date} className={`${s.day} ${d.isToday ? s.dayToday : ""}`}>
                {d.blocks.map((b, i) => {
                  const start = from;
                  from += b.minutes;
                  const spot = { date: d.date, sessionId: b.sessionId };
                  const look = looks.get(b.category);
                  return (
                    <button
                      key={b.sessionId}
                      type="button"
                      data-block={`${d.date} ${b.sessionId}`}
                      className={[s.block, i === d.blocks.length - 1 && s.blockTop, highlight !== null && highlight !== b.category && s.faded, (same(hover, d.date, b.sessionId) || same(open, d.date, b.sessionId)) && s.blockOn].filter(Boolean).join(" ")}
                      style={{ bottom: pc(start), height: pc(b.minutes) }}
                      aria-label={blockLabel(b, d.date)}
                      tabIndex={same(tabStop, d.date, b.sessionId) ? 0 : -1}
                      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(spot)}
                      onPointerLeave={() => setHover(null)}
                      onFocus={() => { setHover(null); setOpen(spot); setLast(spot); }}
                      onBlur={() => setOpen(null)}
                      // Safari doesn't focus a button that is tapped, so a tap opens the details itself.
                      onClick={() => { setOpen(spot); setLast(spot); }}
                      onKeyDown={(e) => onKey(e, spot)}
                    >
                      <span className={s.fill} style={{ "--color": look?.color } as CSSProperties}>{b.minutes / top >= ROOM_FOR_CODE && look?.code}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        {allLine !== null && <span className={`${s.line} ${s.lineAll}`} style={{ bottom: pc(allLine) }} aria-hidden="true" />}
        {weekLine !== null && <span className={`${s.line} ${s.lineWeek}`} style={{ bottom: pc(weekLine) }} aria-hidden="true" />}
        {!worked && <p className={s.empty}><span>{empty}</span></p>}
        {shown && <Details {...shown} top={top} date={days[shown.day].date} color={looks.get(shown.block.category)?.color} />}
      </div>

      <LineNames week={weekLine} all={allLine} pc={pc} />

      <ol className={s.dayNames}>
        {days.map((d) => <DayName key={d.date} day={d} />)}
      </ol>
    </div>
  );
}

/** What a block is, in a small box beside it (above or below it when the chart is narrow). */
function Details({ block: b, day, from, top, date, color }: { block: Block; day: number; from: number; top: number; date: string; color?: string }) {
  const middle = (from + b.minutes / 2) / top;
  const style = { "--day": day, "--from": from / top, "--to": (from + b.minutes) / top, "--mid": middle } as CSSProperties;
  return (
    <div className={s.details} style={style} data-side={day > 3 ? "left" : "right"} data-place={middle > 0.5 ? "below" : "above"} aria-hidden="true">
      <strong>{duration(b.minutes)}</strong>
      <b>{b.title}</b>
      <span>{fullDay(date)}</span>
      <span>{sessionText(b)}</span>
      <span><CatMark color={color ?? ""} />{b.categoryNames || "No category"}</span>
    </div>
  );
}

/**
 * The name and number of each average line, at its right end. The higher line's name sits above its line and the lower
 * one's below, so they never cover each other however close the lines are.
 */
function LineNames({ week, all, pc }: { week: number | null; all: number | null; pc: (minutes: number) => string }) {
  const weekAbove = all === null || (week !== null && week >= all);
  const place = (minutes: number, above: boolean) => ({
    bottom: above ? `min(${pc(minutes)}, 100% - var(--name-h))` : `min(${pc(minutes)} - var(--name-h), 100% - 2 * var(--name-h))`,
  });
  return (
    <div className={s.lineNames}>
      {week !== null && <p className={`${s.lineName} ${s.nameWeek}`} style={place(week, weekAbove)}><small>Week</small><span className="sr-only"> daily average </span>{shortTime(week)}</p>}
      {all !== null && <p className={`${s.lineName} ${s.nameAll}`} style={place(all, week === null || !weekAbove)}><small>All time</small><span className="sr-only"> daily average </span>{shortTime(all)}</p>}
    </div>
  );
}

function DayName({ day: d }: { day: ReportDay }) {
  return (
    <li className={[s.dayName, d.isToday && s.nameToday, !d.counted && s.notCounted].filter(Boolean).join(" ")} aria-current={d.isToday ? "date" : undefined}>
      <b><span>{weekday(d.date)}</span> <span>{Number(d.date.slice(8))}</span></b>
      <span className={d.minutes > 0 ? undefined : s.nothing}>{d.counted || d.minutes > 0 ? shortTime(d.minutes) : "–"}</span>
    </li>
  );
}
