/**
 * What the Settings page shows, worked out from the snapshot. Pure functions (no React, no database), so they can
 * be tested on their own in tests/features/settingsView.test.ts.
 */
import { labelsOf, type LabelKind } from "@/core/commands/labels";
import { sessionsOf, spentMinutes } from "@/core/derive";
import type { Category, DateKey, ID, Iso, Tag, Task, TaskType } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { comingUp, isCurrent } from "@/features/events/view";
import { toDateKey } from "@/lib/dates";
import type { GoogleStatus } from "@/store/google";
import { longDate, plural, timeOf } from "@/ui/format";

export type Label = Category | Tag | TaskType;

/** The words for each kind of label, used in headings, buttons and messages. */
export const KIND_WORDS: Record<LabelKind, { one: string; many: string }> = {
  category: { one: "category", many: "Categories" },
  tag: { one: "tag", many: "Tags" },
  type: { one: "task type", many: "Task types" },
};

/** Categories and tags in the order the user set; task types A–Z (they have no order of their own). */
export function sortedLabels(snap: Snapshot, kind: LabelKind): Label[] {
  const list = [...labelsOf(snap, kind)];
  if (kind === "type") return list.sort((a, b) => a.name.localeCompare(b.name));
  return list.sort((a, b) => (a as Category | Tag).order - (b as Category | Tag).order);
}

/** "9 tasks · 1 event", or "Not used". */
export function usesText(uses: { tasks: number; events: number; projects: number }): string {
  const parts = [uses.tasks && plural(uses.tasks, "task"), uses.events && plural(uses.events, "event"), uses.projects && plural(uses.projects, "project")].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Not used";
}

/** How much there is of everything, for the Clear and Restore questions. */
export const dataCounts = (snap: Snapshot): (readonly [name: string, n: number])[] => [
  ["Tasks", snap.tasks.length],
  ["Events", snap.events.length],
  ["Sessions", snap.sessions.length],
  ["Reminders", snap.reminders.length],
  ["Projects", snap.projects.length],
  ["Classes", snap.classes.length],
  ["Labels", snap.categories.length + snap.tags.length + snap.taskTypes.length],
];

/** A stored moment in local time: "December 10, 2026, 14:32". */
export const momentText = (iso: Iso): string => `${longDate(toDateKey(new Date(iso)))}, ${timeOf(iso)}`;

/** The line under Sync in the Data panel. */
export function syncText(x: { available: boolean; account: string | null; offline: boolean; problem: string | null; lastSyncedAt: Iso | null }): string {
  if (!x.available) return "Not set up on this copy of Aoi. The README explains how.";
  if (x.problem) return x.problem;
  if (!x.account) return "Keep your devices up to date with each other. Your data is then also stored online, in your own Supabase account.";
  const last = x.lastSyncedAt ? `Last synced: ${momentText(x.lastSyncedAt)}.` : "";
  if (x.offline) return `No connection. Changes are kept here and sent later. ${last}`.trim();
  return `Signed in as ${x.account}. ${last || "Syncing for the first time…"}`;
}

/** The line under Google Calendar. `status` is undefined until it has been looked up. */
export function googleText(signedIn: boolean, status: GoogleStatus | undefined, busy: boolean): string {
  if (!signedIn) return "Sends your events to Google Calendar as you change them. Sign in to sync first.";
  if (busy) return "Connecting…";
  if (!status) return "Checking the connection…";
  if (status.lost) return "Google ended the connection, so changes aren’t being sent. Connect again to carry on.";
  if (!status.connected) return "Sends your events to Google Calendar as you change them.";
  if (status.problem) return status.problem;
  return `Connected. ${status.lastSentAt ? `Last sent: ${momentText(status.lastSentAt)}.` : "Sending your events…"}`;
}

/** The line under Calendar link. `link` is null when it's off and undefined while that isn't known. */
export function calendarText(signedIn: boolean, link: string | null | undefined): string {
  if (!signedIn) return "Shows your events in other calendar apps, such as Apple Calendar. Sign in to sync first.";
  if (link === undefined) return "Checking whether the link is on…";
  return link ? "On. Your events are at a private link that calendar apps can read." : "Shows your events in other calendar apps, such as Apple Calendar.";
}

/** One line of the "Coming up" list in the details panel. */
export interface UpcomingItem { key: string; date: DateKey; kind: "Task" | "Event"; title: string; overdue: boolean }

export interface LabelDetail {
  stats: { label: string; value: string | null }[]; // null shows as "—"
  upcoming: UpcomingItem[];
  /** How many there are in all (the list shows at most UPCOMING_MAX). */
  upcomingTotal: number;
}

export const UPCOMING_MAX = 8;

const hasLabel = (kind: LabelKind, id: ID) => (r: { categoryIds: string[]; tagIds: string[]; typeId?: string }) =>
  kind === "type" ? r.typeId === id : (kind === "category" ? r.categoryIds : r.tagIds).includes(id);

const completed = (t: Task) => t.closed?.kind === "completed";

/** "3 h 2", "48 min". */
function shortDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? (m ? `${h} h ${m}` : `${h} h`) : `${m} min`;
}

/**
 * Everything the details panel needs for one label.
 * Categories and tags: open tasks, tasks done, upcoming events, past events.
 * Task types (events have no type): open tasks, tasks done, average time worked and sessions per finished task.
 */
export function labelDetail(snap: Snapshot, kind: LabelKind, id: ID, today: DateKey, nowMinute: number): LabelDetail {
  const mine = hasLabel(kind, id);
  const tasks = snap.tasks.filter(mine);
  const open = tasks.filter((t) => !t.closed);
  const done = tasks.filter(completed);
  const events = kind === "type" ? [] : snap.events.filter(mine);
  const upcomingEvents = events.filter((e) => isCurrent(e, today));

  let stats: LabelDetail["stats"];
  if (kind === "type") {
    // Real time worked: signed-off minutes of finished sessions. A session counts if any time was worked on it.
    const minutes = done.map((t) => spentMinutes(sessionsOf(t.id, snap.sessions)));
    const sessions = done.map((t) => sessionsOf(t.id, snap.sessions).filter((x) => (x.closed ? x.closed.minutes : x.workedMinutes) > 0).length);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    stats = [
      { label: "Open tasks", value: String(open.length) },
      { label: "Tasks done", value: String(done.length) },
      { label: "Average time", value: done.length ? shortDuration(mean(minutes)) : null },
      { label: "Sessions per task", value: done.length ? mean(sessions).toFixed(1) : null },
    ];
  } else {
    stats = [
      { label: "Open tasks", value: String(open.length) },
      { label: "Tasks done", value: String(done.length) },
      { label: "Upcoming events", value: String(upcomingEvents.length) },
      { label: "Past events", value: String(events.length - upcomingEvents.length) },
    ];
  }

  const items: UpcomingItem[] = [
    ...open.map((t) => ({ key: `t-${t.id}`, date: t.dueDate, kind: "Task" as const, title: t.title, overdue: t.dueDate < today })),
    ...upcomingEvents.flatMap((e) => {
      const next = comingUp(e, today, nowMinute, 1)[0];
      return next ? [{ key: `e-${e.id}`, date: next, kind: "Event" as const, title: e.title, overdue: false }] : [];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));

  return { stats, upcoming: items.slice(0, UPCOMING_MAX), upcomingTotal: items.length };
}
