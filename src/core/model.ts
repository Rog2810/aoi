/**
 * What Aoi stores. Only facts are stored: "this session has a slot", "this task was completed on this day".
 * Everything that can be worked out from facts (a task being in progress, a session being scheduled or missed,
 * a task's total estimate, display numbers) is calculated in derive.ts and never saved.
 */
export type ID = string;
/** A calendar date, "YYYY-MM-DD". Which date counts as "today" is decided in day.ts. */
export type DateKey = string;
/** A moment in time, as an ISO string. */
export type Iso = string;

/** Fields every stored record has. `rev` goes up by one on every edit, ready for sync later. */
export interface Base {
  id: ID;
  createdAt: Iso;
  updatedAt: Iso;
  rev: number;
}

/** When something was closed, and which of the user's days that was. */
export interface Closed {
  at: Iso;
  day: DateKey;
}

/** Colour keys for categories. Each maps to a design token (--cat-<key>) with a light and a dark shade. */
export const CATEGORY_COLORS = ["slate", "clay", "sage", "plum", "ochre", "teal", "rose", "stone"] as const;
export type CategoryColor = (typeof CATEGORY_COLORS)[number];

/** A broad area of life or work (School, Work). A task or event has at most two. Its colour marks it everywhere. */
export interface Category extends Base {
  name: string;
  color: CategoryColor;
  order: number;
  /** Written in Settings, like a tag's and a task type's. */
  notes?: string;
}

/** A free label (Reading, Group Work). No limit per task. */
export interface Tag extends Base {
  name: string;
  order: number;
  notes?: string;
}

/** What kind of work a task is (Essay, Lab report). One per task; past ones of the same type suggest an estimate. */
export interface TaskType extends Base {
  name: string;
  notes?: string;
}

export interface Task extends Base {
  title: string;
  notes?: string;
  /** The day its calendar line begins, never after the due date. Missing means the day it was created. It can be worked on before then. */
  startDate?: DateKey;
  dueDate: DateKey;
  dueTime?: string; // "HH:mm"
  preferredSessionMinutes?: number;
  categoryIds: string[];
  tagIds: string[];
  typeId?: ID;
  parentId?: ID; // a subtask is a full task linked to its parent
  projectId?: ID;
  /** The class it is for, and the graded assignment its time counts towards. Never an assignment without its class. */
  classId?: ID;
  assignmentId?: ID;
  /** Set when the user completes or cancels the task. Open tasks have no `closed`. */
  closed?: Closed & { kind: "completed" | "cancelled" };
}

export type OwnerType = "task" | "project";

/**
 * One block of work on a task or project. A task's sessions add up to its estimate.
 * `workedMinutes` is progress saved by the timer while the session is open.
 */
export interface Session extends Base {
  ownerType: OwnerType;
  ownerId: ID;
  /** Creation order within its owner. Display numbers are worked out separately (derive.ts). */
  seq: number;
  plannedMinutes: number;
  /** The length it was created with. Resizing on the timebox changes plannedMinutes; unscheduling puts this back. */
  defaultMinutes?: number;
  workedMinutes: number;
  /**
   * The worked minutes split by the day they were worked, so carrying a session over to another day doesn't move
   * its earlier minutes along. Always adds up to the worked minutes. See worked.ts.
   */
  workedByDay?: Record<DateKey, number>;
  /**
   * Set when the session is finished. `minutes` is the signed-off time used for reports; `timerMinutes` is kept
   * only when the timer measured something different. `by` says who closed it:
   * user = finished in the timer, task = closed because its task was completed, idle = paused too long.
   */
  closed?: Closed & { minutes: number; timerMinutes?: number; by: "user" | "task" | "idle" };
}

/**
 * A session placed on the timebox. The database allows at most one slot per session.
 * `date` is the user's day (see day.ts), and minutes count from midnight at the start of that date. A day runs
 * from its day-end time to the same time the next morning, so with a 4:00 AM day end the minutes go from 240 to
 * 1680: 1500 is 1:00 AM on the next calendar date, still part of this day. That is how sessions run past midnight.
 */
export interface Slot extends Base {
  sessionId: ID;
  date: DateKey;
  startMinute: number; // 9:05 AM = 545; 1:00 AM after midnight = 1500
  endMinute: number;
}

