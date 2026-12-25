"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { fail, type Command, type Result } from "@/core/command";
import { dayOf } from "@/core/day";
import type { DateKey } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { getStore, readSnapshot, run, type AoiStore } from "./db";

/**
 * How React talks to the data. Components read with useSnapshot() and change things only with useDispatch().
 * The screen is always what the database holds, in every tab: one live query reads it, and every component shares
 * that one snapshot (each having its own meant a full copy of the data per component, on every change).
 */
const StoreCtx = createContext<AoiStore | null>(null);
const SnapshotCtx = createContext<Snapshot | undefined>(undefined);

/** The database opens only in the browser, so the server-rendered first pass sees no store (loading). */
export function StoreProvider({ children, store }: { children: ReactNode; store?: AoiStore }) {
  const [db, setDb] = useState<AoiStore | null>(store ?? null);
  useEffect(() => {
    if (!db) setDb(getStore());
  }, [db]);
  const snap = useLiveQuery(() => (db ? readSnapshot(db) : undefined), [db]);
  return (
    <StoreCtx.Provider value={db}>
      <SnapshotCtx.Provider value={snap}>{children}</SnapshotCtx.Provider>
    </StoreCtx.Provider>
  );
}

/** All data, kept live. Undefined while loading. Shared by every component, so never change it in place. */
export const useSnapshot = (): Snapshot | undefined => useContext(SnapshotCtx);

/** The database itself, for the rest of the store. Components use useSnapshot and useDispatch. */
export const useStore = (): AoiStore | null => useContext(StoreCtx);

/** Sends a command. Resolves with its result, so forms can show the messages from a failed one. */
export function useDispatch(): <A>(command: Command<A>, args: A) => Promise<Result> {
  const db = useContext(StoreCtx);
  return useCallback(
    <A,>(command: Command<A>, args: A) => (db ? run(db, command, args) : Promise.resolve(fail("Aoi is still loading. Try again in a moment."))),
    [db],
  );
}

/**
 * One clock for the whole app: the current time and the user's day (which ends at the day-end setting, not midnight).
 * Updates every 30 seconds and whenever the tab comes back into view. Null until mounted.
 */
const ClockCtx = createContext<{ now: Date; today: DateKey } | null>(null);

export function ClockProvider({ children }: { children: ReactNode }) {
  const snap = useSnapshot();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const value = now ? { now, today: dayOf(now, snap?.settings.dayEndMinute) } : null;
  return <ClockCtx.Provider value={value}>{children}</ClockCtx.Provider>;
}

export const useClock = () => useContext(ClockCtx);
