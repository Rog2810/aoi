/**
 * Syncing: bringing the changes made on another device together with the ones made here. Pure rules, like all of core;
 * store/sync.ts does the reading, saving and sending.
 *
 * Each device keeps a copy of every record as it was the last time it synced (the `base`). Comparing with that shows
 * what changed on each side without commands having to keep track of anything:
 *  - changed on one side only: that change is used;
 *  - changed on both: field by field, and where both changed the same thing, the latest edit is used;
 *  - deleted on one side and changed on the other: the changed one stays, so work is never lost.
 * Afterwards `tidy` puts right what only goes wrong when two devices are combined, such as a session placed twice.
 */
import { TABLES, type Changeset, type TableName } from "./changeset";
import { execute, touch, type Ctx } from "./command";
import { mergeLabels, type LabelKind } from "./commands/labels";
import type { Assignment, Base, ID, Meta, QueueState, SchoolClass, Session, Settings, Slot, Task, Timer } from "./model";
import { DEFAULT_QUEUE, DEFAULT_REMINDER_DAYS, DEFAULT_SETTINGS, DEFAULT_TIMER, fromRecords, toRecords, type Records, type Snapshot } from "./snapshot";
import { minutesSoFar } from "./timer";
import { setWorked } from "./worked";

/** Any stored record, when its table doesn't matter. */
export type Rec = { id: string } & Record<string, unknown>;
/** A record's key among all tables: "tasks/abc". */
export type SyncKey = string;
export type SyncMap = Map<SyncKey, Rec>;
/** One record as another device left it. Null: deleted. */
export interface Change {
  key: SyncKey;
  record: Rec | null;
}

export const keyOf = (table: TableName, id: ID): SyncKey => `${table}/${id}`;
export function splitKey(key: SyncKey): { table: TableName; id: ID } {
  const at = key.indexOf("/");
  return { table: key.slice(0, at) as TableName, id: key.slice(at + 1) };
}

/** The settings that are about you and your days. The rest (theme, light or dark, open layout, layout used as Home, last backup) belong to a device. */
const SHARED_SETTINGS = ["id", "dayEndMinute", "weekStart", "showClasses"] as const satisfies readonly (keyof Settings)[];
const sharedSettings = (s: Partial<Settings>): Rec => {
  const all: Partial<Settings> = { ...DEFAULT_SETTINGS, ...s };
  return Object.fromEntries(SHARED_SETTINGS.map((k) => [k, all[k]])) as Rec;
};

/** The same text for the same content, whatever the order of the fields. A field that is undefined counts as missing. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object" && v !== null) {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}
export const same = (a: unknown, b: unknown): boolean => a === b || canonical(a) === canonical(b);

/** One-of-a-kind records that older versions of Aoi left behind. They are not sent, and ignored when another device sent them. */
const RETIRED: readonly SyncKey[] = ["meta/missions"];

/** A record with what older versions didn't save filled in, the same way fromRecords does it. */
function filledIn(key: SyncKey, r: Rec): Rec {
  if (key.startsWith("reminders/")) return { ...r, everyDays: r.everyDays ?? DEFAULT_REMINDER_DAYS };
  if (key === "meta/timer") return { ...DEFAULT_TIMER, ...r };
  if (key === "meta/queue") return { ...DEFAULT_QUEUE, ...r };
  if (key === "meta/settings") return sharedSettings(r as Partial<Settings>);
  return r;
}

/** What came in, without what older versions of Aoi sent that means nothing any more. To be done before checking it. */
export const readIncoming = (changes: Change[]): Change[] =>
  changes.filter((c) => !RETIRED.includes(c.key)).map(({ key, record }) => ({ key, record: record && filledIn(key, record) }));

/** Everything that is synced, by key. A draft plan stays on the device it was started on. */
export function shared(records: Records): SyncMap {
  const out: SyncMap = new Map();
  for (const table of TABLES) {
    for (const r of records[table] as unknown as Rec[]) {
      const key = keyOf(table, r.id);
      if (key !== "meta/draft" && !RETIRED.includes(key)) out.set(key, filledIn(key, r));
    }
  }
  return out;
}

