/**
 * Sends Aoi's events to Google Calendar. It runs in Supabase (Edge Functions), because the key to Google has to stay
 * on a server. README.md says how to set it up; the tables are in supabase/sync.sql.
 *
 * This one file is everything, so it can be pasted into Supabase's editor. It has no imports for that reason.
 * It needs two secrets: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
 */
declare const Deno: { serve(handler: (r: Request) => Promise<Response>): void; env: { toObject(): Record<string, string> } } | undefined;

/** Only calendars this app made, and nothing else in the Google account. */
const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const CONSENT = "https://accounts.google.com/o/oauth2/v2/auth";
const OAUTH = "https://oauth2.googleapis.com";
const CALENDARS = "https://www.googleapis.com/calendar/v3/calendars";

/** Supabase stops a function after 150 seconds. What is left by then goes with the next send. */
const SEND_MS = 90_000;
const LOCK_MS = 150_000;
const AT_ONCE = 4;
const RETRY_MS = [1000, 2000, 4000];

type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;
interface Link { refresh_token: string | null; calendar_id: string | null; busy_until: string | null }
interface Outgoing { id: string; body: Record<string, unknown> }

/** Something to tell the user, in words. */
class Problem extends Error {}
/** Google no longer accepts the key: the user removed Aoi's access, or didn't use it for a long time. */
class Lost extends Error {}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

export async function handle(request: Request, env: Env, fetch: Fetch, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const db = database(env, fetch);
    // Supabase itself says who is asking, so this works whether or not "Verify JWT" is on for the function.
    const userId = await db.userOf(request.headers.get("Authorization"));
    if (!userId) return reply({ error: "Sign in to sync first." }, 401);
    const input = await request.json();
    const google = googleApi(env, fetch, wait);
    switch (input.action) {
      case "start": return reply({ url: google.consentUrl(String(input.redirect), String(input.state)) });
      case "finish": return reply(await finish(db, google, userId, input));
      case "send": return reply(await send(db, google, userId, input));
      case "disconnect": return reply(await disconnect(db, google, userId));
      default: return reply({ error: "This version of the google-calendar function doesn’t know that. Update it in Supabase." });
    }
  } catch (e) {
    if (e instanceof Problem) return reply({ error: e.message });
    console.error(e);
    return reply({ error: "Something went wrong while talking to Google. Try again in a moment." });
  }
}

/* ------------------------------------------------------------------ what Aoi can ask for */

/** The user came back from Google with a one-time code: swap it for the key, and make the calendar. */
async function finish(db: Db, google: Google, userId: string, input: { code: string; redirect: string; timeZone: string }) {
  const key = await google.exchange(input.code, input.redirect);
  const before = await db.link(userId);
  // Connecting again carries on with the same calendar if it is still there.
  const kept = before?.calendar_id && (await google.hasCalendar(key.access, before.calendar_id)) ? before.calendar_id : null;
  const calendar = kept ?? (await google.makeCalendar(key.access, input.timeZone));
  if (!kept) await db.forgetSent(userId);
  await db.saveLink(userId, { refresh_token: key.refresh, calendar_id: calendar, problem: null, busy_until: null });
  return { ok: true };
}

/**
 * Makes the calendar in Google the same as `events`. `version` is the sync the device was at: if another device has
 * synced since, it may not have everything, so nothing is sent and it comes back after its next sync.
 * Every step can be repeated, so a send that stops halfway does no harm.
 */
async function send(db: Db, google: Google, userId: string, input: { version: number; timeZone: string; events: Outgoing[] }) {
  if (!Array.isArray(input.events) || !input.events.every((e) => /^[0-9a-v]{5,1024}$/.test(e.id))) throw new Problem("Aoi sent something this function can’t read. Update both, then try again.");
  const link = await db.link(userId);
  if (!link?.refresh_token) return { outcome: "off" };
  if ((await db.version(userId)) !== input.version) return { outcome: "behind" };
  if (!(await db.lock(userId, link.busy_until, Date.now()))) return { outcome: "busy" };
  const changes: Record<string, unknown> = {};
  try {
    const access = await google.access(link.refresh_token);
    let calendar = link.calendar_id;
    if (!calendar || !(await google.hasCalendar(access, calendar))) {
      // Deleted in Google by hand: make it again and send everything.
      calendar = await google.makeCalendar(access, input.timeZone);
      await db.forgetSent(userId);
      await db.saveLink(userId, { calendar_id: calendar });
    }
    const sent = await db.sent(userId);
    const wanted = new Map(input.events.map((e) => [e.id, e]));
    const jobs: (() => Promise<void>)[] = [];
    const refused: string[] = [];
    for (const e of wanted.values()) {
      const content = JSON.stringify(e.body);
      if (sent.get(e.id) === content) continue;
      jobs.push(async () => {
        if (await google.putEvent(access, calendar, e, sent.has(e.id))) await db.noteSent(userId, e.id, content);
        else refused.push(String(e.body.summary));
      });
    }
    for (const id of sent.keys()) {
      if (wanted.has(id)) continue;
      jobs.push(async () => {
        await google.deleteEvent(access, calendar, id);
        await db.dropSent(userId, id);
      });
    }
    const until = Date.now() + SEND_MS;
    while (jobs.length && Date.now() < until) await Promise.all(jobs.splice(0, AT_ONCE).map((job) => job()));
    changes.problem = refused.length ? `Google didn’t accept ${refused.length === 1 ? "this event" : `${refused.length} events, such as`}: “${refused[0]}”.` : null;
    if (!jobs.length) changes.last_sent_at = new Date().toISOString();
    return { outcome: jobs.length ? "more" : "sent" };
  } catch (e) {
    if (!(e instanceof Lost)) throw e;
    changes.refresh_token = null;
    return { outcome: "lost" };
  } finally {
    await db.saveLink(userId, { ...changes, busy_until: null });
  }
}

