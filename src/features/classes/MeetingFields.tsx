"use client";
import { useEffect, useRef } from "react";
import { MEETING_KINDS, type DateKey, type MeetingKind } from "@/core/model";
import { Button, Field, FieldError, formStyles } from "@/ui/parts";
import { DateInput, Select, TimeInput } from "@/ui/pickers";
import { kindName, weekdayChoices, type MeetingRow } from "./view";
import s from "./classes.module.css";

type Days = { firstDay: DateKey | ""; lastDay: DateKey | "" };

interface Props extends Days {
  rows: MeetingRow[];
  today: DateKey;
  weekStart: 0 | 1;
  errors: Record<string, string>;
  newKey: () => string;
  onRows: (rows: MeetingRow[]) => void;
  onDays: (change: Partial<Days>) => void;
}

/** The lectures, labs and tutorials in the class form: what it is, its day, times and room, and the days the class runs between. */
export default function MeetingFields({ rows, firstDay, lastDay, today, weekStart, errors, newKey, onRows, onDays }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  const change = (key: string, to: Partial<MeetingRow>) => onRows(rows.map((r) => (r.key === key ? { ...r, ...to } : r)));
  const add = (kind: MeetingKind) => {
    added.current = true;
    onRows([...rows, { key: newKey(), kind, weekday: "", start: "", end: "", place: "" }]);
  };
  // A new line starts on its day.
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.lastElementChild?.querySelector<HTMLElement>("[data-day] input")?.focus();
  }, [rows.length]);

  return (
    <>
      {rows.length > 0 && (
        <div ref={list} className={s.meetings}>
          {rows.map((r, i) => {
            const name = `${kindName(r.kind)}${rows.filter((x) => x.kind === r.kind).length > 1 ? ` ${rows.slice(0, i + 1).filter((x) => x.kind === r.kind).length}` : ""}`;
            const id = `cl-${r.key}`;
            return (
              <div key={r.key} className={s.meeting} role="group" aria-label={name}>
                <span>
                  <label className="sr-only" id={`${id}-kind-label`} htmlFor={`${id}-kind`}>{name}: what it is</label>
                  <Select id={`${id}-kind`} value={r.kind} options={MEETING_KINDS.map((k) => ({ value: k, label: kindName(k) }))} onChange={(k) => change(r.key, { kind: k as MeetingKind })} />
                </span>
                <span data-day="">
                  <label className="sr-only" id={`${id}-day-label`} htmlFor={`${id}-day`}>{name}: day</label>
                  <Select id={`${id}-day`} value={r.weekday} placeholder="Day" options={weekdayChoices(weekStart)} onChange={(weekday) => change(r.key, { weekday })} />
                </span>
                <span className={s.meetingTimes}>
                  <label className="sr-only" htmlFor={`${id}-start`}>{name}: start</label>
                  <TimeInput id={`${id}-start`} value={r.start} placeholder="10:00" onChange={(start) => change(r.key, { start })} />
                  <span aria-hidden="true">–</span>
                  <label className="sr-only" htmlFor={`${id}-end`}>{name}: end</label>
                  <TimeInput id={`${id}-end`} value={r.end} placeholder="11:20" onChange={(end) => change(r.key, { end })} />
                </span>
                <input className={`${s.input} ${s.meetingPlace}`} aria-label={`${name}: room (optional)`} placeholder="Room" autoComplete="off" value={r.place} onChange={(e) => change(r.key, { place: e.target.value })} />
                <Button icon="close" className={s.meetingRemove} aria-label={`Remove ${name}`} onClick={() => onRows(rows.filter((x) => x.key !== r.key))} />
              </div>
            );
          })}
        </div>
      )}
      <div className={s.chips}>
        {MEETING_KINDS.map((k) => <Button key={k} size="small" icon="plus" onClick={() => add(k)}>{kindName(k)}</Button>)}
      </div>
      {errors.meetings && <FieldError>{errors.meetings}</FieldError>}
      {rows.length > 0 && (
        <div className={formStyles.row}>
          <Field label="First day of class" id="cl-first" error={errors.firstDay}>
            {(p) => <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={firstDay} onChange={(v) => onDays({ firstDay: v })} today={today} weekStart={weekStart} />}
          </Field>
          <Field label="Last day of class" id="cl-last" error={errors.lastDay}>
            {(p) => <DateInput id={p.id} invalid={p["aria-invalid"]} describedBy={p["aria-describedby"]} value={lastDay} onChange={(v) => onDays({ lastDay: v })} today={today} weekStart={weekStart} />}
          </Field>
        </div>
      )}
    </>
  );
}
