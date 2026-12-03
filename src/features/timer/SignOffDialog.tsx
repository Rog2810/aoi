"use client";
import { useState, type FormEvent } from "react";
import { Button, Dialog, Field, formStyles } from "@/ui/parts";
import s from "./timer.module.css";

/** Why the person is signing off: finishing, finishing and going to the task's next session, or skipping after some work. */
export type SignOffKind = "finish" | "next" | "skip";
export interface SignOffRequest { kind: SignOffKind; title: string; planned: number; timerMinutes: number }

const SUBMIT: Record<SignOffKind, string> = { finish: "Sign off", next: "Sign off and continue", skip: "Save and skip" };

/** The minutes typed, or null unless it is a whole number from 1 to 1440. */
export function parseMinutes(raw: string): number | null {
  const v = raw.trim();
  if (!/^\d{1,4}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 && n <= 1440 ? n : null;
}

/**
 * Asks for the real minutes worked before anything is saved as done, prefilled with the timer's figure.
 * A different value is fine (forgot to resume, kept working while paused); both numbers are kept.
 */
export default function SignOffDialog({ request, onConfirm, onCancel }: { request: SignOffRequest | null; onConfirm: (minutes: number) => Promise<string | null>; onCancel: () => void }) {
  return (
    <Dialog open={request !== null} title="Sign off on your time" onClose={onCancel}>
      {request && <Form key={`${request.title}-${request.kind}`} r={request} onConfirm={onConfirm} onCancel={onCancel} />}
    </Dialog>
  );
}

function Form({ r, onConfirm, onCancel }: { r: SignOffRequest; onConfirm: (minutes: number) => Promise<string | null>; onCancel: () => void }) {
  const [value, setValue] = useState(r.timerMinutes > 0 ? String(r.timerMinutes) : "");
  const [error, setError] = useState<string>();
  const minutes = parseMinutes(value);
  const diff = minutes !== null && minutes !== r.timerMinutes ? minutes - r.timerMinutes : 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (minutes === null) return setError("Enter whole minutes from 1 to 1440.");
    const problem = await onConfirm(minutes);
    if (problem) setError(problem);
  };

  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      <p className={s.big}>{r.title}</p>
      <p className={s.note}>
        {r.timerMinutes > 0 ? `The timer recorded ${r.timerMinutes} min` : "The timer recorded under a minute"} of {r.planned} planned.
        {r.kind === "skip" && " Skipping keeps this time as its own finished session and leaves the rest for later."}
      </p>
      <Field label="Time worked (minutes)" id="so-min" error={error}>
        {(p) => <input {...p} inputMode="numeric" autoFocus onFocus={(e) => e.currentTarget.select()} value={value} onChange={(e) => { setValue(e.target.value); setError(undefined); }} />}
      </Field>
      <p className={s.note}>Forgot to press resume, or kept working while paused? Enter the time you really worked.</p>
      {diff !== 0 && <p className={s.diff} role="status">{Math.abs(diff)} min {diff > 0 ? "more" : "less"} than the timer. Both numbers are kept.</p>}
      <div className={formStyles.actions}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" icon="check">{SUBMIT[r.kind]}</Button>
      </div>
    </form>
  );
}
