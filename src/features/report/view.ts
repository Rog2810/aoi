/** What the weekly report shows, worked out from the snapshot. Pure functions, so they are easy to test. */
import { weekStartOf } from "@/core/day";
import { lookups } from "@/core/derive";
import { CATEGORY_COLORS, type Category, type CategoryColor, type DateKey, type ID, type Session, type Tag } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { workByDay } from "@/core/worked";
import { addDays, daysBetween } from "@/lib/dates";
import { colorVar, namesOf } from "@/ui/categories";
import { duration } from "@/ui/format";

/** What the report sorts the time by. */
export type GroupBy = "categories" | "tags";

/** Which category or tag the report is about: its id, NO_GROUP for work without one, or null for everything. */
export type Filter = ID | null;
export const NO_GROUP = "";

/** One session's work on one day: a block of that day's bar. */
export interface Block {
  sessionId: ID;
  title: string;
  /** The session's number within its task or project. */
  number: number | undefined;
  /** Worked on this day, and on every day together (more when the session was carried over to another day). */
  minutes: number;
  sessionMinutes: number;
  finished: boolean;
  /** The category or tag that gives it its colour: the chosen one, or its first. NO_GROUP without one. */
  group: ID;
  /** Every one its time counts under (see countsUnder). */
  groups: ID[];
  /** Every category or tag it has: "School, Work", or "No category". */
  groupNames: string;
}

export interface ReportDay {
  date: DateKey;
  isToday: boolean;
  /** Part of the averages: not still to come, and not before the first day anything was worked. */
  counted: boolean;
  minutes: number;
  /** Bottom of the bar first. */
  blocks: Block[];
}

export interface Totals {
  minutes: number;
  /** Per counted day, days off included as zero. Null when no day counts yet. */
  dailyAverage: number | null;
  /** Time worked divided by the sessions worked on. Null when there were none. */
  sessionAverage: number | null;
  finished: number;
  missed: number;
  best: { date: DateKey; minutes: number } | null;
}

export interface WeekReport { days: ReportDay[]; week: Totals; all: Totals }

/* ---------------------------------------------------------------- where the time counts */

const NONE: Record<GroupBy, string> = { categories: "No category", tags: "No tag" };

/**
 * What a task's or project's time counts under, leaving out anything deleted. By category, only its first one: that
 * is also the one that gives it its colour everywhere in Aoi, and it makes the categories add up to the total. By
 * tag, every one of them: no tag matters more than another, and a tag's time should be all the work that has it.
 */
function countsUnder(o: { categoryIds: ID[]; tagIds: ID[] }, snap: Snapshot, by: GroupBy): ID[] {
  const found = by === "tags"
    ? [...new Set(o.tagIds)].filter((id) => snap.tags.some((t) => t.id === id))
    : o.categoryIds.filter((id) => snap.categories.some((c) => c.id === id)).slice(0, 1);
  return found.length > 0 ? found : [NO_GROUP];
}

interface Owner { title: string; groups: ID[]; groupNames: string }

/** The task or project a session belongs to. One that no longer exists still has its time counted, without a category or tag. */
function ownerFinder(snap: Snapshot, by: GroupBy): (ownerId: ID) => Owner {
  const owners = new Map<ID, Owner>(
    [...snap.tasks, ...snap.projects].map((o) => [o.id, {
      title: o.title, groups: countsUnder(o, snap, by),
      groupNames: (by === "tags" ? namesOf(o.tagIds, snap.tags) : namesOf(o.categoryIds, snap.categories)) || NONE[by],
    }]),
  );
  return (id) => owners.get(id) ?? { title: "Deleted task", groups: [NO_GROUP], groupNames: NONE[by] };
}

interface Work { session: Session; date: DateKey; minutes: number }

/** Every session's minutes, one entry for each day it was worked on. */
const allWork = (snap: Snapshot): Work[] =>
  snap.sessions.flatMap((session) =>
    Object.entries(workByDay(session, snap.settings.dayEndMinute))
      .filter(([, minutes]) => minutes > 0)
      .map(([date, minutes]) => ({ session, date, minutes })),
  );

const earliest = (dates: DateKey[]): DateKey | null => dates.reduce<DateKey | null>((a, b) => (a === null || b < a ? b : a), null);

/** The first day of the earliest week with anything to report, or null when there is nothing yet. */
export function firstWeek(snap: Snapshot): DateKey | null {
  const first = earliest([...allWork(snap).map((w) => w.date), ...snap.missed.map((m) => m.date)]);
  return first && weekStartOf(first, snap.settings.weekStart);
}

/* ---------------------------------------------------------------- the report */

function totals(work: Work[], countedDays: number, finished: number, missed: number): Totals {
  const minutes = work.reduce((n, w) => n + w.minutes, 0);
  const sessions = new Set(work.map((w) => w.session.id)).size;
  const byDay = new Map<DateKey, number>();
  for (const w of work) byDay.set(w.date, (byDay.get(w.date) ?? 0) + w.minutes);
  let best: Totals["best"] = null;
  // The earlier day wins a tie.
  for (const date of [...byDay.keys()].sort()) if (!best || byDay.get(date)! > best.minutes) best = { date, minutes: byDay.get(date)! };
  return {
    minutes,
    dailyAverage: countedDays > 0 ? Math.round(minutes / countedDays) : null,
    sessionAverage: sessions > 0 ? Math.round(minutes / sessions) : null,
    finished, missed, best,
  };
}

