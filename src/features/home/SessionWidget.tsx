"use client";
import { useRouter } from "next/navigation";
import { memo, type ReactNode } from "react";
import { EXTEND_MINUTES, PAUSE_LIMIT_MINUTES } from "@/core/timer";
import { hm } from "@/ui/format";
import { Button, Panel, Tag } from "@/ui/parts";
import { useSnapshot } from "@/store/react";
import { useResolvedLook } from "@/ui/themes/useLook";
import type { Mode } from "@/ui/themes/registry";
import { clockText, useSession } from "@/features/timer/useSession";
import s from "./home.module.css";

const R = 52;
const C = 2 * Math.PI * R;

/** The orbit's sizes, in the 120-unit drawing: a circle at night, a half circle over a horizon by day. */
const OR = 48;
const OC = 2 * Math.PI * OR;
const HALF = Math.PI * OR;
const HORIZON = 86;

/**
 * Constellation's timer. At night a star travels round an orbit as the session runs; by day a sun rises from the
 * left of a horizon, peaks halfway through and sets on the right at the end. `done` is 0-1.
 */
function Orbit({ mode, done, children }: { mode: Mode; done: number; children: ReactNode }) {
  const a = done * (mode === "dark" ? 2 * Math.PI : Math.PI);
  const head = mode === "dark"
    ? { x: 60 + OR * Math.sin(a), y: 60 - OR * Math.cos(a) }
    : { x: 60 - OR * Math.cos(a), y: HORIZON - OR * Math.sin(a) };
  return (
    <>
      {mode === "dark" ? (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className={s.otrk} cx="60" cy="60" r={OR} fill="none" strokeWidth="1.5" />
          <circle className={s.obar} cx="60" cy="60" r={OR} fill="none" strokeWidth="3" strokeLinecap="round"
            strokeDasharray={OC.toFixed(1)} strokeDashoffset={(OC * (1 - done)).toFixed(1)} transform="rotate(-90 60 60)" />
        </svg>
      ) : (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path className={s.ohz} d={`M2 ${HORIZON}H118`} fill="none" />
          <path className={s.otrk} d={`M12 ${HORIZON}A${OR} ${OR} 0 0 1 108 ${HORIZON}`} fill="none" strokeWidth="1.5" strokeDasharray="2 4" />
          <path className={`${s.obar} ${s.obarDay}`} d={`M12 ${HORIZON}A${OR} ${OR} 0 0 1 108 ${HORIZON}`} fill="none" strokeWidth="3" strokeLinecap="round"
            strokeDasharray={HALF.toFixed(1)} strokeDashoffset={(HALF * (1 - done)).toFixed(1)} />
        </svg>
      )}
      <span className={`${s.ohead} ${mode === "dark" ? s.star : s.sun}`} style={{ left: `${(head.x / 120) * 100}%`, top: `${(head.y / 120) * 100}%` }} aria-hidden="true" />
      <div className={`${s.rt} ${s.ort} ${mode === "dark" ? "" : s.day}`} aria-hidden="true">{children}</div>
    </>
  );
}

/** The current session, larger than the strip in the top bar (which hides on Home): a ring of progress and the controls. */
export default memo(function SessionWidget() {
  const { view: v, extras } = useSession();
  const router = useRouter();
  const snap = useSnapshot();
  const { theme, mode } = useResolvedLook(snap?.settings);

  if (!v) {
    return (
      <Panel title="Session" id="home-session" guide="session" style={{ gridArea: "session" }}>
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
  const orbit = theme.timer === "orbit";
  const ringCls = [s.ring, orbit && s.orbit, v.running && s.run, v.due && s.dueRing].filter(Boolean).join(" ");
  const label = <><b>{left}</b><span>{v.due ? "Time's up" : v.running ? "Running" : "Left"}</span></>;

  return (
    <Panel title="Session" id="home-session" guide="session" style={{ gridArea: "session" }}>
      <div className={s.ses2}>
        <div className={ringCls} role="progressbar" aria-label="Session progress" aria-valuemin={0} aria-valuemax={sess.plannedMinutes} aria-valuenow={v.worked} aria-valuetext={`${left} left`}>
          {orbit ? (
            <Orbit mode={mode} done={done}>{label}</Orbit>
          ) : (
            <>
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle className={s.trk} cx="60" cy="60" r={R} fill="none" strokeWidth="7" />
                <circle className={s.arc} cx="60" cy="60" r={R} fill="none" strokeWidth="7" strokeDasharray={C.toFixed(1)} strokeDashoffset={(C * (1 - done)).toFixed(1)} />
              </svg>
              <div className={s.rt} aria-hidden="true">{label}</div>
            </>
          )}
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
});
