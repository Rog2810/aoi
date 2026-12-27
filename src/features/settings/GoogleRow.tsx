"use client";
import { useEffect, useState } from "react";
import { useSync } from "@/store/syncReact";
import { Button, Dialog, FieldError, formStyles } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { googleText } from "./view";
import s from "./settings.module.css";

/** The Data panel's row for sending events straight to Google Calendar: connecting, how it's going, and disconnecting. */
export default function GoogleRow({ onNotice }: { onNotice: Notice }) {
  const { account, google } = useSync();
  const [open, setOpen] = useState<"connect" | "disconnect" | null>(null);
  const signedIn = account !== null;
  const { status, busy, news, clearNews } = google;
  const connected = status?.connected ?? false;
  const lost = status?.lost ?? false;
  const attention = signedIn && Boolean(lost || status?.problem);

  // What came of the visit to Google, which left the page and came back.
  useEffect(() => {
    if (!news) return;
    onNotice(news.message, news.ok ? "info" : "error");
    clearNews();
  }, [news, clearNews, onNotice]);

  return (
    <div className={`${s.dataRow} ${attention ? s.warn : ""}`}>
      <b>Google Calendar</b>
      <span className={s.syncButtons}>
        {(connected || lost) && <Button size="small" disabled={busy} onClick={() => setOpen("disconnect")}>Disconnect…</Button>}
        {!connected && <Button size="small" disabled={!signedIn || busy || status === undefined} onClick={() => setOpen("connect")}>{lost ? "Reconnect…" : "Connect…"}</Button>}
      </span>
      <p className={s.help} role="status">{googleText(signedIn, status, busy)}</p>
      <Dialog open={open === "connect"} title="Connect Google Calendar" onClose={() => setOpen(null)}>
        <Connect onClose={() => setOpen(null)} />
      </Dialog>
      <Dialog open={open === "disconnect"} title="Disconnect Google Calendar?" onClose={() => setOpen(null)}>
        <Disconnect onClose={() => setOpen(null)} onDone={() => { setOpen(null); onNotice("Google Calendar disconnected."); }} />
      </Dialog>
    </div>
  );
}

function Connect({ onClose }: { onClose: () => void }) {
  const { google, calendar } = useSync();
  const { waiting, error, act } = useAct(google.connect);
  return (
    <div className={formStyles.form}>
      <p>Aoi adds a calendar called “Aoi” to your Google Calendar and sends your events there as you change them.</p>
      <p>It only asks to use calendars it makes itself. It can’t see your other calendars, your email or your files.</p>
      {calendar.link && <p>Your calendar link is on. If you added it to Google, remove that calendar there, or your events show twice.</p>}
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={waiting} onClick={() => void act()}>{waiting ? "Opening Google…" : "Continue to Google"}</Button>
      </div>
    </div>
  );
}

function Disconnect({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { google } = useSync();
  const { waiting, error, act } = useAct(google.disconnect, onDone);
  return (
    <div className={formStyles.form}>
      <p>
        {google.status?.lost
          ? "Aoi forgets the connection. It can’t reach Google any more, so delete the “Aoi” calendar there yourself if you don’t want it."
          : "This deletes the “Aoi” calendar from Google, with everything in it, and Aoi forgets its key. Your events stay in Aoi."}
      </p>
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={waiting} onClick={() => void act()}>{waiting ? "Disconnecting…" : "Disconnect"}</Button>
      </div>
    </div>
  );
}

/** Runs something that resolves to a message when it didn't work. */
function useAct(run: () => Promise<string | null>, onDone?: () => void) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async () => {
    setWaiting(true);
    setError(null);
    const problem = await run();
    if (!problem && !onDone) return; // on its way to Google
    setWaiting(false);
    if (problem) setError(problem);
    else onDone?.();
  };
  return { waiting, error, act };
}