/**
 * The order of a day's blocks, from the bottom of the bar: sessions finished that day in the order they were
 * finished, then the ones left open or carried over to a later day (those were still going when the day ended).
 */
function byTime(a: Work, b: Work): number {
  const key = ({ session: s, date }: Work) => (s.closed?.day === date ? `0 ${s.closed.at}` : `1 ${s.updatedAt}`);
  return key(a).localeCompare(key(b)) || a.session.seq - b.session.seq;
}

/** The week starting on `from`, next to all time, for everything or for one category or tag. */
export function weekReport(snap: Snapshot, from: DateKey, today: DateKey, filter: Filter, by: GroupBy = "categories"): WeekReport {
  const to = addDays(from, 6);
  const inWeek = (date: DateKey) => from <= date && date <= to;
  const ownerOf = ownerFinder(snap, by);
  const shown = (x: { ownerId: ID }) => filter === null || ownerOf(x.ownerId).groups.includes(filter);

  const everything = allWork(snap);
  // The same first day whatever the category, so the categories' averages add up to the average of everything.
  const first = earliest(everything.map((w) => w.date));
  const counted = (date: DateKey) => first !== null && first <= date && date <= today;

  const work = everything.filter((w) => shown(w.session));
  const finished = snap.sessions.filter((s) => s.closed?.by === "user" && shown(s));
  const missed = snap.missed.filter(shown);
  const { numbers } = lookups(snap);

  const days = Array.from({ length: 7 }, (_, i): ReportDay => {
    const date = addDays(from, i);
    const blocks = work.filter((w) => w.date === date).sort(byTime).map(({ session: s, minutes }): Block => {
      const owner = ownerOf(s.ownerId);
      return {
        sessionId: s.id, number: numbers.get(s.id), minutes, finished: Boolean(s.closed), ...owner, group: filter ?? owner.groups[0],
        sessionMinutes: Object.values(workByDay(s, snap.settings.dayEndMinute)).reduce((n, m) => n + m, 0),
      };
    });
    return { date, isToday: date === today, counted: counted(date), minutes: blocks.reduce((n, b) => n + b.minutes, 0), blocks };
  });

  return {
    days,
    week: totals(work.filter((w) => inWeek(w.date)), days.filter((d) => d.counted).length, finished.filter((s) => inWeek(s.closed!.day)).length, missed.filter((m) => inWeek(m.date)).length),
    all: totals(work, first ? Math.max(0, daysBetween(first, today) + 1) : 0, finished.length, missed.length),
  };
}

/** More about all time than fits beside the week: when it began, how many days had work, and the best week. */
export interface Lifetime {
  /** The first day anything was worked on, whatever the category: the averages count from here. Null when nothing was. */
  since: DateKey | null;
  days: number;
  daysWorked: number;
  /** `from` is the day the week starts on. The earlier week wins a tie. */
  bestWeek: { from: DateKey; minutes: number } | null;
}

/** All time in more detail, for everything or for one category or tag. The totals themselves are in `weekReport`. */
export function lifetime(snap: Snapshot, today: DateKey, filter: Filter, by: GroupBy = "categories"): Lifetime {
  const ownerOf = ownerFinder(snap, by);
  const everything = allWork(snap);
  const since = earliest(everything.map((w) => w.date));
  const work = everything.filter((w) => filter === null || ownerOf(w.session.ownerId).groups.includes(filter));
  const byWeek = new Map<DateKey, number>();
  for (const w of work) {
    const from = weekStartOf(w.date, snap.settings.weekStart);
    byWeek.set(from, (byWeek.get(from) ?? 0) + w.minutes);
  }
  let bestWeek: Lifetime["bestWeek"] = null;
  for (const from of [...byWeek.keys()].sort()) if (!bestWeek || byWeek.get(from)! > bestWeek.minutes) bestWeek = { from, minutes: byWeek.get(from)! };
  return { since, days: since ? Math.max(0, daysBetween(since, today) + 1) : 0, daysWorked: new Set(work.map((w) => w.date)).size, bestWeek };
}

/* ---------------------------------------------------------------- categories and tags */

/** How a category or tag is drawn: its colour, and two letters so that colour is never the only clue. */
export interface Look { name: string; color: string; code: string }
export type Looks = Map<ID, Look>;

/**
 * Two letters for each one, none of them the same: the first letter with the next one that is still free
 * (School SC, Science SI). A name with nothing left to try gets a number instead.
 */