/** What has changed here since the last sync. */
export function changesSince(base: SyncMap, now: SyncMap): Change[] {
  const out: Change[] = [];
  for (const [key, record] of now) if (!same(record, base.get(key))) out.push({ key, record });
  for (const key of base.keys()) if (!now.has(key)) out.push({ key, record: null });
  return out;
}

/* ------------------------------------------------------------------ one record changed on both sides */

/** Fields that only make sense together, so they are always taken from the same side. */
const TOGETHER: { [K in TableName]?: string[][] } = {
  tasks: [["startDate", "dueDate", "dueTime"], ["classId", "assignmentId"]],
  sessions: [["plannedMinutes", "defaultMinutes"]],
  slots: [["sessionId", "date", "startMinute", "endMinute"]],
  events: [["date", "startMinute", "endMinute", "recurrence", "repeatUntil"]],
  classes: [["meetings", "firstDay", "lastDay"]],
  reminders: [["lastDoneDay", "previousDoneDay"]],
  assignments: [["classId", "partId", "weight"]],
};
/** Lists of separate marks on single days, where each side's changes both count. */
const MARKS: { [K in TableName]?: string[] } = { events: ["cancelled", "attendance"], classes: ["cancelled", "attendance"] };
const STAMPS = ["id", "createdAt", "updatedAt", "rev"];
const WORK = ["workedMinutes", "workedByDay", "closed"];

const pick = (r: Rec | undefined, fields: string[]) => fields.map((f) => r?.[f]);

/** True when `mine` is the later edit. A tie is settled by content, so every device settles it the same way. */
function isNewer(mine: Rec, theirs: Rec): boolean {
  const [a, b] = [Date.parse(String(mine.updatedAt)), Date.parse(String(theirs.updatedAt))];
  return a === b || Number.isNaN(a) || Number.isNaN(b) ? canonical(mine) > canonical(theirs) : a > b;
}

/** Work done on both sides: the longer time counts, and it is finished if either side finished it. */
function mergeWork(mine: Session, theirs: Session): Pick<Session, "workedMinutes" | "workedByDay" | "closed"> {
  const minutes = (s: Session) => Math.max(s.workedMinutes, s.closed?.minutes ?? 0);
  const most = minutes(mine) > minutes(theirs) || (minutes(mine) === minutes(theirs) && isNewer(mine as unknown as Rec, theirs as unknown as Rec)) ? mine : theirs;
  const other = most === mine ? theirs : mine;
  // One the user finished says more than one closed along with its task.
  const closed = [most.closed, other.closed].find((c) => c?.by === "user") ?? most.closed ?? other.closed;
  return { workedMinutes: most.workedMinutes, workedByDay: most.workedByDay, closed: closed && { ...closed, minutes: Math.max(closed.minutes, minutes(most)) } };
}

/** What a mark is on: itself, apart from how the user made it there. A day never gets two of those. */
const markKey = (x: unknown) => canonical(typeof x === "object" && x ? { ...x, how: undefined } : x);

/** What is in a list after both sides changed it: what either added, changed or removed. `mineWins` settles a mark both changed. */
function mergeMarks(was: unknown, mine: unknown, theirs: unknown, mineWins: boolean): unknown[] | undefined {
  const marks = (v: unknown) => new Map<string, unknown>((Array.isArray(v) ? v : []).map((x) => [markKey(x), x]));
  const [b, m, t] = [marks(was), marks(mine), marks(theirs)];
  const day = (x: unknown) => String((x as { date?: unknown }).date ?? x);
  const kept = [...new Set([...m.keys(), ...t.keys()])].sort().flatMap((k) => {
    const [x, y] = [m.get(k), t.get(k)];
    const mark = same(x, b.get(k)) ? y : same(y, b.get(k)) ? x : mineWins ? x : y;
    return mark === undefined ? [] : [mark];
  });
  return kept.length ? kept.sort((x, y) => day(x).localeCompare(day(y))) : undefined;
}

/** Later wins as a whole: half of one timer and half of another would be nonsense. */
const timerMoment = (t: Timer) => Math.max(0, ...[t.runningSince, t.lastActiveAt].map((x) => (x ? Date.parse(x) : 0)));

