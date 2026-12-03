"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Result } from "@/core/command";
import { finishSession, keepWorking, pauseTimer, skipSession, startTimer } from "@/core/commands/timer";
import { displayNumbers, slotsBySession } from "@/core/derive";
import type { Session } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { currentItem, nextOfSameOwner, PAUSE_NUDGE_MINUTES, timerFace, todaysQueue, type QueueItem } from "@/core/timer";
import { useClock, useDispatch, useSnapshot } from "@/store/react";
import { dayName, hm } from "@/ui/format";
import { Toast } from "@/ui/parts";
import SignOffDialog, { type SignOffRequest } from "./SignOffDialog";

type Pending = SignOffRequest & { sessionId: string; nextId?: string };
type Notice = { message: string; tone: "info" | "error" } | null;

/** "12:05" or "1:02:05". */
export const clockText = (seconds: number) => {
  const t = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

const ownerTitle = (snap: Snapshot, x: Session) =>
  (x.ownerType === "task" ? snap.tasks.find((t) => t.id === x.ownerId)?.title : snap.projects.find((p) => p.id === x.ownerId)?.title) ?? "Removed item";

export interface SessionView {
  item: QueueItem;
  /** "Lab report · Session 2" */
  name: (x: Session) => string;
  /** The next session in today's queue after this one. */
  after?: QueueItem;
  /** The same task's next open session, offered at time's up. */
  sameNext?: Session;
  sameNextNumber?: number;
  state: "Time's up" | "Running" | "Paused" | "Up next";
  running: boolean;
  due: boolean;
  onTimer: boolean;
  /** Paused long enough to show the nudge. */
  nudge: boolean;
  pausedMinutes: number | null;
  seconds: number;
  plannedSeconds: number;
  worked: number;
  /** "Today 11:00–11:45" or "Not on today's timebox". */
  where: string;
  startLabel: "Pause" | "Resume" | "Start";
  toggle: () => void;
  skip: () => void;
  finish: () => void;
  next: () => void;
  keep: () => void;
}

/**
 * Everything a session control needs: the current session from today's queue, its live clock and the actions.
 * Used by the strip in the top bar and the Session widget on Home. Each user of the hook gets its own sign-off
 * dialog and notices, returned as `extras` to render.
 */
export function useSession(): { view: SessionView | null; extras: ReactNode } {
  const snap = useSnapshot();
  const clock = useClock();
  const dispatch = useDispatch();
  const [, setTick] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const say = (message: string, tone: "info" | "error" = "info") => setNotice({ message, tone });

  const face = snap ? timerFace(snap, new Date()) : null;
  // Re-draw every second while running, and every 30 s while paused (for the nudge).
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), face?.running ? 1000 : 30_000);
    return () => clearInterval(id);
  }, [face?.running]);

  const extras = (
    <>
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
      {notice && <Toast message={notice.message} tone={notice.tone} onDone={clearNotice} />}
    </>
  );

  const item = snap && clock ? currentItem(snap, clock.today) : undefined;
  if (!snap || !clock || !item || !face) return { view: null, extras };

  const sess = item.session;
  const onTimer = snap.timer.sessionId === sess.id;
  const seconds = onTimer ? face.seconds : sess.workedMinutes * 60;
  const plannedSeconds = sess.plannedMinutes * 60;
  const running = onTimer && face.running;
  const due = seconds >= plannedSeconds;
  const nudge = onTimer && !running && !due && (face.pausedMinutes ?? 0) >= PAUSE_NUDGE_MINUTES;
  const numbers = displayNumbers(snap.sessions, slotsBySession(snap.slots));
  const name = (x: Session) => `${ownerTitle(snap, x)} · Session ${numbers.get(x.id) ?? x.seq}`;
  const after = todaysQueue(snap, clock.today).find((q) => q.session.id !== sess.id);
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

  return {
    extras,
    view: {
      item, name, after, sameNext, sameNextNumber: sameNext ? numbers.get(sameNext.id) ?? sameNext.seq : undefined,
      state: due ? "Time's up" : running ? "Running" : onTimer || sess.workedMinutes > 0 ? "Paused" : "Up next",
      running, due, onTimer, nudge, pausedMinutes: face.pausedMinutes, seconds, plannedSeconds, worked,
      where: item.slot ? `${dayName(item.slot.date, clock.today)} ${hm(item.slot.startMinute)}–${hm(item.slot.endMinute)}` : "Not on today's timebox",
      startLabel: running ? "Pause" : onTimer || sess.workedMinutes > 0 ? "Resume" : "Start",
      toggle: () => void run(running ? dispatch(pauseTimer, undefined) : dispatch(startTimer, { sessionId: sess.id })),
      skip: () => {
        if (worked > 0) return void signOff("skip");
        void run(dispatch(skipSession, { sessionId: sess.id }));
        say(after ? `Skipped. Next up: ${name(after.session)}.` : "Skipped. It's at the back of today's queue.");
      },
      finish: () => void signOff("finish"),
      next: () => { if (sameNext) void signOff("next", sameNext.id); },
      keep: () => void run(dispatch(keepWorking, {})),
    },
  };
}
