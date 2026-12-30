import Dexie, { type Table } from "dexie";
import { TABLES, type Changeset, type TableName, type Tables } from "../core/changeset";
import type { Command, Result } from "../core/command";
import { fromRecords, type Records, type Snapshot } from "../core/snapshot";
import type { Rec } from "../core/sync";

/**
 * The only file that knows about IndexedDB. A fresh database ("aoi2"), separate from the prototype's "aoi".
 * Never edit a published version: add a new `this.version(n)` that lists only what changed.
 */
export class AoiStore extends Dexie {
  tasks!: Table<Tables["tasks"], string>;
  sessions!: Table<Tables["sessions"], string>;
  slots!: Table<Tables["slots"], string>;
  events!: Table<Tables["events"], string>;
  projects!: Table<Tables["projects"], string>;
  reminders!: Table<Tables["reminders"], string>;
  missed!: Table<Tables["missed"], string>;
  categories!: Table<Tables["categories"], string>;
  tags!: Table<Tables["tags"], string>;
  taskTypes!: Table<Tables["taskTypes"], string>;
  layouts!: Table<Tables["layouts"], string>;
  classes!: Table<Tables["classes"], string>;
  assignments!: Table<Tables["assignments"], string>;
  meta!: Table<Tables["meta"], string>;

  /** Not the user's data but this device's notes for syncing (see store/sync.ts), so they are not in TABLES. */
  synced!: Table<{ key: string; record: Rec }, string>;
  syncState!: Table<SyncState, string>;
  owner!: Table<Owner, string>;

  constructor(name = "aoi2") {
    super(name);
    this.version(1).stores({
      tasks: "id, parentId, projectId",
      sessions: "id, ownerId",
      slots: "id, &sessionId, date", // & = unique: a session can have only one slot
      events: "id, date",
      projects: "id",
      reminders: "id",
      missed: "id, date",
      meta: "id",
    });
    // v2: categories, tags and task types are stored (created inline from forms) instead of fixed in code.
    this.version(2).stores({ categories: "id", tags: "id", taskTypes: "id" });
    // v3: the Layouts page.
    this.version(3).stores({ layouts: "id" });
    // v4: the Classes page.
    this.version(4).stores({ classes: "id", assignments: "id, classId" });
    // v5: what this device last synced.
    this.version(5).stores({ synced: "key", syncState: "id" });
    // v6: whose data this is.
    this.version(6).stores({ owner: "id" });
  }
}

export interface SyncState {
  id: "sync";
  /** The version of the synced copy this device has seen. */
  version: number;
  /** Whose copy that was. Signing in as someone else starts over. */
  account: string;
  lastSyncedAt: string | null;
}

/** The account this device's data was last synced with. Unlike SyncState, it stays after signing out, because the data does too. */
export interface Owner {
  id: "owner";
  account: string;
  email: string;
}

export const tablesOf = (db: AoiStore) => TABLES.map((t) => db.table(t));

/** Reads everything. Fine at personal scale (thousands of records); revisit if that ever changes. */
export const readSnapshot = async (db: AoiStore): Promise<Snapshot> => fromRecords(await readRecords(db));

export async function readRecords(db: AoiStore): Promise<Records> {
  const lists = await Promise.all(TABLES.map((t) => db.table(t).toArray()));
  return Object.fromEntries(TABLES.map((t, i) => [t, lists[i]])) as Records;
}

/** Writes a changeset: deletes first, then saves. Call inside a transaction (run does). */
export async function applyChanges(db: AoiStore, c: Changeset): Promise<void> {
  for (const t of TABLES) {
    const ids = c.del[t];
    if (ids?.length) await db.table(t).bulkDelete(ids);
  }
  for (const t of TABLES) {
    const records = c.put[t as TableName];
    if (records?.length) await db.table(t).bulkPut(records);
  }
}

/**
 * Runs a command in ONE read-write transaction: read the current data, work out the changes, save them.
 * If anything throws (for example a second slot for the same session), nothing is saved at all.
 */
export function run<A>(db: AoiStore, command: Command<A>, args: A, now: Date = new Date()): Promise<Result> {
  return db.transaction("rw", tablesOf(db), async () => {
    const snap = await readSnapshot(db);
    const result = command({ snap, now, newId: () => crypto.randomUUID() }, args);
    if (result.ok) await applyChanges(db, result.changes);
    return result;
  });
}

let shared: AoiStore | undefined;
/** One connection per browser tab. Browser only: call after the page has mounted. */
export const getStore = (): AoiStore => (shared ??= new AoiStore());