function mergeMeta(base: Rec | undefined, mine: Rec, theirs: Rec): Rec {
  if (mine.id === "timer") return timerMoment(mine as unknown as Timer) > timerMoment(theirs as unknown as Timer) ? mine : theirs;
  if (mine.id === "queue") return String((mine as unknown as QueueState).day ?? "") > String((theirs as unknown as QueueState).day ?? "") ? mine : theirs;
  // Settings have no edit time. One still at its default was never chosen, so it gives way.
  const from = base ?? sharedSettings({});
  return Object.fromEntries(Object.keys({ ...theirs, ...mine }).map((k) => [k, same(theirs[k], from[k]) ? mine[k] : theirs[k]])) as Rec;
}

function mergeRecord(table: TableName, base: Rec | undefined, mine: Rec, theirs: Rec): Rec {
  if (same(mine, theirs)) return theirs;
  if (table === "meta") return mergeMeta(base, mine, theirs);
  const mineWins = isNewer(mine, theirs);
  // Never synced before (a backup restored on both devices): there is no telling what changed, so the latest one is used.
  const winner = mineWins ? mine : theirs;
  const out: Rec = { ...winner };
  if (base) {
    const fixed = TOGETHER[table] ?? [];
    const grouped = new Set([...STAMPS, ...fixed.flat(), ...(table === "sessions" ? WORK : [])]);
    const single = Object.keys({ ...base, ...theirs, ...mine }).filter((k) => !grouped.has(k)).map((k) => [k]);
    for (const fields of [...fixed, ...single]) {
      const was = pick(base, fields);
      const side = same(pick(mine, fields), was) ? theirs : same(pick(theirs, fields), was) ? mine : winner;
      for (const f of fields) out[f] = side[f];
    }
    for (const list of MARKS[table] ?? []) out[list] = mergeMarks(base[list], mine[list], theirs[list], mineWins);
  }
  if (table === "sessions") {
    const was = pick(base, WORK);
    const side = base && same(pick(mine, WORK), was) ? theirs : base && same(pick(theirs, WORK), was) ? mine : mergeWork(mine as unknown as Session, theirs as unknown as Session);
    for (const f of WORK) out[f] = (side as Record<string, unknown>)[f];
  }
  const latest = (k: string) => (String(mine[k]) > String(theirs[k]) ? mine[k] : theirs[k]);
  return { ...out, createdAt: mine.createdAt === latest("createdAt") ? theirs.createdAt : mine.createdAt, updatedAt: latest("updatedAt"), rev: Math.max(Number(mine.rev), Number(theirs.rev)) + 1 };
}

/* ------------------------------------------------------------------ everything together */

export interface Merged {
  /** What to save on this device. */
  changes: Changeset;
  /** The new base: the other device's records as they came in. */
  base: SyncMap;
}

/** Combines what came in with what is here. `ctx.snap` isn't used: the records are read as they are saved. */
export function mergeIncoming(local: Records, base: SyncMap, incoming: Change[], now: Date): Merged {
  const before = shared(local);
  const next: SyncMap = new Map(before);
  const nextBase: SyncMap = new Map(base);
  /** Records one side had deleted, kept because the other had changed them. */
  const revived = new Set<SyncKey>();
  let loser: Timer | null = null;

  for (const { key, record: theirs } of incoming) {
    const { table } = splitKey(key);
    const [was, mine] = [base.get(key), before.get(key)];
    if (theirs) nextBase.set(key, theirs);
    else nextBase.delete(key);

    if (same(mine, was)) {
      if (theirs) next.set(key, theirs);
      else next.delete(key);
    } else if (mine && theirs) {
      const merged = mergeRecord(table, was, mine, theirs);
      next.set(key, merged);
      if (key === "meta/timer" && !same(theirs, was)) loser = (merged === mine ? theirs : mine) as unknown as Timer;
    } else if (!mine && theirs && !same(theirs, was)) {
      next.set(key, theirs);
      if (was) revived.add(key);
    } else if (mine && !theirs && was) revived.add(key);
  }
  if (!incoming.length) return { changes: { put: {}, del: {} }, base: nextBase };

  tidy({ next, before, base, revived, loser, now });
  return { changes: toChangeset(local, before, next), base: nextBase };
}

