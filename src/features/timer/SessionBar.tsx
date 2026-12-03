"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ctx, Result } from "@/core/command";
import { finishSession, keepWorking, missedSessions, pauseTimer, recentlyActive, skipSession, startTimer, stopAtTimeUp, tidyUp } from "@/core/commands/timer";
import { displayNumbers, slotsBySession } from "@/core/derive";
import type { Session } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { currentItem, EXTEND_MINUTES, nextOfSameOwner, PAUSE_LIMIT_MINUTES, PAUSE_NUDGE_MINUTES, timerFace, todaysQueue } from "@/core/timer";
import { flaggedTitle, type TitleFlag } from "@/lib/title";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { dayName, hm } from "@/ui/format";
import { Button, Toast } from "@/ui/parts";
import SignOffDialog, { type SignOffRequest } from "./SignOffDialog";
import s from "./timer.module.css";

type Pending = SignOffRequest & { sessionId: string; nextId?: string };
type Notice = { message: string; tone: "info" | "error" } | null;

const clockText = (seconds: number) => {
  const t = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};
const ownerTitle = (snap: Snapshot, x: Session) =>
  (x.ownerType === "task" ? snap.tasks.find((t) => t.id === x.ownerId)?.title : snap.projects.find((p) => p.id === x.ownerId)?.title) ?? "Removed item";

/**
 * The session timer, inside the top bar on every rebuilt page: the current session from today's queue, its clock and controls.
 * It also keeps things tidy in the background (stops the clock at time-up, ends long pauses, releases missed
 * sessions) and flags the browser tab while paused or out of time.
 */
