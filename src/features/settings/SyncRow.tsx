"use client";
import { useState, type FormEvent } from "react";
import { GOOGLE_CLIENT_ID } from "@/store/supabase";
import { useSync } from "@/store/syncReact";
import { Button, Dialog, Field, FieldError, formStyles } from "@/ui/parts";
import GoogleButton from "./GoogleButton";
import { SaveFirst } from "./useBackup";
import type { Notice } from "./useLabelActions";
import { syncText } from "./view";
import s from "./settings.module.css";

/** The Data panel's first row: signing in to sync, how it's going, and signing out. */
export default function SyncRow({ onNotice, onSave }: { onNotice: Notice; onSave: () => void }) {
  const sync = useSync();
  const [open, setOpen] = useState<"signIn" | "signOut" | null>(null);
  const close = () => setOpen(null);
  const signedIn = sync.account !== null;
  const finish = (message: string) => {
    close();
    onNotice(message);
  };

  return (
    <>
      <div className={`${s.dataRow} ${sync.problem ? s.warn : ""}`}>
        <b>Sync</b>
        <span className={s.syncButtons}>
          {signedIn && <Button size="small" onClick={() => setOpen("signOut")}>Sign out…</Button>}
          {signedIn
            ? <Button size="small" disabled={sync.busy} onClick={sync.syncNow}>Sync now</Button>
            : <Button size="small" disabled={!sync.available} onClick={() => setOpen("signIn")}>Sign in…</Button>}
        </span>
        <p className={`${s.help} ${s.syncHelp}`} role="status">{syncText(sync)}</p>
      </div>
      <Dialog open={open === "signIn"} title="Sign in to sync" onClose={close}>
        <SignIn onClose={close} onDone={() => finish("Signed in. Syncing now.")} />
      </Dialog>
      <Dialog open={open === "signOut"} title="Sign out?" onClose={close}>
        <SignOut onClose={close} onDone={finish} />
      </Dialog>
      {/* Not while the sign-in dialog is still fading out over it. */}
      <Dialog open={sync.other !== null && open === null} title="This browser has someone else’s data" onClose={() => void sync.signOut()}>
        <OtherData onSave={onSave} onDone={() => onNotice("Removed. Loading your data now.")} />
      </Dialog>
    </>
  );
}

/** The Data panel's last row while signed in: deleting the account, next to the other thing that can't be undone. */
export function DeleteAccountRow({ onNotice }: { onNotice: Notice }) {
  const signedIn = useSync().account !== null;
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      {signedIn && (
        <div className={s.dataRow}>
          <b>Delete account</b>
          <Button size="small" variant="danger" onClick={() => setOpen(true)}>Delete…</Button>
          <p className={s.help}>Deletes your account and everything stored online. What’s on this device stays.</p>
        </div>
      )}
      <Dialog open={open} title="Delete your account?" onClose={close}>
        <DeleteAccount onClose={close} onDone={() => { close(); onNotice("Account deleted. Your data is still on this device."); }} />
      </Dialog>
    </>
  );
}

