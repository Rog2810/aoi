/**
 * Missions: small daily and weekly goals on the Home page. Progress is worked out from what the user did
 * (sessions, tasks, the timebox), never stored. Only claiming a finished mission is saved (MissionClaims).
 */
import { addDays, daysBetween } from "../lib/dates";
import { dayOf, weekStartOf } from "./day";
import type { DateKey, Session } from "./model";
import type { Snapshot } from "./snapshot";

export type MissionPeriod = "daily" | "weekly";

export interface Mission {
  id: string;
  period: MissionPeriod;
  text: string;
  have: number;
  need: number;
  /** How to show the numbers: minutes are shown as hours on weekly goals. */
  unit: "count" | "minutes";
  /** "<id>@<first day of the period>", the key saved when claimed. */
  key: string;
  claimed: boolean;
  /** Reached but not claimed yet: shows the Complete button. */
  claimable: boolean;
}

/** The day a session's work counts for: when it was closed, or (still open) when its progress was last saved. */
const workDay = (s: Session, dayEnd: number): DateKey => s.closed?.day ?? dayOf(new Date(s.updatedAt), dayEnd);
const workMinutes = (s: Session): number => (s.closed ? s.closed.minutes : s.workedMinutes);
const within = (day: DateKey, from: DateKey, days: number) => day >= from && daysBetween(from, day) < days;

/** Minutes worked on days from `from` for `days` days. Open sessions count on the day they were last worked. */
export function minutesWorked(snap: Snapshot, from: DateKey, days: number): number {
  const dayEnd = snap.settings.dayEndMinute;
  return snap.sessions.reduce((n, s) => (workMinutes(s) > 0 && within(workDay(s, dayEnd), from, days) ? n + workMinutes(s) : n), 0);
}

/** Sessions the user finished (in the timer) on days from `from` for `days` days. */
export const sessionsFinished = (snap: Snapshot, from: DateKey, days: number): number =>
  snap.sessions.filter((s) => s.closed?.by === "user" && within(s.closed.day, from, days)).length;

/** Today's and this week's missions, with progress and whether each has been claimed. */
export function missions(snap: Snapshot, today: DateKey): Mission[] {
  const week = weekStartOf(today, snap.settings.weekStart);
  const tomorrow = addDays(today, 1);
  const completed = snap.tasks.filter((t) => t.closed?.kind === "completed");
  const claimed = new Set(snap.missions.claimed);

  const list: Omit<Mission, "key" | "claimed" | "claimable">[] = [
    { id: "daily-session", period: "daily", text: "Finish one work session", have: sessionsFinished(snap, today, 1), need: 1, unit: "count" },
    { id: "daily-minutes", period: "daily", text: "Log 120 minutes of focused work", have: minutesWorked(snap, today, 1), need: 120, unit: "minutes" },
    { id: "daily-plan", period: "daily", text: "Plan one session for tomorrow", have: snap.slots.filter((x) => x.date === tomorrow).length, need: 1, unit: "count" },
    { id: "daily-task", period: "daily", text: "Complete a task", have: completed.filter((t) => t.closed!.day === today).length, need: 1, unit: "count" },
    { id: "weekly-hours", period: "weekly", text: "Work 10 hours this week", have: minutesWorked(snap, week, 7), need: 600, unit: "minutes" },
    {
      id: "weekly-subtask", period: "weekly", text: "Finish a subtask before its due date",
      have: completed.filter((t) => t.parentId && within(t.closed!.day, week, 7) && t.closed!.day <= t.dueDate).length, need: 1, unit: "count",
    },
    {
      id: "weekly-overdue", period: "weekly", text: "Clear one overdue task",
      have: completed.filter((t) => within(t.closed!.day, week, 7) && t.closed!.day > t.dueDate).length, need: 1, unit: "count",
    },
  ];
  return list.map((m) => {
    const key = `${m.id}@${m.period === "daily" ? today : week}`;
    const isClaimed = claimed.has(key);
    return { ...m, have: Math.min(m.have, m.need), key, claimed: isClaimed, claimable: !isClaimed && m.have >= m.need };
  });
}

/** True when a claim key belongs to a period that is still running (older claims can be tidied away). */
export function claimIsCurrent(key: string, today: DateKey, weekStart: 0 | 1): boolean {
  const period = key.slice(key.indexOf("@") + 1);
  return period === today || period === weekStartOf(today, weekStart);
}