export default function SessionBar() {
  const snap = useSnapshot();
  const clock = useClock();
  const dispatch = useDispatch();
  const [, setTick] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const say = (message: string, tone: "info" | "error" = "info") => setNotice({ message, tone });

  const live = useRef(snap);
  live.current = snap;
  const now = new Date();
  const face = snap ? timerFace(snap, now) : null;

  // Re-draw every second while running, and every 30 s while paused (for the nudge).
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), face?.running ? 1000 : 30_000);
    return () => clearInterval(id);
  }, [face?.running]);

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
          say(`${parts.join(". ")}.`);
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
  const dueNow = Boolean(face?.running && face.due);
  useEffect(() => {
    if (dueNow) void dispatch(stopAtTimeUp, undefined);
  }, [dueNow, dispatch]);

  const item = snap && clock ? currentItem(snap, clock.today) : undefined;
  const onTimer = Boolean(item && snap && snap.timer.sessionId === item.session.id);
  const seconds = item ? (onTimer && face ? face.seconds : item.session.workedMinutes * 60) : 0;
  const planned = item ? item.session.plannedMinutes * 60 : 0;
  const running = onTimer && Boolean(face?.running);
  const due = Boolean(item) && seconds >= planned;
  const paused = onTimer && !running && !due && (face?.pausedMinutes ?? 0) >= PAUSE_NUDGE_MINUTES;

  // Tab title flag while paused or out of time. It strips and re-applies, so flags never pile up.
  const flag: TitleFlag | null = due && onTimer ? "due" : paused ? "paused" : null;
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

  const dialog = (
    <SignOffDialog
      request={pending}
      onCancel={() => setPending(null)} // the session stays paused; Resume carries on
      onConfirm={async (minutes) => {
        if (!pending) return null;
        const r = pending.kind === "skip"
          ? await dispatch(skipSession, { sessionId: pending.sessionId, minutes })
          : await dispatch(finishSession, { sessionId: pending.sessionId, minutes, nextId: pending.nextId });
        if (!r.ok) return r.error;
        setPending(null);
        say(pending.kind === "skip" ? `Saved ${minutes} min. The rest of ${pending.title} waits in Unscheduled.` : `${pending.title} done · ${minutes} min.`);
        return null;
      }}
    />
  );
  const toast = notice && <Toast message={notice.message} tone={notice.tone} onDone={clearNotice} />;

  if (!snap || !clock || !item) return <>{dialog}{toast}</>;

  const numbers = displayNumbers(snap.sessions, slotsBySession(snap.slots));
  const name = (x: Session) => `${ownerTitle(snap, x)} · Session ${numbers.get(x.id) ?? x.seq}`;
  const sess = item.session;
  const queue = todaysQueue(snap, clock.today);
  const after = queue.find((q) => q.session.id !== sess.id);
  const sameNext = nextOfSameOwner(snap, sess);
  const worked = Math.floor(seconds / 60);

  const run = async (p: Promise<Result>) => {
    const r = await p;
    if (!r.ok) say(r.error, "error");
  };
  /** Stops the clock where it is, then asks for the real minutes before anything is saved as done. */
  const signOff = async (kind: Pending["kind"], nextId?: string) => {
    if (running) await dispatch(pauseTimer, undefined);
    setPending({ kind, nextId, sessionId: sess.id, title: name(sess), planned: sess.plannedMinutes, timerMinutes: worked });
  };
  const skip = () => {
    if (worked > 0) return void signOff("skip");
    void run(dispatch(skipSession, { sessionId: sess.id }));
    say(after ? `Skipped. Next up: ${name(after.session)}.` : "Skipped. It's at the back of today's queue.");
  };

  const where = item.slot ? `${dayName(item.slot.date, clock.today)} ${hm(item.slot.startMinute)}–${hm(item.slot.endMinute)}` : "Not on today's timebox";
  const state = due ? "Time's up" : running ? "Running" : onTimer || sess.workedMinutes > 0 ? "Paused" : "Up next";

  return (
    <>
      <section
        className={[s.bar, running && s.running, due && s.due].filter(Boolean).join(" ")}
        aria-label="Session timer"
        data-session-bar=""
      >
        <span className={s.tag}>{state}</span>
        <div className={s.what}>
          <span className={s.title}>{name(sess)}</span>
          <span className={`${s.meta} ${paused ? s.nudge : ""}`}>
            {paused && face?.pausedMinutes !== null
              ? `Paused ${Math.floor((face?.pausedMinutes ?? 0) / 5) * 5} min · it ends by itself after ${PAUSE_LIMIT_MINUTES} min paused`
              : `${where} · ${worked} of ${sess.plannedMinutes} min`}
          </span>
        </div>
        {after && (
          <div className={s.next}>
            <small>Next</small>
            <span>{name(after.session)}</span>
            {after.slot && <b>{hm(after.slot.startMinute)}</b>}
          </div>
        )}
        <div className={s.clock} role="timer" aria-label={`${clockText(planned - seconds)} left`}>
          <b aria-hidden="true">{clockText(planned - seconds)}</b>
          <small aria-hidden="true">Left</small>
        </div>
        <div className={s.actions}>
          {due ? (
            <>
              <Button size="small" variant="primary" icon="plus" onClick={() => void run(dispatch(keepWorking, {}))}>Keep working +{EXTEND_MINUTES}</Button>
              {sameNext && <Button size="small" onClick={() => void signOff("next", sameNext.id)}>Next: S{numbers.get(sameNext.id) ?? sameNext.seq}</Button>}
              <Button size="small" onClick={() => void signOff("finish")}>Finish</Button>
            </>
          ) : (
            <>
              <Button size="small" variant="primary" onClick={() => void run(running ? dispatch(pauseTimer, undefined) : dispatch(startTimer, { sessionId: sess.id }))}>
                {running ? "Pause" : onTimer || sess.workedMinutes > 0 ? "Resume" : "Start"}
              </Button>
              <Button size="small" onClick={skip}>Skip</Button>
              <Button size="small" onClick={() => void signOff("finish")}>Finish</Button>
            </>
          )}
        </div>
        <span className={s.progress} style={{ width: `${planned ? Math.min(100, (seconds / planned) * 100) : 0}%` }} aria-hidden="true" />
      </section>
      {dialog}
      {toast}
    </>
  );
}