export type Recurrence = "never" | "daily" | "weekly" | "monthly";

/** How the user made it to one day of an event. Being exactly on time counts as early. */
export const ARRIVALS = ["early", "late", "missed"] as const;
export type Arrival = (typeof ARRIVALS)[number];
export interface AttendedDay {
  date: DateKey;
  how: Arrival;
}

export interface CalendarEvent extends Base {
  title: string;
  notes?: string;
  /** Where it is: a room, a building or an address. */
  place?: string;
  date: DateKey; // first occurrence
  startMinute: number;
  endMinute: number;
  recurrence: Recurrence;
  /** Last day a repeating event may fall on (inclusive). Missing means it repeats forever. Never set on one-off events. */
  repeatUntil?: DateKey;
  /** The days it was or will be called off, sorted. It still falls on them, but doesn't happen (see lib/events.ts). */
  cancelled?: DateKey[];
  /** How the user made it to single days, sorted by date. Days without a mark were never marked. */
  attendance?: AttendedDay[];
  /** Always chosen by the user. Exclusive events block sessions; the other kind allows parallel work. */
  overlapPolicy: "exclusive" | "allows-parallel-work";
  categoryIds: string[];
  tagIds: string[];
}

/** A container with no due date. Its sessions exist only while scheduled. */
export interface Project extends Base {
  title: string;
  notes?: string;
  categoryIds: string[];
  tagIds: string[];
  status: "active" | "paused" | "archived";
  weeklyTargetMinutes?: number;
}

/** One part of how a class is graded: "Labs, 25%, the lowest one dropped". Its assignments share the weight evenly, unless some have their own. */
export interface ClassPart {
  id: ID;
  name: string;
  /** In percent, as the syllabus has it. A class's weights may add up to something other than 100 (see grades.ts). */
  weight: number;
  /** How many of its lowest grades don't count. */
  dropLowest: number;
  /** Another part of the class whose average counts instead of this one's lowest grade, when that is higher. */
  replacedBy?: ID;
}

/** The parts of a school year, in calendar order. */
export const SEASONS = ["winter", "spring", "summer", "fall"] as const;
/** When a class is taken: Fall 2026. */
export interface Semester {
  season: (typeof SEASONS)[number];
  year: number;
}

/** What a class meets for. */
export const MEETING_KINDS = ["lecture", "lab", "tutorial"] as const;
export type MeetingKind = (typeof MEETING_KINDS)[number];
/** A time a class meets every week: a lecture on Monday, 10:00 to 11:20. One on another day is another record. The events for it are worked out in classTimes.ts. */
export interface ClassMeeting {
  id: ID;
  kind: MeetingKind;
  /** 0 = Sunday to 6 = Saturday. */
  weekday: number;
  startMinute: number;
  endMinute: number;
  /** The room or building. */
  place?: string;
}

/** One day a class doesn't meet at one of its times. */
export interface CancelledMeeting {
  meetingId: ID;
  date: DateKey;
}

/** How the user made it to one lecture, lab or tutorial. */
export interface AttendedMeeting extends AttendedDay {
  meetingId: ID;
}

/** A class the user takes, and how it is graded. Averages and predictions are worked out in grades.ts. */
export interface SchoolClass extends Base {
  name: string;
  code?: string;
  color: CategoryColor;
  /** The final grade the user is aiming for, in percent. */
  goal?: number;
  /** Classes from before semesters existed don't have one until the user picks it. */
  semester?: Semester;
  /** When it meets. Missing if the user didn't say. The first and last day of class are always there with it, and never without it. */
  meetings?: ClassMeeting[];
  firstDay?: DateKey;
  lastDay?: DateKey;
  /** The single lectures, labs and tutorials that were or will be called off. Ones of a time that is gone mean nothing. */
  cancelled?: CancelledMeeting[];
  /** How the user made it to single ones, sorted by date. */
  attendance?: AttendedMeeting[];
  parts: ClassPart[];
  order: number;
}

