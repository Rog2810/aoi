"use client";
import { useState, type FormEvent } from "react";
import { useSync } from "@/store/syncReact";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { syncText } from "./view";
import s from "./settings.module.css";

/** The Data panel's first row: signing in to sync, how it's going, and signing out. */
export default function SyncRow({ onNotice }: { onNotice: Notice }) {
  const sync = useSync();
  const [asking, setAsking] = useState(false);
  const leave = async () => {
    await sync.signOut();
    onNotice("Signed out. Your data is still on this device.");
  };
  const signedIn = sync.account !== null;

  return (
    <div className={`${s.dataRow} ${sync.problem ? s.warn : ""}`}>
      <b>Sync</b>
      <span className={s.syncButtons}>
        {signedIn && <Button size="small" onClick={() => void leave()}>Sign out</Button>}
        {signedIn
          ? <Button size="small" disabled={sync.busy} onClick={sync.syncNow}>Sync now</Button>
          : <Button size="small" disabled={!sync.available} onClick={() => setAsking(true)}>Sign in…</Button>}
      </span>
      <p className={`${s.help} ${s.syncHelp}`} role="status">{syncText(sync)}</p>
      <Dialog open={asking} title="Sign in to sync" onClose={() => setAsking(false)}>
        <SignIn onClose={() => setAsking(false)} onDone={() => { setAsking(false); onNotice("Signed in. Syncing now."); }} />
      </Dialog>
    </div>
  );
}

function SignIn({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { signIn } = useSync();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [waiting, setWaiting] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return setError("Enter your email and password.");
    setWaiting(true);
    const problem = await signIn(email.trim(), password);
    setWaiting(false);
    if (problem) setError(problem);
    else onDone();
  };

  return (
    <form className={formStyles.form} onSubmit={(e) => void submit(e)} noValidate>
      <p>What’s on this device is combined with what’s already synced. Nothing is replaced.</p>
      <Field label="Email" id="sync-email">
        {(p) => <input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus />}
      </Field>
      <Field label="Password" id="sync-password">
        {(p) => <input {...p} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />}
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={waiting}>{waiting ? "Signing in…" : "Sign in"}</Button>
      </div>
    </form>
  );
}