/** With Google where that is set up, which also makes new accounts; otherwise with an email and password. */
function SignIn({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { signIn, signInWithGoogle } = useSync();
  const [withEmail, setWithEmail] = useState(GOOGLE_CLIENT_ID === "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [waiting, setWaiting] = useState(false);
  const act = async (attempt: Promise<string | null>) => {
    setWaiting(true);
    setError(undefined);
    const problem = await attempt;
    setWaiting(false);
    if (problem) setError(problem);
    else onDone();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return setError("Enter your email and password.");
    void act(signIn(email.trim(), password));
  };
  const combined = <p>What’s on this device is combined with what’s already synced. Nothing is replaced.</p>;

  if (!withEmail)
    return (
      <div className={formStyles.form}>
        <p>Keeps Aoi the same on all your devices. If you’re new, this makes your account too.</p>
        {combined}
        <GoogleButton onToken={(token, nonce) => void act(signInWithGoogle(token, nonce))} />
        {waiting && <p role="status">Signing in…</p>}
        {error && <FieldError>{error}</FieldError>}
        <p className={s.help}>Your data is stored online by the person who runs this copy of Aoi. They could open it; other people who use it can’t. Without an account, it stays only in this browser.</p>
        <div className={formStyles.actions}>
          <Button onClick={() => { setError(undefined); setWithEmail(true); }}>Use email and password</Button>
        </div>
      </div>
    );
  return (
    <form className={formStyles.form} onSubmit={submit} noValidate>
      {combined}
      <Field label="Email" id="sync-email">
        {(p) => <input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus />}
      </Field>
      <Field label="Password" id="sync-password">
        {(p) => <input {...p} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />}
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        {GOOGLE_CLIENT_ID ? <Button onClick={() => { setError(undefined); setWithEmail(false); }}>Back</Button> : <Button onClick={onClose}>Cancel</Button>}
        <Button type="submit" variant="primary" disabled={waiting}>{waiting ? "Signing in…" : "Sign in"}</Button>
      </div>
    </form>
  );
}

function SignOut({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const { signOut, signOutAndRemove } = useSync();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setWaiting(true);
    setError(null);
    const problem = await signOutAndRemove();
    setWaiting(false);
    if (problem) setError(problem);
    else onDone("Signed out, and your data is removed from this browser.");
  };
  const leave = async () => {
    setWaiting(true);
    await signOut();
    onDone("Signed out. Your data is still on this device.");
  };
  return (
    <div className={formStyles.form}>
      <p>Your synced copy stays online for when you sign in again.</p>
      <p>On a shared computer, remove your data from this browser too. That includes your settings and layouts.</p>
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={waiting} onClick={() => void remove()}>Sign out and remove</Button>
        <Button variant="primary" disabled={waiting} onClick={() => void leave()}>Sign out</Button>
      </div>
    </div>
  );
}

/** Asks to type DELETE, since the account can't be brought back. */
function DeleteAccount({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { account, deleteAccount } = useSync();
  const [typed, setTyped] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (typed.trim().toUpperCase() !== "DELETE") return;
    setWaiting(true);
    setError(null);
    const problem = await deleteAccount();
    setWaiting(false);
    if (problem) setError(problem);
    else onDone();
  };
  return (
    <form className={formStyles.form} onSubmit={(e) => void submit(e)} noValidate>
      <p>This deletes the account {account} and everything it stored online, and turns off your calendar link. If Google Calendar is connected, the “Aoi” calendar there is deleted too.</p>
      <p>What’s on your devices stays on them, but they stop syncing. You can make a new account later.</p>
      <Field label="Type DELETE to confirm" id="delete-account">
        {(p) => <input {...p} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" autoComplete="off" autoFocus />}
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="danger" disabled={waiting || typed.trim().toUpperCase() !== "DELETE"}>{waiting ? "Deleting…" : "Delete account"}</Button>
      </div>
    </form>
  );
}

/** Two people on one browser. Combining would put one's data in the other's account, so it's one or the other. */
function OtherData({ onSave, onDone }: { onSave: () => void; onDone: () => void }) {
  const { other, signOut } = useSync();
  const [error, setError] = useState<string | null>(null);
  if (!other) return null;
  const replace = async () => {
    const problem = await other.replace();
    if (problem) setError(problem);
    else onDone();
  };
  return (
    <div className={formStyles.form}>
      <p>It was last synced {other.previous ? <>with <strong>{other.previous}</strong></> : "with another account"}. You’re signing in as <strong>{other.email}</strong>.</p>
      <p>To keep the two apart, Aoi removes that data from this browser and loads yours. What was synced stays online. Changes that weren’t synced are lost, so back up first if they matter.</p>
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={() => void signOut()}>Cancel</Button>
        <SaveFirst onSave={onSave} />
        <Button variant="danger" onClick={() => void replace()}>Remove and continue</Button>
      </div>
    </div>
  );
}
