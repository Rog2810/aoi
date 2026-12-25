"use client";
import { useEffect, useRef, useState } from "react";
import type { Gradebook } from "@/core/grades";
import type { DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { daysBetween } from "@/lib/dates";
import { colorVar } from "@/ui/categories";
import { duration } from "@/ui/format";
import { COMPARE_MIN, compareByTime, dayAxis, gradeAxis, gradePoints, timeAxis, type Point } from "./chart";
import { decimal } from "./view";
import s from "./classes.module.css";

/** Room around the plot for the labels. */
const EDGE = { left: 40, right: 14, top: 12, bottom: 40 };
/** The tooltip stays this far from the sides, and flips under a dot this close to the top. */
const TIP_HALF = 90;
const TIP_ROOM = 80;

interface Props {
  book: Gradebook;
  snap: Snapshot;
  today: DateKey;
  others: boolean;
  onOthers: (on: boolean) => void;
  onOpen: (assignmentId: ID) => void;
}

/** Each graded assignment as a dot: its grade against the time worked on it, or against its date. */
export default function GradeChart({ book, snap, today, others, onOthers, onOpen }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [by, setBy] = useState<"time" | "date">("time");
  const [type, setType] = useState<ID | null>(null);
  const [tip, setTip] = useState<ID | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const points = gradePoints(snap).filter((p) => by === "date" || p.minutes > 0);
  const mine = (p: Point) => p.classId === book.id;
  const types = snap.taskTypes.filter((t) => points.some((p) => mine(p) && p.typeId === t.id));
  const chosen = types.find((t) => t.id === type);
  const shown = points.filter((p) => (!chosen || p.typeId === chosen.id) && (others || mine(p)));
  const drawn = [...shown.filter((p) => !mine(p)), ...shown.filter(mine)]; // this class on top
  const compared = chosen ? compareByTime(drawn) : null;

  const width = Math.max(0, size.w - EDGE.left - EDGE.right);
  const height = Math.max(0, size.h - EDGE.top - EDGE.bottom);
  const grades = gradeAxis(drawn.map((p) => p.percent), book.goal);
  const across = by === "time" ? timeAxis(drawn.map((p) => p.minutes)) : dayAxis(drawn.length ? drawn.map((p) => p.day) : [today], today);
  const xAt = (v: number) => EDGE.left + ((v - across.from) / (across.to - across.from)) * width;
  const yAt = (v: number) => EDGE.top + (1 - (v - grades.from) / (grades.to - grades.from)) * height;
  const x = (p: Point) => xAt(by === "time" ? p.minutes / 60 : daysBetween(today, p.day));
  const hovered = drawn.find((p) => p.id === tip);
  const bottom = EDGE.top + height;
  const right = EDGE.left + width;

  return (
    <>
      <div className={s.chips}>
        <button type="button" className={s.chip} aria-pressed={by === "time"} onClick={() => setBy("time")}>Time spent</button>
        <button type="button" className={s.chip} aria-pressed={by === "date"} onClick={() => setBy("date")}>Date</button>
        <span className={s.grow} />
        <button type="button" className={s.chip} aria-pressed={others} onClick={() => onOthers(!others)}>Other classes</button>
      </div>
      {types.length > 0 && (
        <div className={s.chips} role="group" aria-label="Task type">
          <button type="button" className={s.chip} aria-pressed={!chosen} onClick={() => setType(null)}>All types</button>
          {types.map((t) => <button key={t.id} type="button" className={s.chip} aria-pressed={chosen?.id === t.id} onClick={() => setType(t.id)}>{t.name}</button>)}
        </div>
      )}

      <div className={s.chart} ref={box}>
        {drawn.length === 0 ? (
          <p className={s.empty}>{by === "time" ? "Nothing to draw yet. A dot appears for each graded assignment you tracked time on." : "Nothing to draw yet. A dot appears for each grade."}</p>
        ) : size.w > 0 && (
          <svg role="group" aria-label={`Grade against ${by === "time" ? "hours worked" : "due date"}`}>
            {grades.ticks.map((t) => (
              <g key={t.at}>
                <line className={s.gridLine} x1={EDGE.left} x2={right} y1={yAt(t.at)} y2={yAt(t.at)} />
                <text x={EDGE.left - 8} y={yAt(t.at) + 4} textAnchor="end">{t.label}</text>
              </g>
            ))}
            {across.ticks.map((t) => <text key={t.at} x={xAt(t.at)} y={bottom + 17} textAnchor="middle">{t.label}</text>)}
            <text x={right} y={bottom + 34} textAnchor="end">{by === "time" ? "Hours worked" : "Due date"}</text>
            {book.goal !== undefined && (
              <g>
                <line className={s.goalRule} x1={EDGE.left} x2={right} y1={yAt(book.goal)} y2={yAt(book.goal)} />
                <text x={right} y={yAt(book.goal) - 6} textAnchor="end">Goal {decimal(book.goal)}%</text>
              </g>
            )}
            {drawn.map((p) => (
              <g key={p.id} className={s.dot} role="button" tabIndex={0} aria-label={`${p.title}, ${p.className}: ${decimal(p.percent)}%, ${duration(p.minutes)}. Open details.`}
                onMouseEnter={() => setTip(p.id)} onMouseLeave={() => setTip(null)} onFocus={() => setTip(p.id)} onBlur={() => setTip(null)} onClick={() => onOpen(p.id)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(p.id); } }}>
                <circle cx={x(p)} cy={yAt(p.percent)} r={14} fill="transparent" />
                <circle className={s.dotMark} cx={x(p)} cy={yAt(p.percent)} r={mine(p) ? 6 : 4.5} fill={colorVar(mine(p) ? book.color : "none")} fillOpacity={mine(p) ? 1 : 0.5} />
              </g>
            ))}
          </svg>
        )}
        {hovered && (
          <div className={s.tip} aria-hidden="true" data-below={yAt(hovered.percent) < TIP_ROOM}
            style={{ left: Math.min(Math.max(x(hovered), TIP_HALF), size.w - TIP_HALF), top: yAt(hovered.percent) }}>
            <b>{decimal(hovered.percent)}%</b>
            {hovered.title}{mine(hovered) ? "" : `, ${hovered.className}`}
            <br />
            {hovered.minutes ? duration(hovered.minutes) : "No time tracked"}
          </div>
        )}
      </div>

      {others && (
        <div className={s.legend}>
          <span><i style={{ background: colorVar(book.color) }} />{book.name}</span>
          <span><i style={{ background: colorVar("none"), opacity: 0.5 }} />Other classes</span>
        </div>
      )}
      {drawn.length > 0 && (compared && chosen ? (
        <p className={s.finding}>
          {chosen.name}, over {duration(compared.minutes)}: <strong>{decimal(compared.longer.average)}%</strong> on average ({compared.longer.count}).{" "}
          {duration(compared.minutes)} or less: <strong>{decimal(compared.shorter.average)}%</strong> ({compared.shorter.count}). A few grades are only a hint.
        </p>
      ) : types.length > 0 && (
        <p className={`${s.finding} ${s.quietText}`}>
          {!chosen ? "Pick one type to compare your longer and shorter ones." : `It takes ${COMPARE_MIN} graded ones with different times to compare.${others ? "" : " Turn on Other classes to count theirs too."}`}
        </p>
      ))}
    </>
  );
}