function looksOf(list: { id: ID; name: string; color: CategoryColor }[], by: GroupBy): Looks {
  const used = new Set<string>();
  const looks: Looks = new Map();
  list.forEach((c, i) => {
    const [first, ...rest] = [...c.name.toUpperCase()].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
    const code = rest.map((ch) => first + ch).find((x) => !used.has(x)) ?? `${first ?? ""}${i + 1}`;
    used.add(code);
    looks.set(c.id, { name: c.name, color: colorVar(c.color), code });
  });
  return looks.set(NO_GROUP, { name: NONE[by], color: colorVar("none"), code: "–" });
}

export const categoryLooks = (categories: Category[]): Looks => looksOf(categories, "categories");

/** Tags have no colour of their own, so they take the palette's in turn. Past eight the colours repeat, and the letters tell them apart. */
export const tagLooks = (tags: Tag[]): Looks => looksOf(tags.map((t, i) => ({ id: t.id, name: t.name, color: CATEGORY_COLORS[i % CATEGORY_COLORS.length] })), "tags");

export interface GroupTime { id: ID; minutes: number }

/**
 * Each category's or tag's time in the week starting on `from`, or in all time when that is null, in the user's order.
 * "No category" or "No tag" is listed only if work without one was ever done. Tags can add up to more than the total.
 */
export function groupTimes(snap: Snapshot, from: DateKey | null, by: GroupBy): GroupTime[] {
  const inRange = (date: DateKey) => from === null || (from <= date && date <= addDays(from, 6));
  const ownerOf = ownerFinder(snap, by);
  const times = new Map<ID, number>(snap[by].map((c) => [c.id, 0]));
  for (const w of allWork(snap)) {
    for (const id of ownerOf(w.session.ownerId).groups) times.set(id, (times.get(id) ?? 0) + (inRange(w.date) ? w.minutes : 0));
  }
  return [...times].map(([id, minutes]) => ({ id, minutes }));
}

export const categoryTimes = (snap: Snapshot, from: DateKey | null): GroupTime[] => groupTimes(snap, from, "categories");

/* ---------------------------------------------------------------- drawing */

const STEPS = [15, 30, 60, 120, 180, 240, 360];

/** The time axis: at most five even steps, tall enough for `max` minutes. */
export function timeAxis(max: number): { top: number; ticks: number[] } {
  const need = Math.max(max, 60);
  const step = STEPS.find((s) => need <= s * 5) ?? STEPS[STEPS.length - 1];
  const top = Math.ceil(need / step) * step;
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

/** Where the keyboard is in the chart: a day and one of its sessions. */
export interface Spot { date: DateKey; sessionId: ID }

/**
 * The block an arrow key moves to: up and down within a day, left and right to the nearest day with work, Home and
 * End to the first and last. Null when there is nowhere to go, or for any other key.
 */
export function moveSpot(days: ReportDay[], at: Spot, key: string): Spot | null {
  const d = days.findIndex((x) => x.date === at.date);
  const b = days[d]?.blocks.findIndex((x) => x.sessionId === at.sessionId) ?? -1;
  if (b < 0) return null;
  const spot = (day: ReportDay | undefined, i: number): Spot | null => {
    const block = day?.blocks[Math.min(i, day.blocks.length - 1)];
    return day && block ? { date: day.date, sessionId: block.sessionId } : null;
  };
  const worked = (x: ReportDay) => x.blocks.length > 0;
  switch (key) {
    case "ArrowUp": return b + 1 < days[d].blocks.length ? spot(days[d], b + 1) : null;
    case "ArrowDown": return b > 0 ? spot(days[d], b - 1) : null;
    case "ArrowRight": return spot(days.slice(d + 1).find(worked), b);
    case "ArrowLeft": return spot(days.slice(0, d).findLast(worked), b);
    case "Home": return spot(days.find(worked), 0);
    case "End": return spot(days.findLast(worked), 0);
    default: return null;
  }
}

/* ---------------------------------------------------------------- words */

/** A length of time in little space: "45m", "2h", "2h 05". */
export const shortTime = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, "0")}`;
};

const utcDate = (key: DateKey) => new Date(`${key}T00:00:00Z`);

/** "Dec 21 – 27", with the year when it isn't this one. */
export function weekRange(from: DateKey, today: DateKey): string {
  const to = addDays(from, 6);
  const year = to.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year, timeZone: "UTC" }).formatRange(utcDate(from), utcDate(to));
}

/** "Mon", and "Monday, Dec 21" for screen readers. */
export const weekday = (key: DateKey): string => new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" }).format(utcDate(key));
export const fullDay = (key: DateKey): string => new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(utcDate(key));

/** "Session 2", "Session 2, not finished yet", or "Session 2, 30 of 75 min (the rest on another day)". */
export function sessionText(b: Block): string {
  const name = b.number === undefined ? "Session" : `Session ${b.number}`;
  if (b.sessionMinutes > b.minutes) return `${name}, ${b.minutes} of ${b.sessionMinutes} min (the rest on another day)`;
  return b.finished ? name : `${name}, not finished yet`;
}

/** Everything about a block in one line, for screen readers. */
export const blockLabel = (b: Block, date: DateKey): string => `${fullDay(date)}: ${duration(b.minutes)}, ${b.title}. ${sessionText(b)}. ${b.groupNames}.`;
