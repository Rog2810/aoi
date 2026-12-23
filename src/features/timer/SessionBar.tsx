"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ctx } from "@/core/command";
import { missedSessions, recentlyActive, stopAtTimeUp, tidyUp } from "@/core/commands/timer";
import { EXTEND_MINUTES, PAUSE_LIMIT_MINUTES, timerFace } from "@/core/timer";
import { flaggedTitle, type TitleFlag } from "@/lib/title";
import { useDispatch, useSnapshot } from "@/store/react";
import { hm } from "@/ui/format";
import { Button, Toast } from "@/ui/parts";
import { clockText, useSession } from "./useSession";
import s from "./timer.module.css";

/**
 * The session timer strip, inside the top bar on every page. With `hidden` (Home, or a layout with
 * the Session widget) it draws nothing but keeps its background jobs: it stops the clock at time-up, ends long
 * pauses, releases missed sessions, and flags the browser tab while paused or out of time.
 */
export default function SessionBar({ hidden = false }: { hidden?: boolean }) {
  const snap = useSnapshot();
  const dispatch = useDispatch();
  const { view, extras } = useSession();
  const [released, setReleased] = useState<string | null>(null);
  const clearReleased = useCallback(() => setReleased(null), []);

  const live = useRef(snap);
  live.current = snap;

  // Background tidy-up: on load, every 30 s and when the tab comes back into view.
  useEffect(() => {
    const check = () => {
      const cur = live.current;
      if (!cur) return;
      const at = new Date();
      const ctx: Ctx = { snap: cur, now: at, newId: () => "" };
      const f = timerFace(cur, at);
      if (f.running && f.due) void dispatch(stopAtTimeUp, undefined);
      const missed = recentlyActive(ctx) ? [] : missedSessions(ctx);
      const orphan = Boolean(cur.timer.sessionId && !f.session);
      if (missed.length || orphan || (f.pausedMinutes ?? 0) >= PAUSE_LIMIT_MINUTES) {
        void dispatch(tidyUp, undefined).then((r) => {
          if (!r.ok || !missed.length) return;
          const tasks = missed.filter((m) => m.ownerType === "task").length;
          const projects = missed.length - tasks;
          const parts = [tasks && `${tasks} session${tasks === 1 ? "" : "s"} you didn't get to went back to Unscheduled`, projects && `${projects} project session${projects === 1 ? "" : "s"} cleared`].filter(Boolean);
          setReleased(`${parts.join(". ")}.`);
        });
      }
    };
    check();
    const id = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [dispatch, Boolean(snap)]); // eslint-disable-line react-hooks/exhaustive-deps -- reads the data through a ref

  // Stop the clock the moment time is up (the background check is only every 30 s).
  const dueNow = Boolean(view?.running && view.due);
  useEffect(() => {
    if (dueNow) void dispatch(stopAtTimeUp, undefined);
  }, [dueNow, dispatch]);

  // Tab title flag while paused or out of time. It strips and re-applies, so flags never pile up.
  const flag: TitleFlag | null = view?.due && view.onTimer ? "due" : view?.nudge ? "paused" : null;
  useEffect(() => {
    const apply = () => {
      const want = flaggedTitle(document.title, flag);
      if (document.title !== want) document.title = want;
    };
    apply();
    const observer = new MutationObserver(apply); // Next.js rewrites the title on navigation
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = flaggedTitle(document.title, null);
    };
  }, [flag]);

  const releasedToast = released && <Toast message={released} onDone={clearReleased} />;
  if (hidden || !view) return <>{extras}{releasedToast}</>;

  const v = view;
  const left = clockText(v.plannedSeconds - v.seconds);
  return (
    <>
      <section className={[s.bar, v.running && s.running, v.due && s.due].filter(Boolean).join(" ")} aria-label="Session timer" data-session-bar="">
        <span className={s.tag}>{v.state}</span>
        <div className={s.what}>
          <span className={s.title}>{v.name(v.item.session)}</span>
          <span className={`${s.meta} ${v.nudge ? s.nudge : ""}`}>
            {v.nudge
              ? `Paused ${Math.floor((v.pausedMinutes ?? 0) / 5) * 5} min · it ends by itself after ${PAUSE_LIMIT_MINUTES} min paused`
              : `${v.where} · ${v.worked} of ${v.item.session.plannedMinutes} min`}
          </span>
        </div>
        {v.after && (
          <div className={s.next}>
            <small>Next</small>
            <span>{v.name(v.after.session)}</span>
            {v.after.slot && <b>{hm(v.after.slot.startMinute)}</b>}
          </div>
        )}
        <div className={s.clock} role="timer" aria-label={`${left} left`}>
          <b aria-hidden="true">{left}</b>
          <small aria-hidden="true">Left</small>
        </div>
        <div className={s.actions}>
          {v.due ? (
            <>
              <Button size="small" variant="primary" icon="plus" onClick={v.keep}>Keep working +{EXTEND_MINUTES}</Button>
              {v.sameNext && <Button size="small" className={s.optional} onClick={v.next}>Next: S{v.sameNextNumber}</Button>}
              <Button size="small" onClick={v.finish}>Finish</Button>
            </>
          ) : (
            <>
              <Button size="small" variant="primary" onClick={v.toggle}>{v.startLabel}</Button>
              <Button size="small" onClick={v.skip}>Skip</Button>
              <Button size="small" onClick={v.finish}>Finish</Button>
            </>
          )}
        </div>
        <span className={s.progress} style={{ width: `${v.plannedSeconds ? Math.min(100, (v.seconds / v.plannedSeconds) * 100) : 0}%` }} aria-hidden="true" />
      </section>
      {extras}
      {releasedToast}
    </>
  );
}
