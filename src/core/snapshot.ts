import { TABLES, type Changeset, type TableName, type Tables } from "./changeset";
import { DEFAULT_DAY_END_MINUTE } from "./day";
import type { Assignment, CalendarEvent, Category, Draft, Layout, MissedSession, Project, QueueState, Reminder, SchoolClass, Session, Settings, Slot, Tag, Task, TaskType, Timer } from "./model";
import { withWorkByDay } from "./worked";

/** All of the user's data at one moment. Commands read it; the screen is drawn from it. */
export interface Snapshot {
  tasks: Task[];
  sessions: Session[];
  slots: Slot[];
  events: CalendarEvent[];
  projects: Project[];
  reminders: Reminder[];
  missed: MissedSession[];
  categories: Category[];
  tags: Tag[];
  taskTypes: TaskType[];
  layouts: Layout[];
  classes: SchoolClass[];
  assignments: Assignment[];
  timer: Timer;
  queue: QueueState;
  settings: Settings;
  /** The draft schedule, if one is open. Only the Timebox shows it. */
  draft: Draft | null;
}

export const DEFAULT_SETTINGS: Settings = { id: "settings", dayEndMinute: DEFAULT_DAY_END_MINUTE, weekStart: 1, theme: "original", mode: "system", sound: false, layoutId: null, homeLayoutId: null, lastBackupAt: null, showClasses: true };

const MODES: readonly string[] = ["system", "light", "dark"];

/** Settings as saved, with defaults filled in. Before themes existed, `theme` held the light/dark choice. */
export function readSettings(saved: Partial<Settings> | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...saved };
  if (MODES.includes(s.theme)) return { ...s, theme: DEFAULT_SETTINGS.theme, mode: saved?.mode ?? (s.theme as Settings["mode"]) };
  return s;
}
export const DEFAULT_TIMER: Timer = { id: "timer", sessionId: null, runningSince: null, bankedSeconds: 0, lastActiveAt: null };
export const DEFAULT_QUEUE: QueueState = { id: "queue", day: null, skipped: [], pinnedId: null };
/** For reminders saved before they had an interval. */
export const DEFAULT_REMINDER_DAYS = 7;

export type Records = { [K in TableName]: Tables[K][] };

/** Builds a snapshot from table contents. Missing one-of-a-kind records get their defaults. */
export function fromRecords(r: Records): Snapshot {
  const meta = (id: string) => r.meta.find((m) => m.id === id);
  const settings = readSettings(meta("settings") as Settings | undefined);
  return {
    tasks: r.tasks,
    sessions: r.sessions.map((s) => withWorkByDay(s, settings.dayEndMinute)),
    slots: r.slots,
    events: r.events,
    projects: r.projects,
    reminders: r.reminders.map((x) => ({ ...x, everyDays: x.everyDays ?? DEFAULT_REMINDER_DAYS })), // made before everyDays existed
    missed: r.missed,
    categories: [...r.categories].sort((a, b) => a.order - b.order),
    tags: [...r.tags].sort((a, b) => a.order - b.order),
    taskTypes: [...r.taskTypes].sort((a, b) => a.name.localeCompare(b.name)),
    layouts: [...r.layouts].sort((a, b) => a.order - b.order),
    classes: [...r.classes].sort((a, b) => a.order - b.order),
    assignments: [...r.assignments].sort((a, b) => a.order - b.order),
    timer: { ...DEFAULT_TIMER, ...(meta("timer") as Timer | undefined) },
    queue: { ...DEFAULT_QUEUE, ...(meta("queue") as QueueState | undefined) },
    settings,
    draft: (meta("draft") as Draft | undefined) ?? null,
  };
}

export function toRecords(s: Snapshot): Records {
  return {
    tasks: s.tasks,
    sessions: s.sessions,
    slots: s.slots,
    events: s.events,
    projects: s.projects,
    reminders: s.reminders,
    missed: s.missed,
    categories: s.categories,
    tags: s.tags,
    taskTypes: s.taskTypes,
    layouts: s.layouts,
    classes: s.classes,
    assignments: s.assignments,
    meta: [s.timer, s.queue, s.settings, ...(s.draft ? [s.draft] : [])],
  };
}

export const emptySnapshot = (): Snapshot =>
  fromRecords({ tasks: [], sessions: [], slots: [], events: [], projects: [], reminders: [], missed: [], categories: [], tags: [], taskTypes: [], layouts: [], classes: [], assignments: [], meta: [] });

/** The snapshot after a changeset, computed in memory (deletes first, then saves, like the database). */
export function applyToSnapshot(s: Snapshot, c: Changeset): Snapshot {
  const r = toRecords(s) as Record<TableName, { id: string }[]>;
  const out = {} as Record<TableName, { id: string }[]>;
  for (const table of TABLES) {
    const gone = new Set(c.del[table] ?? []);
    const byId = new Map(r[table].filter((x) => !gone.has(x.id)).map((x) => [x.id, x]));
    for (const rec of (c.put[table] ?? []) as { id: string }[]) byId.set(rec.id, rec);
    out[table] = [...byId.values()];
  }
  return fromRecords(out as Records);
}