/** The records to save and delete to get from `before` to `next`. */
function toChangeset(local: Records, before: SyncMap, next: SyncMap): Changeset {
  const put: Partial<Record<TableName, Rec[]>> = {};
  const del: Partial<Record<TableName, string[]>> = {};
  for (const [key, record] of next) {
    if (same(record, before.get(key))) continue;
    const { table, id } = splitKey(key);
    // This device's own settings stay next to the shared ones.
    const own = key === "meta/settings" ? { ...DEFAULT_SETTINGS, ...local.meta.find((m: Meta) => m.id === id) } : {};
    (put[table] ??= []).push({ ...own, ...record });
  }
  for (const key of before.keys()) {
    if (next.has(key)) continue;
    const { table, id } = splitKey(key);
    (del[table] ??= []).push(id);
  }
  // A place taken over by another record of the same session must be free before that one is saved.
  if (put.slots) del.slots = [...(del.slots ?? []), ...put.slots.map((r) => r.id).filter((id) => before.has(keyOf("slots", id)))];
  return { put, del } as Changeset;
}

interface TidyInput { next: SyncMap; before: SyncMap; base: SyncMap; revived: Set<SyncKey>; loser: Timer | null; now: Date }

/**
 * Puts right what no single device would ever have saved. It makes no new ids and depends only on the data, so it
 * comes out the same on every device.
 */