/** Deletes the calendar in Google, gives the key back, and forgets it all. */
async function disconnect(db: Db, google: Google, userId: string) {
  const link = await db.link(userId);
  if (link?.refresh_token) {
    try {
      const access = await google.access(link.refresh_token);
      if (link.calendar_id) await google.deleteCalendar(access, link.calendar_id);
      await google.revoke(link.refresh_token);
    } catch (e) {
      if (!(e instanceof Lost)) throw e; // already cut off: nothing left to do there
    }
  }
  await db.dropLink(userId);
  return { ok: true };
}

/* ------------------------------------------------------------------ Google */

type Google = ReturnType<typeof googleApi>;
function googleApi(env: Env, fetch: Fetch, wait: (ms: number) => Promise<void>) {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = env;
  if (!id || !secret) throw new Problem("Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the Edge Function secrets in Supabase first.");

  const form = (path: string, fields: Record<string, string>) =>
    fetch(`${OAUTH}/${path}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });

  /** Calls the Calendar API. Waits and tries again when Google asks to slow down or has trouble. */
  async function call(access: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
    for (let i = 0; ; i++) {
      const r = await fetch(`${CALENDARS}${path}`, { method, headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      const data = text.startsWith("{") ? JSON.parse(text) : null;
      const reason = data?.error?.errors?.[0]?.reason ?? "";
      if (r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(reason)) {
        if (i < RETRY_MS.length) {
          await wait(RETRY_MS[i]);
          continue;
        }
      }
      if (reason === "accessNotConfigured") throw new Problem("Turn on the Google Calendar API in your Google project, wait a few minutes, then try again.");
      return { status: r.status, data };
    }
  }
  const failed = (what: string, r: { status: number; data: any }) => new Error(`${what}: ${r.status} ${r.data?.error?.message ?? ""}`);
  const gone = (status: number) => status === 404 || status === 410;
  const at = (calendar: string, event?: string) => `/${encodeURIComponent(calendar)}${event ? `/events/${event}` : ""}`;

  return {
    /** `offline` and `consent` make Google hand out a lasting key, also when connecting again. */
    consentUrl: (redirect: string, state: string) =>
      `${CONSENT}?${new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state })}`,

    async exchange(code: string, redirect: string): Promise<{ access: string; refresh: string }> {
      const r = await form("token", { grant_type: "authorization_code", code, redirect_uri: redirect, client_id: id, client_secret: secret });
      const data = await r.json();
      if (data.error === "invalid_client") throw new Problem("Google didn’t accept the client ID and secret. Check both in Supabase’s Edge Function secrets.");
      if (!r.ok) throw new Problem("Google didn’t complete the connection. Try connecting again.");
      if (!String(data.scope).split(" ").includes(SCOPE)) throw new Problem("Aoi needs the calendar permission to send events. Connect again and leave it ticked.");
      if (!data.refresh_token) throw new Problem("Google didn’t give Aoi a lasting key. Try connecting again.");
      return { access: data.access_token, refresh: data.refresh_token };
    },

    /** A key that works for an hour, from the lasting one. */
    async access(refresh: string): Promise<string> {
      const r = await form("token", { grant_type: "refresh_token", refresh_token: refresh, client_id: id, client_secret: secret });
      const data = await r.json();
      if (data.error === "invalid_grant") throw new Lost();
      if (!r.ok) throw new Error(`token: ${r.status} ${data.error}`);
      return data.access_token;
    },

    revoke: async (refresh: string) => void (await form("revoke", { token: refresh })),

    async hasCalendar(access: string, calendar: string): Promise<boolean> {
      const r = await call(access, "GET", at(calendar));
      if (r.status === 200) return true;
      // 403: it belongs to another Google account than the one connected now.
      if (gone(r.status) || r.status === 403) return false;
      throw failed("calendar", r);
    },
    async makeCalendar(access: string, timeZone: string): Promise<string> {
      const r = await call(access, "POST", "", { summary: "Aoi", description: "Your events from Aoi. Change them in Aoi: what you change here isn’t sent back.", timeZone });
      if (r.status !== 200) throw failed("new calendar", r);
      return r.data.id;
    },
    async deleteCalendar(access: string, calendar: string) {
      const r = await call(access, "DELETE", at(calendar));
      if (r.status >= 300 && !gone(r.status)) throw failed("delete calendar", r);
    },

    /** Makes or changes an event. False if Google finds something wrong with it. */
    async putEvent(access: string, calendar: string, e: Outgoing, known: boolean): Promise<boolean> {
      const change = () => call(access, "PUT", at(calendar, e.id), e.body);
      const make = () => call(access, "POST", `${at(calendar)}/events`, { id: e.id, ...e.body });
      let r = known ? await change() : await make();
      // Sent before without us noting it, or deleted earlier (Google keeps the id). Or the other way round.
      if (!known && r.status === 409) r = await change();
      else if (known && gone(r.status)) r = await make();
      if (r.status === 400) return false;
      if (r.status !== 200) throw failed("event", r);
      return true;
    },
    async deleteEvent(access: string, calendar: string, event: string) {
      const r = await call(access, "DELETE", at(calendar, event));
      if (r.status >= 300 && !gone(r.status)) throw failed("delete event", r);
    },
  };
}

/* ------------------------------------------------------------------ Supabase */

type Db = ReturnType<typeof database>;
function database(env: Env, fetch: Fetch) {
  // Supabase fills these in. Newer projects have the first, older ones the second.
  const key = (env.SUPABASE_SECRET_KEYS && JSON.parse(env.SUPABASE_SECRET_KEYS).default) || env.SUPABASE_SERVICE_ROLE_KEY;
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json", ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) };
  async function rows(method: string, path: string, body?: unknown, prefer = "return=minimal"): Promise<any[]> {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { method, headers: { ...headers, Prefer: prefer }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (r.status === 404) throw new Problem("Run supabase/sync.sql in Supabase again, then try once more.");
    if (!r.ok) throw new Error(`database: ${r.status} ${text}`);
    return text ? JSON.parse(text) : [];
  }
  const of = (userId: string) => `user_id=eq.${userId}`;
  return {
    async userOf(authorization: string | null): Promise<string | null> {
      if (!authorization) return null;
      const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization } });
      return r.ok ? ((await r.json()).id ?? null) : null;
    },
    version: async (userId: string): Promise<number> => (await rows("GET", `sync_heads?select=version&${of(userId)}`))[0]?.version ?? 0,
    link: async (userId: string): Promise<Link | null> => (await rows("GET", `google_links?select=refresh_token,calendar_id,busy_until&${of(userId)}`))[0] ?? null,
    saveLink: (userId: string, change: Record<string, unknown>) => rows("POST", "google_links?on_conflict=user_id", { user_id: userId, ...change }, "resolution=merge-duplicates,return=minimal"),
    dropLink: (userId: string) => rows("DELETE", `google_links?${of(userId)}`),
    /** True for the one that gets to send. The lock runs out by itself if that one is cut off. */
    async lock(userId: string, seen: string | null, now: number): Promise<boolean> {
      if (seen && Date.parse(seen) > now) return false;
      // Only if it is still as we saw it, so of two at once only one gets it.
      const unchanged = seen ? `busy_until=eq.${encodeURIComponent(seen)}` : "busy_until=is.null";
      return (await rows("PATCH", `google_links?${of(userId)}&${unchanged}`, { busy_until: new Date(now + LOCK_MS).toISOString() }, "return=representation")).length === 1;
    },
    /** What was sent before, by event. Supabase hands out at most 1000 rows at a time. */
    async sent(userId: string): Promise<Map<string, string>> {
      const out = new Map<string, string>();
      for (;;) {
        const page = await rows("GET", `google_sent?select=event_id,content&${of(userId)}&order=event_id&limit=1000&offset=${out.size}`);
        for (const r of page) out.set(r.event_id, r.content);
        if (page.length < 1000) return out;
      }
    },
    noteSent: (userId: string, event: string, content: string) =>
      rows("POST", "google_sent?on_conflict=user_id,event_id", { user_id: userId, event_id: event, content }, "resolution=merge-duplicates,return=minimal"),
    dropSent: (userId: string, event: string) => rows("DELETE", `google_sent?${of(userId)}&event_id=eq.${event}`),
    forgetSent: (userId: string) => rows("DELETE", `google_sent?${of(userId)}`),
  };
}

if (typeof Deno !== "undefined") {
  const deno = Deno;
  deno.serve((r) => handle(r, deno.env.toObject(), fetch));
}
