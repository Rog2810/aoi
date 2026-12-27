"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AoiStore } from "./db";
import { GoogleSender, type GoogleStatus } from "./google";
import { supabaseGoogle } from "./supabase";
import { SyncProblem } from "./sync";

/** Sending events straight to Google Calendar. Its actions resolve to a message when they didn't work. */
export interface Google {
  /** Undefined until it has been looked up. */
  status: GoogleStatus | undefined;
  /** Back from Google and finishing the connection. */
  busy: boolean;
  /** How that went, to be shown once. */
  news: { ok: boolean; message: string } | null;
  clearNews: () => void;
  /** Leaves the page for Google, which sends the user back to Settings. */
  connect: () => Promise<string | null>;
  /** Also deletes the calendar Aoi made there. */
  disconnect: () => Promise<string | null>;
}

/** Remembers that this tab went to Google, so only its own answer is accepted. */
const WAITING = "aoi-google";
const redirect = () => `${window.location.origin}/settings`;
const wordsOf = (e: unknown) => (e instanceof SyncProblem ? e.message : "That didn’t work. Check your connection and try again.");

/** The answer Google sent the user back with, once. It is taken out of the address, so a reload doesn't use it again. */
function takeAnswer(): { code: string } | { error: string } | null {
  const q = new URLSearchParams(window.location.search);
  const state = q.get("state");
  if (!state || window.location.pathname !== "/settings") return null;
  const expected = sessionStorage.getItem(WAITING);
  sessionStorage.removeItem(WAITING);
  window.history.replaceState(null, "", window.location.pathname);
  const code = q.get("code");
  if (code && state === expected) return { code };
  return { error: q.get("error") === "access_denied" ? "Google Calendar wasn’t connected." : "Google Calendar wasn’t connected. Try again from here." };
}

/** `userId` is undefined when signed out; `asked` says whether that is certain yet. `send` is to be called after every sync. */
export function useGoogle(db: AoiStore | null, userId: string | undefined, asked: boolean): { google: Google; send: () => void } {
  const sender = useMemo(() => (db && userId ? new GoogleSender(db, supabaseGoogle) : null), [db, userId]);
  const [found, setFound] = useState<{ userId: string; status: GoogleStatus }>();
  const status = found && found.userId === userId ? found.status : undefined;
  const [code, setCode] = useState<string | null>(null);
  const [news, setNews] = useState<Google["news"]>(null);
  const clearNews = useCallback(() => setNews(null), []);
  /** The code being used: it works only once, however often the effect below runs. */
  const used = useRef<string | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  const send = useCallback(async () => {
    if (!sender || !userId) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        // Apart from the sync's own lock: the first send can take a while, and syncing carries on meanwhile.
        const next = await navigator.locks.request("aoi-google", () => sender.update());
        if (next) setFound({ userId, status: next });
      } while (again.current);
    } catch {
      /* no connection: the next sync tries again */
    } finally {
      running.current = false;
    }
  }, [sender, userId]);

  useEffect(() => {
    const answer = takeAnswer();
    if (answer && "code" in answer) setCode(answer.code);
    else if (answer) setNews({ ok: false, message: answer.error });
  }, []);

  // Back from Google: finish as soon as the sign-in is known.
  useEffect(() => {
    if (!code || !asked) return;
    if (!sender) {
      setCode(null);
      setNews({ ok: false, message: "Sign in to sync first, then connect Google Calendar." });
      return;
    }
    if (used.current === code) return;
    used.current = code;
    void supabaseGoogle.finish(code, redirect(), Intl.DateTimeFormat().resolvedOptions().timeZone).then(
      () => ({ ok: true, message: "Google Calendar connected. Your events are on their way." }),
      (e: unknown) => ({ ok: false, message: wordsOf(e) }),
    ).then((result) => {
      setCode(null);
      setNews(result);
      sender.forget();
      void send();
    });
  }, [code, asked, sender, send]);

  const google = useMemo<Google>(() => ({
    status,
    busy: code !== null,
    news,
    clearNews,
    connect: async () => {
      try {
        const state = crypto.randomUUID();
        const url = await supabaseGoogle.start(redirect(), state);
        sessionStorage.setItem(WAITING, state);
        window.location.assign(url);
        return null;
      } catch (e) {
        return wordsOf(e);
      }
    },
    disconnect: async () => {
      try {
        await navigator.locks.request("aoi-google", () => supabaseGoogle.disconnect());
        sender?.forget();
        void send();
        if (userId) setFound({ userId, status: { connected: false, lost: false, lastSentAt: null, problem: null } });
        return null;
      } catch (e) {
        return wordsOf(e);
      }
    },
  }), [status, code, news, clearNews, sender, send, userId]);
  return { google, send: () => void send() };
}