/** Something graded in a class. It can exist without a task; the tasks that count for it point at it. */
export interface Assignment extends Base {
  classId: ID;
  partId: ID;
  title: string;
  dueDate?: DateKey;
  /** The marks as given (18 out of 20), and the day they were entered. Missing until it is graded. */
  grade?: { score: number; outOf: number; day: DateKey };
  /** The day the user marked it completed: handed in or written. From then on it waits for its grade. */
  completedDay?: DateKey;
  /** Left out of the grade altogether. */
  excused?: boolean;
  /** Its own weight, in percent of the final grade like its part's. Without one it shares what is left of its part's weight. */
  weight?: number;
  /** Its place within its part. */
  order: number;
}

/** Repeats forever with no deadline. Marking it done resets "days since". */
export interface Reminder extends Base {
  title: string;
  lastDoneDay: DateKey;
  /** How often it should be done, in days (laundry 7, wash sheets 30). On that day it is due; after it, overdue. */
  everyDays: number;
  /** The day it was done before the latest Done, so that Done can be undone the same day. */
  previousDoneDay?: DateKey;
}

/** A scheduled session that was never started before its day ended. Kept for reports; it is not a completion. */
export interface MissedSession extends Base {
  sessionId: ID;
  ownerType: OwnerType;
  ownerId: ID;
  date: DateKey;
  startMinute: number;
  endMinute: number;
  plannedMinutes: number;
}

/**
 * The session timer, saved so it survives a reload and every open tab sees the same clock.
 * Running: `runningSince` is set. Paused: it is null and `bankedSeconds` holds the time so far.
 */
export interface Timer {
  id: "timer";
  sessionId: ID | null;
  runningSince: Iso | null;
  bankedSeconds: number;
  /** Last start, pause or progress save. A session left paused too long is ended from this. */
  lastActiveAt: Iso | null;
}

/** Today's queue choices: sessions sent to the back, and one pinned to the front. Reset each day. */
export interface QueueState {
  id: "queue";
  day: DateKey | null;
  skipped: ID[];
  pinnedId: ID | null;
}

export interface Settings {
  id: "settings";
  /** Minutes after midnight when the user's day ends. 240 = 4:00 AM, so 1 AM still counts as the day before. */
  dayEndMinute: number;
  weekStart: 0 | 1; // 0 = Sunday, 1 = Monday
  /** Which look (a theme id from ui/themes). Unknown ids fall back to the default theme when drawn. */
  theme: string;
  /** Light or dark, or follow the device. */
  mode: "system" | "light" | "dark";
  sound: boolean;
  /** The layout on show on the Layouts page. If it is null or gone, the first one shows. */
  layoutId: ID | null;
  /** The layout Home shows instead of its own widgets. If it is null or gone, Home is the original one. */
  homeLayoutId: ID | null;
  /** When the last backup file was made, or null if never. */
  lastBackupAt: Iso | null;
  /** Whether Classes is shown. Hiding it deletes nothing. */
  showClasses: boolean;
}

/** One widget's place on a layout, in grid cells (core/layout.ts). `widget` is an id from features/home/widgets. */
export interface PlacedWidget {
  widget: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A page of widgets the user put together (Focus, End of day). Each widget is on it at most once. */
export interface Layout extends Base {
  name: string;
  order: number;
  widgets: PlacedWidget[];
}

/** When a slot is, without the fields a saved record has. */
export type SlotTime = Pick<Slot, "date" | "startMinute" | "endMinute">;

/** A session as a draft has it. Only its length and its place are used while the real session still exists. */
export interface DraftSession {
  session: Session;
  /** Missing when the draft has it waiting. */
  slot?: SlotTime;
  /** Deleted (or, for a project's session, unscheduled) in the draft. */
  removed?: boolean;
  /** The real session when the draft last changed this one, to notice what happened to it since. Missing when it was made in the draft. */
  base?: { workedMinutes: number; defaultMinutes?: number };
  /** The session this one was split from in the draft. If that one turns out whole after all, this piece goes. */
  cutFrom?: ID;
}

/**
 * A plan being reworked on the Timebox while the real one stays as it is. It lists only the sessions it changes;
 * all others follow the real plan. See commands/draft.ts.
 */
export interface Draft {
  id: "draft";
  startedAt: Iso;
  sessions: DraftSession[];
}

/** One-of-a-kind records, kept together in the `meta` table. */
export type Meta = Timer | QueueState | Settings | Draft;
