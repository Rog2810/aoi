"use client";
import { useRouter } from "next/navigation";
import { EXTEND_MINUTES, PAUSE_LIMIT_MINUTES } from "@/core/timer";
import { hm } from "@/ui/format";
import { Button, Panel, Tag } from "@/ui/parts";
import { clockText, useSession } from "@/features/timer/useSession";
import s from "./home.module.css";

const R = 52;
const C = 2 * Math.PI * R;

/** The current session, larger than the strip in the top bar (which hides on Home): a ring of progress and the controls. */
export default function SessionWidget() {
  const { view: v, extras } = useSession();
  const router = useRouter();

  if (!v) {
    return (
      <Panel title="Session" id="home-session" code="04 / RUN" guide="session" style={{ gridArea: "session" }}>
        <div className={s.emptyBox}>
          <span>Nothing queued for today. Place sessions on the timebox and they line up here.</span>
          <Button onClick={() => router.push("/timebox")}>Open Timebox</Button>
        </div>
        {extras}
      </Panel>
    );
  }

  const done = v.plannedSeconds ? Math.min(1, v.seconds / v.plannedSeconds) : 0;
  const left = clockText(v.plannedSeconds - v.seconds);
  const sess = v.item.session;
  const ringCls = [s.ring, v.running && s.run, v.due && s.dueRing].filter(Boolean).join(" ");

  return (
    <Panel title="Session" id="home-session" code="04 / RUN" guide="session" style={{ gridArea: "session" }}>
      <div className={s.ses2}>
        <div className={ringCls} role="progressbar" aria-label="Session progress" aria-valuemin={0} aria-valuemax={sess.plannedMinutes} aria-valuenow={v.worked} aria-valuetext={`${left} left`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle className={s.trk} cx="60" cy="60" r={R} fill="none" strokeWidth="7" />
            <circle className={s.arc} cx="60" cy="60" r={R} fill="none" strokeWidth="7" strokeDasharray={C.toFixed(1)} strokeDashoffset={(C * (1 - done)).toFixed(1)} />
          </svg>
          <div className={s.rt} aria-hidden="true"><b>{left}</b><span>{v.due ? "Time's up" : v.running ? "Running" : "Left"}</span></div>
        </div>
        <div className={s.si}>
          <span><Tag>{v.state === "Up next" ? "Up next" : "Current"}</Tag></span>
          <span className={s.st}>{v.name(sess)}</span>
          <span className={s.meta}>{v.where}</span>
          <span className={`${s.meta} ${v.nudge ? s.nudge : ""}`}>
            {v.nudge ? `Paused ${Math.floor((v.pausedMinutes ?? 0) / 5) * 5} min · ends by itself at ${PAUSE_LIMIT_MINUTES}` : `${v.worked} of ${sess.plannedMinutes} min worked`}
          </span>
        </div>
      </div>
      <div className={s.row}>
        {v.due ? (
          <>
            <Button variant="primary" icon="plus" onClick={v.keep}>Keep working +{EXTEND_MINUTES}</Button>
            {v.sameNext && <Button onClick={v.next}>Next: S{v.sameNextNumber}</Button>}
            <Button onClick={v.finish}>Finish</Button>
          </>
        ) : (
          <>
            <Button variant="primary" icon={v.running ? "pause" : "play"} onClick={v.toggle}>{v.startLabel}</Button>
            <Button onClick={v.skip}>Skip</Button>
            <Button onClick={v.finish}>Finish</Button>
          </>
        )}
      </div>
      {v.after && (
        <div className={s.next}>
          <Tag soft>Next</Tag>
          <span>{v.name(v.after.session)}{v.after.slot ? ` · ${hm(v.after.slot.startMinute)}` : ""}</span>
        </div>
      )}
      {extras}
    </Panel>
  );
}
