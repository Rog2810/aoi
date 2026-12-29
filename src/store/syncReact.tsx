"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CalendarLink } from "./calendarLink";
import type { AoiStore } from "./db";
import { useSnapshot, useStore } from "./react";
import { canSync, deleteSupabaseAccount, getSupabase, SignedOut, supabaseCalendar, supabaseGoogle, supabaseRemote } from "./supabase";
import { disown, emptyDevice, forgetSync, OtherOwner, syncOnce, SyncProblem, type Account } from "./sync";
import { useGoogle, type Google } from "./useGoogle";

/** After a change, wait this long for the next one before sending. */
const SETTLE_MS = 2000;
/** How often to look for changes from other devices while Aoi is on screen. */
const LOOK_MS = 30_000;

export interface Sync {
  /** False when this copy of Aoi has no sync database set up. */
  available: boolean;
  /** The email signed in with, or null. Also null while `other` is waiting for an answer. */
  account: string | null;
  busy: boolean;
  offline: boolean;
  /** Something only the user can put right. */
  problem: string | null;
  lastSyncedAt: string | null;
  /** Resolves to a message when it didn't work. */
  signIn: (email: string, password: string) => Promise<string | null>;
  /** `token` is Google's proof of who signed in, and `nonce` what it was asked for with. Makes the account if there is none. */
  signInWithGoogle: (token: string, nonce: string) => Promise<string | null>;
  /** The data stays on this device. */
  signOut: () => Promise<void>;
  /** Syncs first, and does nothing if that fails, so nothing is lost. */
  signOutAndRemove: () => Promise<string | null>;
  /** Deletes the account with everything online. The data stays on this device. */
  deleteAccount: () => Promise<string | null>;
  /** Someone signed in where another account's data still is. Nothing syncs until they replace it or sign out. */
  other: { email: string; previous: string; replace: () => Promise<string | null> } | null;
  syncNow: () => void;
  calendar: Calendar;
  google: Google;
}

/** The link that calendar apps read the events from. Its actions resolve to a message when they didn't work. */
export interface Calendar {
  /** Null when it's off; undefined while that isn't known (signed out, or not looked up yet). */
  link: string | null | undefined;
  turnOn: () => Promise<string | null>;
  renew: () => Promise<string | null>;
  turnOff: () => Promise<string | null>;
}

const nothing = async () => undefined;
const notSetUp = async () => "Syncing isn’t set up.";
const NO_CALENDAR: Calendar = { link: undefined, turnOn: notSetUp, renew: notSetUp, turnOff: notSetUp };
const NO_GOOGLE: Google = { status: undefined, busy: false, news: null, clearNews: () => undefined, connect: notSetUp, disconnect: notSetUp };
const OFF: Sync = { available: false, account: null, busy: false, offline: false, problem: null, lastSyncedAt: null, signIn: notSetUp, signInWithGoogle: notSetUp, signOut: nothing, signOutAndRemove: notSetUp, deleteAccount: notSetUp, other: null, syncNow: () => undefined, calendar: NO_CALENDAR, google: NO_GOOGLE };
const SyncCtx = createContext<Sync>(OFF);
export const useSync = (): Sync => useContext(SyncCtx);

const UNREACHABLE = "Aoi couldn’t reach the sync service. Check your connection and try again.";
const OTHER_OWNER = "This browser has someone else’s data, so nothing is syncing.";
const SIGNED_OUT = "You’ve been signed out. Sign in again to carry on syncing.";

/** Keeps this device in sync while Aoi is open: after changes, when it comes back into view or online, and every 30 seconds. */
export function SyncProvider({ children }: { children: ReactNode }) {
  return canSync ? <Syncing>{children}</Syncing> : <>{children}</>;
}