function tidy({ next, before, base, revived, loser, now }: TidyInput) {
  const all = <T>(table: TableName, from: SyncMap = next): T[] => [...from].filter(([k]) => splitKey(k).table === table).map(([, r]) => r as unknown as T);
  const get = <T>(table: TableName, id: ID) => next.get(keyOf(table, id)) as unknown as T | undefined;
  const put = (table: TableName, r: Base) => next.set(keyOf(table, r.id), r as unknown as Rec);
  const drop = (table: TableName, id: ID) => next.delete(keyOf(table, id));
  const ctx = { now } as Ctx; // touch needs only the time
  /** A record as it was before one side deleted it. */
  const past = (key: SyncKey) => before.get(key) ?? base.get(key);
  const bringBack = (key: SyncKey) => {
    const r = past(key);
    if (r) {
      next.set(key, r);
      revived.add(key);
    }
    return Boolean(r);
  };

  // Work or a grade was added on one device while the other deleted what it belongs to: that comes back.
  const owners = { task: "tasks", project: "projects" } as const;
  for (const s of all<Session>("sessions")) {
    const key = keyOf(owners[s.ownerType], s.ownerId);
    if (!next.has(key) && !((s.workedMinutes > 0 || (s.closed?.minutes ?? 0) > 0) && bringBack(key))) drop("sessions", s.id);
  }
  for (const a of all<Assignment>("assignments")) {
    const key = keyOf("classes", a.classId);
    if (!next.has(key) && !(a.grade && bringBack(key))) drop("assignments", a.id);
  }
  // And what comes back, comes back whole.
  for (const source of [base, before]) {
    for (const s of all<Session>("sessions", source)) if (revived.has(keyOf(owners[s.ownerType], s.ownerId))) put("sessions", get<Session>("sessions", s.id) ?? s);
    for (const a of all<Assignment>("assignments", source)) if (revived.has(keyOf("classes", a.classId))) put("assignments", get<Assignment>("assignments", a.id) ?? a);
  }
  // A grade part deleted on one device while the other added to it.
  for (const a of all<Assignment>("assignments")) {
    const c = get<SchoolClass>("classes", a.classId)!;
    if (c.parts.some((p) => p.id === a.partId)) continue;
    const part = [before, base].flatMap((m) => all<SchoolClass>("classes", m)).filter((x) => x.id === c.id).flatMap((x) => x.parts).find((p) => p.id === a.partId);
    if (a.grade && part) put("classes", { ...touch(c, ctx), parts: [...c.parts, part] } as SchoolClass);
    else drop("assignments", a.id);
  }
  for (const t of all<Task>("tasks")) if (t.parentId && !next.has(keyOf("tasks", t.parentId))) put("tasks", { ...touch(t, ctx), parentId: undefined } as Task);

  // Two timers were going: the later one stays on, and the time on the other is saved to its session.
  const kept = next.get("meta/timer") as unknown as Timer | undefined;
  const paused = loser?.runningSince && loser.sessionId !== kept?.sessionId ? get<Session>("sessions", loser.sessionId!) : undefined;
  if (loser && paused && !paused.closed) {
    const snap: Snapshot = { ...snapshotOf(next), timer: loser };
    put("sessions", touch(setWorked(snap, paused, Math.max(paused.workedMinutes, minutesSoFar(snap, paused, now)), now), ctx));
  }

  // Sessions still open in a task or project that the other device closed.
  for (const s of all<Session>("sessions")) {
    if (s.closed) continue;
    const task = s.ownerType === "task" ? get<Task>("tasks", s.ownerId) : undefined;
    if (task?.closed) put("sessions", { ...touch(s, ctx), closed: { at: task.closed.at, day: task.closed.day, minutes: s.workedMinutes, by: "task" } } as Session);
    if (s.ownerType !== "project" || get<{ status: string } & Base>("projects", s.ownerId)?.status !== "archived") continue;
    if (s.workedMinutes === 0) drop("sessions", s.id);
    else put("sessions", { ...touch(s, ctx), closed: { at: s.updatedAt, day: Object.keys(s.workedByDay ?? {}).sort().at(-1) ?? s.updatedAt.slice(0, 10), minutes: s.workedMinutes, by: "user" } } as Session);
  }

  // One place per session (the latest), and none for a session that is gone or was closed with its task.
  const places = new Map<ID, Slot>();
  for (const x of all<Slot>("slots")) {
    const s = get<Session>("sessions", x.sessionId);
    const other = places.get(x.sessionId);
    if (!s || s.closed?.by === "task") drop("slots", x.id);
    else if (!other) places.set(x.sessionId, x);
    else {
      const later = isNewer(x as unknown as Rec, other as unknown as Rec) ? x : other;
      drop("slots", later === x ? other.id : x.id);
      places.set(x.sessionId, later);
    }
  }
  // A project's session exists only while it is scheduled.
  for (const s of all<Session>("sessions")) if (s.ownerType === "project" && !s.closed && s.workedMinutes === 0 && !places.has(s.id)) drop("sessions", s.id);
  // Released as missed on one device, although it had been worked on that day on the other.
  for (const m of all<Base & { sessionId: ID; ownerType: "task" | "project"; ownerId: ID; date: string }>("missed")) {
    if (!next.has(keyOf(owners[m.ownerType], m.ownerId)) || (get<Session>("sessions", m.sessionId)?.workedByDay?.[m.date] ?? 0) > 0) drop("missed", m.id);
  }

  // The same label made on both devices becomes one: the older of the two.
  let snap = snapshotOf(next);
  const labels: [LabelKind, "categories" | "tags" | "taskTypes"][] = [["category", "categories"], ["tag", "tags"], ["type", "taskTypes"]];
  let joined = false;
  for (const [kind, table] of labels) {
    const seen = new Map<string, ID>();
    for (const l of [...snap[table]].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
      const name = l.name.trim().toLowerCase();
      const first = seen.get(name);
      if (!first) seen.set(name, l.id);
      else {
        snap = execute(snap, mergeLabels, { kind, fromId: l.id, intoId: first }, now).snap;
        joined = true;
      }
    }
  }
  if (joined) {
    for (const table of ["tasks", "events", "projects", "categories", "tags", "taskTypes"] as const) {
      for (const r of all<Base>(table)) drop(table, r.id);
      for (const r of toRecords(snap)[table]) put(table, r);
    }
  }
}

/** The synced records as a snapshot, for the rules in core that need one. */
function snapshotOf(map: SyncMap): Snapshot {
  const out = Object.fromEntries(TABLES.map((t) => [t, [] as Rec[]])) as Record<TableName, Rec[]>;
  for (const [key, r] of map) out[splitKey(key).table].push(r);
  return fromRecords(out as unknown as Records);
}
