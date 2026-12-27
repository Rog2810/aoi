"use client";
import { useState } from "react";
import { useSync } from "@/store/syncReact";
import { Button, Dialog, FieldError, formStyles } from "@/ui/parts";
import type { Notice } from "./useLabelActions";
import { calendarText } from "./view";
import s from "./settings.module.css";

/** Google Calendar's page for subscribing to a link. Its phone app doesn't have one. */
const GOOGLE_ADD = "https://calendar.google.com/calendar/u/0/r/settings/addbyurl";

/** The Data panel's row for the link that shows Aoi's events in Google Calendar and other calendar apps. */
export default function CalendarRow({ onNotice }: { onNotice: Notice }) {
  const { account, calendar } = useSync();
  const [open, setOpen] = useState(false);
  const known = account !== null && calendar.link !== undefined;
  return (
    <div className={s.dataRow}>
      <b>Calendar link</b>
      <Button size="small" disabled={!known} onClick={() => setOpen(true)}>{calendar.link ? "Show link…" : "Set up…"}</Button>
      <p className={s.help}>{calendarText(account !== null, calendar.link)}</p>
      <Dialog open={open && known} title="Calendar link" onClose={() => setOpen(false)}>
        <LinkDialog onClose={() => setOpen(false)} onNotice={onNotice} />
      </Dialog>
    </div>
  );
}

function LinkDialog({ onClose, onNotice }: { onClose: () => void; onNotice: Notice }) {
  const { calendar } = useSync();
  const [asking, setAsking] = useState<"renew" | "turnOff" | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (what: "turnOn" | "renew" | "turnOff") => {
    setWaiting(true);
    setError(null);
    const problem = await calendar[what]();
    setWaiting(false);
    if (problem) return setError(problem);
    setAsking(null);
    if (what === "renew") onNotice("New link made. The old one no longer works.");
    if (what === "turnOff") {
      onClose();
      onNotice("Calendar link turned off.");
    }
  };
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      onNotice("Link copied.");
    } catch {
      setError("Aoi couldn’t copy it. Select the link and copy it yourself.");
    }
  };

  if (asking) {
    return (
      <div className={formStyles.form}>
        <p>{asking === "renew" ? "The link you have now stops working. Any calendar that uses it needs the new one." : "The link stops working and your events are taken offline. Your synced data stays."} Calendars that already added it may show old events until you remove it there.</p>
        {error && <FieldError>{error}</FieldError>}
        <div className={formStyles.actions}>
          <Button onClick={() => { setAsking(null); setError(null); }}>Cancel</Button>
          <Button variant="danger" disabled={waiting} onClick={() => void act(asking)}>{asking === "renew" ? "Make a new link" : "Turn off"}</Button>
        </div>
      </div>
    );
  }
  if (!calendar.link) {
    return (
      <div className={formStyles.form}>
        <p>Aoi makes a private link to your events and keeps it up to date. Add it once to a calendar app that can subscribe to links, such as Apple Calendar, and your events show up there, repeats included.</p>
        <p>Anyone who has the link can read your events and their notes, so don’t share it. You can replace it or turn it off at any time.</p>
        {error && <FieldError>{error}</FieldError>}
        <div className={formStyles.actions}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={waiting} onClick={() => void act("turnOn")}>{waiting ? "Creating…" : "Create link"}</Button>
        </div>
      </div>
    );
  }
  const link = calendar.link;
  return (
    <div className={formStyles.form}>
      <div className={s.linkBox}>
        <input readOnly value={link} aria-label="Calendar link" onFocus={(e) => e.target.select()} />
        <Button variant="primary" onClick={() => void copy(link)}>Copy</Button>
      </div>
      <ol className={s.steps}>
        <li>Copy the link.</li>
        <li>On a computer, open <a href={GOOGLE_ADD} target="_blank" rel="noreferrer">Google Calendar’s “From URL” page</a>.</li>
        <li>Paste the link and choose <strong>Add calendar</strong>. It then shows on your phone too.</li>
      </ol>
      <p className={s.help}>Google looks for changes on its own schedule, so a new event can take up to a day to show there. Connecting Google Calendar in Settings is faster. Anyone who has the link can read your events and their notes.</p>
      {error && <FieldError>{error}</FieldError>}
      <div className={formStyles.actions}>
        <Button onClick={() => setAsking("renew")}>Replace link…</Button>
        <Button variant="danger" onClick={() => setAsking("turnOff")}>Turn off…</Button>
      </div>
    </div>
  );
}