function Syncing({ children }: { children: ReactNode }) {
  const db = useStore();
  const snap = useSnapshot();
  const state = useLiveQuery(() => db?.syncState.get("sync"), [db]);
  const [user, setUser] = useState<Account | null>(null);
  /** False until the remembered sign-in has been looked up. */
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Whose data is in the way: the account it was found for, and the email it belongs to. */
  const [clash, setClash] = useState<{ userId: string; previous: string } | null>(null);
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
  const email = user?.email ?? "";
  const previous = clash && clash.userId === userId ? clash.previous : null;
  /** Undefined too while someone else's data is here, so none of it goes to this account's calendars. */
  const calendarUser = previous === null ? userId : undefined;
  const current = useRef(userId);
  current.current = userId;
  const calendarLink = useMemo(() => (db && calendarUser ? new CalendarLink(db, supabaseCalendar(calendarUser)) : null), [db, calendarUser]);
  const [found, setFound] = useState<{ userId: string; link: string | null }>();
  const link = found && found.userId === userId ? found.link : undefined;
  const { google, send } = useGoogle(db, calendarUser, asked);
  const sendToGoogle = useRef(send);
  sendToGoogle.current = send;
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
        await navigator.locks.request("aoi-sync", async () => {
          await syncOnce(db, supabaseRemote, { id: userId, email });
          setClash(null);
          // Only after a sync, so the calendar never gets events that another device has already changed. If this
          // fails, syncing still worked, and the next sync tries the calendar again.
          const address = await calendarLink?.update().catch(() => undefined);
          if (address !== undefined) setFound({ userId, link: address });
        });
        sendToGoogle.current();
      } while (again.current);
      setOffline(false);
      setProblem(null);
    } catch (e) {
      again.current = false;
      if (current.current !== userId) return; // signed out while this was going on
      if (e instanceof OtherOwner) {
        setClash({ userId, previous: e.email });
        setProblem(OTHER_OWNER);
      }
      else if (e instanceof SyncProblem) setProblem(e.message);
      else if (e instanceof SignedOut) {
        setUser(null);
        setProblem(SIGNED_OUT);
      }
      else setOffline(true); // tried again by itself
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [db, userId, email, calendarLink]);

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
    return UNREACHABLE;
  }, []);

  const signInWithGoogle = useCallback(async (token: string, nonce: string) => {
    try {
      const { error } = await (await getSupabase()).auth.signInWithIdToken({ provider: "google", token, nonce });
      if (!error) return null;
      if (error.code === "signup_disabled") return "New accounts are turned off on this copy of Aoi.";
      if (error.status) return error.message;
    } catch {
      /* no connection: said below */
    }
    return UNREACHABLE;
  }, []);

  /**
   * Runs `before`, signs out here (the other devices stay signed in) and runs `after`. No tab can sync in between:
   * the ones that are waiting find themselves signed out.
   */
  const leave = useCallback(async (before: (() => Promise<unknown>) | null, after: (db: AoiStore) => Promise<void>) => {
    leaving.current = true;
    try {
      await navigator.locks.request("aoi-sync", async () => {
        await before?.();
        await (await getSupabase()).auth.signOut({ scope: "local" });
        if (db) await after(db);
      });
      setProblem(null);
      setOffline(false);
    } finally {
      leaving.current = false;
    }
  }, [db]);
  const signOut = useCallback(() => leave(null, forgetSync), [leave]);

  const signOutAndRemove = useCallback(async () => {
    if (!db || !userId) return SIGNED_OUT;
    try {
      await leave(() => syncOnce(db, supabaseRemote, { id: userId, email }), emptyDevice);
      return null;
    } catch {
      return "Your latest changes couldn’t be synced, so nothing was removed. Check your connection and try again.";
    }
  }, [db, userId, email, leave]);

  const { disconnect } = google;
  const deleteAccount = useCallback(async () => {
    if (!userId) return SIGNED_OUT;
    try {
      // What the account made elsewhere goes first: afterwards nobody could remove it.
      const status = await supabaseGoogle.status();
      const problem = status.connected || status.lost ? await disconnect() : null;
      if (problem) return problem;
      await leave(async () => {
        await supabaseCalendar(userId).clear();
        await deleteSupabaseAccount();
      }, disown);
      return null;
    } catch (e) {
      return e instanceof SyncProblem ? e.message : "Your account couldn’t be deleted. Check your connection and try again.";
    }
  }, [userId, disconnect, leave]);

  const replace = useCallback(async () => {
    if (!db) return UNREACHABLE;
    try {
      await navigator.locks.request("aoi-sync", () => emptyDevice(db));
      setClash(null);
      setProblem(null);
      void sync();
      return null;
    } catch {
      return "That didn’t work, so nothing was removed.";
    }
  }, [db, sync]);
  const other = useMemo(() => (previous === null ? null : { email, previous, replace }), [email, previous, replace]);

  const calendar = useMemo<Calendar>(() => {
    const act = async (change: (l: CalendarLink) => Promise<string | null>) => {
      if (!calendarLink || !userId) return "Sign in to sync first.";
      try {
        const address = await navigator.locks.request("aoi-sync", async () => {
          try {
            return await change(calendarLink);
          } catch (e) {
            // It may have stopped halfway: show what is really there.
            const now = await calendarLink.look().catch(() => undefined);
            if (now !== undefined) setFound({ userId, link: now });
            throw e;
          }
        });
        setFound({ userId, link: address });
        return null;
      } catch (e) {
        return e instanceof SyncProblem ? e.message : "That didn’t work. Check your connection and try again.";
      }
    };
    return { link, turnOn: () => act((l) => l.turnOn()), renew: () => act((l) => l.renew()), turnOff: () => act(async (l) => (await l.turnOff(), null)) };
  }, [calendarLink, userId, link]);

  // This device was syncing, but its sign-in ran out while Aoi was closed.
  const lost = asked && !user && state !== undefined;
  const value = useMemo<Sync>(
    () => ({ available: true, account: other ? null : user?.email ?? null, other, busy, offline, problem: problem ?? (lost ? SIGNED_OUT : null), lastSyncedAt: state?.lastSyncedAt ?? null, signIn, signInWithGoogle, signOut, signOutAndRemove, deleteAccount, syncNow: () => void sync(), calendar, google }),
    [user, busy, offline, problem, lost, state, other, signIn, signInWithGoogle, signOut, signOutAndRemove, deleteAccount, sync, calendar, google],
  );
  return <SyncCtx.Provider value={value}>{children}</SyncCtx.Provider>;
}
