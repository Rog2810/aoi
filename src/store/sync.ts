import { recordProblem } from "../core/commands/backup";
import { isEmptyData } from "../core/commands/data";
import { canonical, changesSince, mergeIncoming, readIncoming, shared, splitKey, type Change, type SyncMap } from "../core/sync";
import { applyChanges, readRecords, readSnapshot, tablesOf, type AoiStore } from "./db";

/**
 * The synced copy, wherever it is kept. It only stores and hands out records; all the merging happens on the devices.
 * Its version goes up by one with every accepted push.
 */
export interface Remote {
  /** Everything that changed after `since`, each record once, as it is now. */
  pull(since: number): Promise<{ version: number; changes: Change[] }>;
  /** Saves all of it, or nothing if another device pushed after `since` (then null). Resolves to the new version. */
  push(since: number, changes: Change[]): Promise<number | null>;
}

/** Something the user has to be told, in words they can act on. Anything else that goes wrong is a failed connection. */
export class SyncProblem extends Error {}

/** This device still has the data of another account. `email` is empty when that isn't known. */
export class OtherOwner extends Error {
  constructor(readonly email: string) {
    super("This device has another account's data");
  }
}

/** The account that is signed in. */
export interface Account {
  id: string;
  email: string;
}
const NOBODY: Account = { id: "", email: "" };

const MAX_TRIES = 5;

/**
 * Syncs once: fetch, merge, send. Safe to stop at any point and to run again, because the base is only moved after
 * each step has been saved. Nothing is read from or written to the database while waiting for the network inside a
 * transaction, so Aoi can be used meanwhile. Two people's data is never combined: that throws OtherOwner.
 */
export async function syncOnce(db: AoiStore, remote: Remote, who: Account = NOBODY, clock: () => Date = () => new Date()): Promise<void> {
  const account = who.id;
  await checkOwner(db, who);
  const known = await db.syncState.get("sync");
  if (known && known.account !== account) await forgetSync(db);
  for (let i = 0; i < MAX_TRIES; i++) {
    const since = (await db.syncState.get("sync"))?.version ?? 0;
    let pulled = await remote.pull(since);
    // The copy is older than what we have seen: it was emptied or replaced. Start over and combine everything.
    const restart = pulled.version < since;
    if (restart) pulled = await remote.pull(0);
    pulled = { ...pulled, changes: readIncoming(pulled.changes) };
    for (const { key, record } of pulled.changes) {
      const problem = record && recordProblem(splitKey(key).table, record);
      if (problem) throw new SyncProblem(`Another device sent something this version of Aoi can’t read. Update Aoi here, then sync again. (${problem})`);
    }
    const outgoing = await merge(db, who, since, restart, pulled, clock());
    if (!outgoing) continue; // another tab synced meanwhile
    const version = outgoing.length ? await remote.push(pulled.version, outgoing) : pulled.version;
    if (version === null) continue; // another device was first: fetch its changes too
    await db.transaction("rw", [db.synced, db.syncState], async () => {
      if ((await db.syncState.get("sync"))?.version !== pulled.version) return; // another tab went further already
      await db.synced.bulkDelete(outgoing.filter((c) => !c.record).map((c) => c.key));
      await db.synced.bulkPut(outgoing.flatMap(({ key, record }) => (record ? [{ key, record }] : [])));
      await db.syncState.put({ id: "sync", account, version, lastSyncedAt: clock().toISOString() });
    });
    return;
  }
  throw new SyncProblem("Another device keeps changing things. Aoi will try again shortly.");
}

async function checkOwner(db: AoiStore, who: Account): Promise<void> {
  const owner = await db.owner.get("owner");
  const last = owner?.account ?? (await db.syncState.get("sync"))?.account; // versions before `owner` kept only this
  if (last === undefined || last === who.id) return;
  if (owner && owner.email !== "" && owner.email === who.email) return; // deleted their account and made it again
  const snap = await readSnapshot(db);
  if (!isEmptyData(snap) || snap.layouts.length) throw new OtherOwner(owner?.email ?? "");
}

/** Saves what came in, and returns what has to go out. Null if this device was synced by another tab in between. */
function merge(db: AoiStore, who: Account, since: number, restart: boolean, pulled: { version: number; changes: Change[] }, now: Date): Promise<Change[] | null> {
  return db.transaction("rw", [...tablesOf(db), db.synced, db.syncState, db.owner], async () => {
    const state = await db.syncState.get("sync");
    if ((state?.version ?? 0) !== since) return null;
    const base: SyncMap = restart ? new Map() : new Map((await db.synced.toArray()).map((x) => [x.key, x.record]));
    const local = await readRecords(db);
    const merged = mergeIncoming(local, base, pulled.changes, now);
    await applyChanges(db, merged.changes);
    if (restart) await db.synced.clear();
    await db.synced.bulkDelete(pulled.changes.filter((c) => !c.record).map((c) => c.key));
    await db.synced.bulkPut(pulled.changes.flatMap(({ key, record }) => (record ? [{ key, record }] : [])));
    await db.syncState.put({ id: "sync", account: who.id, version: pulled.version, lastSyncedAt: state?.lastSyncedAt ?? null });
    await db.owner.put({ id: "owner", account: who.id, email: who.email });
    const out = changesSince(merged.base, shared(await readRecords(db)));
    // As plain JSON in a fixed order, so what we remember is exactly what the other devices get.
    return out.map((c) => ({ key: c.key, record: c.record && JSON.parse(canonical(c.record)) }));
  });
}

/** Forgets what was synced. The data stays, here and in the synced copy; connecting again combines the two. */
export const forgetSync = (db: AoiStore): Promise<void> =>
  db.transaction("rw", [db.synced, db.syncState], async () => {
    await db.synced.clear();
    await db.syncState.clear();
  });

/** The account is gone, so the data left here is nobody's: any account may take it in. */
export const disown = (db: AoiStore): Promise<void> =>
  db.transaction("rw", [db.synced, db.syncState, db.owner], async () => {
    await forgetSync(db);
    await db.owner.clear();
  });

/** Removes everything from this device, settings included. The synced copy keeps it: nothing is sent as deleted. */
export const emptyDevice = (db: AoiStore): Promise<void> =>
  db.transaction("rw", [...tablesOf(db), db.synced, db.syncState, db.owner], async () => {
    for (const t of tablesOf(db)) await t.clear();
    await disown(db);
  });
