"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSnapshot, useStore } from "./react";
import { canSync, getSupabase, SignedOut, supabaseRemote } from "./supabase";
import { forgetSync, syncOnce, SyncProblem } from "./sync";

/** After a change, wait this long for the next one before sending. */
const SETTLE_MS = 2000;
/** How often to look for changes from other devices while Aoi is on screen. */
const LOOK_MS = 30_000;

export interface Sync {
  /** False when this copy of Aoi has no sync database set up. */
  available: boolean;
  /** The email signed in with, or null. */
  account: string | null;
  busy: boolean;
  offline: boolean;
  /** Something only the user can put right. */
  problem: string | null;
  lastSyncedAt: string | null;
  /** Resolves to a message when it didn't work. */
  signIn: (email: string, password: string) => Promise<string | null>;
  /** The data stays on this device. */
  signOut: () => Promise<void>;
  syncNow: () => void;
}

const nothing = async () => undefined;
const OFF: Sync = { available: false, account: null, busy: false, offline: false, problem: null, lastSyncedAt: null, signIn: async () => "Syncing isn’t set up.", signOut: nothing, syncNow: () => undefined };
const SyncCtx = createContext<Sync>(OFF);
export const useSync = (): Sync => useContext(SyncCtx);

const SIGNED_OUT = "You’ve been signed out. Sign in again to carry on syncing.";

/** Keeps this device in sync while Aoi is open: after changes, when it comes back into view or online, and every 30 seconds. */
export function SyncProvider({ children }: { children: ReactNode }) {
  return canSync ? <Syncing>{children}</Syncing> : <>{children}</>;
}

function Syncing({ children }: { children: ReactNode }) {
  const db = useStore();
  const snap = useSnapshot();
  const state = useLiveQuery(() => db?.syncState.get("sync"), [db]);
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  /** False until the remembered sign-in has been looked up. */
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Set while the user signs out themselves, so that isn't reported as a problem. */
  const leaving = useRef(false);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    let stop = () => undefined as void;
    let gone = false;
    void getSupabase().then((supabase) => {
      if (gone) return;
      // Also called at once with the remembered sign-in, and when another tab signs in or out.
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        const next = session ? { id: session.user.id, email: session.user.email ?? "" } : null;
        setAsked(true);
        setUser((cur) => (cur?.id === next?.id && cur?.email === next?.email ? cur : next));
        if (session) setProblem((p) => (p === SIGNED_OUT ? null : p));
        else if (event === "SIGNED_OUT" && !leaving.current) setProblem(SIGNED_OUT);
      });
      stop = () => data.subscription.unsubscribe();
    }).catch(() => setOffline(true)); // the sign-in code itself couldn't be loaded
    return () => {
      gone = true;
      stop();
    };
  }, []);

  const userId = user?.id;
  const current = useRef(userId);
  current.current = userId;
  const sync = useCallback(async () => {
    if (!db || !userId) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      do {
        again.current = false;
        // One tab at a time; the others see the result, because they share the database.
        await navigator.locks.request("aoi-sync", () => syncOnce(db, supabaseRemote, userId));
      } while (again.current);
      setOffline(false);
      setProblem(null);
    } catch (e) {
      again.current = false;
      if (current.current !== userId) return; // signed out while this was going on
      if (e instanceof SyncProblem) setProblem(e.message);
      else if (e instanceof SignedOut) {
        setUser(null);
        setProblem(SIGNED_OUT);
      }
      else setOffline(true); // tried again by itself
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [db, userId]);

  // After any change here. Changes that just came in count too: that sync finds nothing to send.
  useEffect(() => {
    if (!snap) return;
    const id = window.setTimeout(() => void sync(), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [snap, sync]);

  useEffect(() => {
    void sync();
    const id = window.setInterval(() => document.visibilityState === "visible" && void sync(), LOOK_MS);
    // Leaving counts too: the last change may not have been sent yet.
    const now = () => void sync();
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
    };
  }, [sync]);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const { error } = await (await getSupabase()).auth.signInWithPassword({ email, password });
      if (!error) return null;
      if (error.code === "invalid_credentials") return "That email and password don’t match an account.";
      if (error.status) return error.message;
    } catch {
      /* no connection: said below */
    }
    return "Aoi couldn’t reach the sync service. Check your connection and try again.";
  }, []);

  const signOut = useCallback(async () => {
    leaving.current = true;
    try {
      // Only this device; the others stay signed in.
      await (await getSupabase()).auth.signOut({ scope: "local" });
      if (db) await navigator.locks.request("aoi-sync", () => forgetSync(db));
      setProblem(null);
      setOffline(false);
    } finally {
      leaving.current = false;
    }
  }, [db]);

  // This device was syncing, but its sign-in ran out while Aoi was closed.
  const lost = asked && !user && state !== undefined;
  const value = useMemo<Sync>(
    () => ({ available: true, account: user?.email ?? null, busy, offline, problem: problem ?? (lost ? SIGNED_OUT : null), lastSyncedAt: state?.lastSyncedAt ?? null, signIn, signOut, syncNow: () => void sync() }),
    [user, busy, offline, problem, lost, state, signIn, signOut, sync],
  );
  return <SyncCtx.Provider value={value}>{children}</SyncCtx.Provider>;
}
