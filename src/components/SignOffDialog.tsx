"use client";
import { useState, type FormEvent } from "react";
import { adjustmentNote, parseSignOffMinutes } from "@/lib/signoff";
import Modal from "./Modal";
import { useSessionTimer, type SignOff } from "./SessionTimerProvider";
import styles from "./pages.module.css";

const SUBMIT: Record<SignOff["kind"], string> = { finish: "Sign off", next: "Sign off and continue", split: "Save and skip" };

function Form({ so, onConfirm, onCancel }: { so: SignOff; onConfirm: (minutes: number) => void; onCancel: () => void }) {
  const [value, setValue] = useState(so.timerMinutes > 0 ? String(so.timerMinutes) : "");
  const [error, setError] = useState("");
  const minutes = parseSignOffMinutes(value);
  const note = minutes !== null ? adjustmentNote(so.timerMinutes, minutes) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (minutes === null) return setError("Enter whole minutes from 1 to 1440.");
    onConfirm(minutes);
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <p><strong>{so.title}, session {so.number}</strong></p>
      <p>
        {so.timerMinutes > 0 ? `The timer recorded ${so.timerMinutes} min.` : "The timer recorded under a minute."} Planned: {so.session.plannedMinutes} min.
      </p>
      {so.kind === "split" && <p className={styles.muted}>Skipping saves this time as its own completed session and keeps the rest of the planned time for later.</p>}
      <label>
        Time worked (minutes)
        <input
          inputMode="numeric"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "signoff-err" : "signoff-hint"}
        />
      </label>
      <p id="signoff-hint" className={styles.muted}>Forgot to press Resume, or kept working while paused? Enter the time you really worked.</p>
      {note && <p role="status">{note}</p>}
      {error && <div id="signoff-err" className={styles.err} role="alert">⚠ {error}</div>}
      <div className={styles.row}>
        <button type="submit">{SUBMIT[so.kind]}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Asks for the final hours whenever the person finishes a session. Lives in the layout, so it works from any page. */
export default function SignOffDialog() {
  const t = useSessionTimer();
  const so = t.signOff;
  return (
    <Modal open={so !== null} title="Sign off on your time" onClose={t.cancelSignOff}>
      {so && <Form key={`${so.session.id}-${so.kind}`} so={so} onConfirm={t.confirmSignOff} onCancel={t.cancelSignOff} />}
    </Modal>
  );
}
