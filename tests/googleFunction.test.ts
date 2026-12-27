import { beforeEach, describe, expect, it } from "vitest";
import { googleEvents } from "../src/core/googleEvents";
import type { CalendarEvent } from "../src/core/model";
import { handle } from "../supabase/functions/google-calendar/index";

/** Google and Supabase, in memory: just enough of both for the function to talk to. */
class World {
  links = new Map<string, any>();
  sent = new Map<string, string>();
  version = 3;
  calendars = new Map<string, Map<string, any>>();
  accepted = true;
  scope = "https://www.googleapis.com/auth/calendar.app.created";
  log: string[] = [];
  /** Answers given instead of the real one, by "METHOD path-part". */
  trouble: { match: RegExp; status: number; reason: string; times: number }[] = [];

  fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const answer = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
    const q = url.searchParams;
    if (url.pathname === "/auth/v1/user") return new Headers(init.headers).get("Authorization") === "Bearer ro" ? answer(200, { id: "ro" }) : answer(401, {});
    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.slice(9);
      const body = init.body ? JSON.parse(String(init.body)) : null;
      if (table === "sync_heads") return answer(200, [{ version: this.version }]);
      if (table === "google_links") {
        const row = this.links.get("ro");
        if (method === "GET") return answer(200, row ? [row] : []);
        if (method === "POST") this.links.set("ro", { ...(row ?? { refresh_token: null, calendar_id: null, busy_until: null }), ...body });
        if (method === "DELETE") { this.links.delete("ro"); this.sent.clear(); }
        if (method === "PATCH") {
          if (q.get("busy_until") !== (row.busy_until ? `eq.${row.busy_until}` : "is.null")) return answer(200, []);
          Object.assign(row, body);
          return answer(200, [row]);
        }
        return answer(204);
      }
      const id = q.get("event_id")?.slice(3);
      if (method === "GET") return answer(200, [...this.sent].slice(Number(q.get("offset"))).slice(0, 1000).map(([event_id, content]) => ({ event_id, content })));
      if (method === "POST") this.sent.set(body.event_id, body.content);
      if (method === "DELETE") { if (id) this.sent.delete(id); else this.sent.clear(); }
      return answer(204);
    }
    this.log.push(`${method} ${url.pathname.replace("/calendar/v3/calendars", "")}`);
    if (url.pathname === "/token") {
      if (!this.accepted) return answer(400, { error: "invalid_grant" });
      return answer(200, { access_token: "hour", refresh_token: "lasting", scope: this.scope });
    }
    if (url.pathname === "/revoke") return answer(200, {});
    const t = this.trouble.find((x) => x.times > 0 && x.match.test(this.log.at(-1)!));
    if (t) { t.times--; return answer(t.status, { error: { errors: [{ reason: t.reason }] } }); }
    const [, calendar, , event] = url.pathname.replace("/calendar/v3/calendars", "").split("/");
    const body = init.body ? JSON.parse(String(init.body)) : null;
    if (!calendar) { const id = `cal${this.calendars.size + 1}`; this.calendars.set(id, new Map()); return answer(200, { id }); }
    const events = this.calendars.get(calendar);
    if (!events) return answer(404, {});
    if (method === "POST") { if (events.has(body.id)) return answer(409, {}); events.set(body.id, body); return answer(200, body); }
    if (!event) { if (method === "DELETE") this.calendars.delete(calendar); return method === "DELETE" ? answer(204) : answer(200, { id: calendar }); }
    if (!events.has(event)) return answer(404, {});
    // Google keeps deleted events, and their ids.
    if (method === "DELETE") { if (events.get(event).status === "cancelled") return answer(410, {}); events.get(event).status = "cancelled"; return answer(204); }
    events.set(event, { id: event, ...body });
    return answer(200, body);
  }) as typeof fetch;

  titles = (calendar = this.links.get("ro")?.calendar_id) => [...(this.calendars.get(calendar)?.values() ?? [])].filter((e) => e.status !== "cancelled").map((e) => e.summary).sort();
}

const env = { SUPABASE_URL: "https://db.test", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}', GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };
const event = (id: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-21T08:30:15.123Z", rev: 1, title: id, date: "2026-12-01",
  startMinute: 570, endMinute: 650, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});

let world: World;
const ask = async (body: Record<string, unknown>, who = "ro", e: Record<string, string> = env) => {
  const r = await handle(new Request("https://f.test", { method: "POST", headers: { Authorization: `Bearer ${who}` }, body: JSON.stringify(body) }), e, world.fetch, async () => undefined);
  return { status: r.status, ...(await r.json()) };
};
const connect = () => ask({ action: "finish", code: "c", redirect: "http://localhost:3000/settings", timeZone: "America/Toronto" });
const send = (...events: CalendarEvent[]) => ask({ action: "send", version: world.version, timeZone: "America/Toronto", events: googleEvents(events, "America/Toronto") });
beforeEach(() => { world = new World(); });

describe("the google-calendar function", () => {
  it("answers only someone who is signed in", async () => {
    expect(await ask({ action: "send" }, "someone")).toMatchObject({ status: 401 });
    expect(world.log).toEqual([]);
  });

  it("asks Google for its own calendars only, and for a lasting key", async () => {
    const q = new URL((await ask({ action: "start", redirect: "http://localhost:3000/settings", state: "s1" })).url).searchParams;
    expect(Object.fromEntries(q)).toMatchObject({ scope: "https://www.googleapis.com/auth/calendar.app.created", access_type: "offline", state: "s1", redirect_uri: "http://localhost:3000/settings", client_id: "client" });
  });

  it("says what is missing from the setup", async () => {
    expect((await ask({ action: "start" }, "ro", { ...env, GOOGLE_CLIENT_SECRET: "" })).error).toContain("GOOGLE_CLIENT_SECRET");
    world.trouble = [{ match: /^POST $/, status: 403, reason: "accessNotConfigured", times: 1 }];
    expect((await connect()).error).toContain("Turn on the Google Calendar API");
    expect(world.links.size).toBe(0);
  });

  it("doesn't connect when the permission was left unticked", async () => {
    world.scope = "openid";
    expect((await connect()).error).toContain("permission");
    expect(world.links.size).toBe(0);
  });

  it("never hands out the key", async () => {
    expect(JSON.stringify([await connect(), await send(event("a"))])).not.toMatch(/lasting|hour/);
  });

  it("sends everything first, and after that only what changed", async () => {
    await connect();
    expect(await send(event("a"), event("b"))).toMatchObject({ outcome: "sent" });
    expect(world.titles()).toEqual(["a", "b"]);
    world.log = [];
    await send(event("a", { title: "a2" }), event("c"));
    expect(world.titles()).toEqual(["a2", "c"]);
    expect(world.log.filter((l) => l.includes("/events"))).toHaveLength(3);
    world.log = [];
    await send(event("a", { title: "a2" }), event("c"));
    expect(world.log.filter((l) => l.includes("/events"))).toEqual([]);
  });

  it("brings back an event that was deleted before, such as by Undo or a restored backup", async () => {
    await connect();
    await send(event("a"));
    await send();
    expect(world.titles()).toEqual([]);
    await send(event("a"));
    expect(world.titles()).toEqual(["a"]);
  });

  it("carries on after a send that stopped halfway", async () => {
    await connect();
    await send(event("a"));
    world.sent.clear(); // sent, but not noted
    expect(await send(event("a", { title: "a2" }))).toMatchObject({ outcome: "sent" });
    expect(world.titles()).toEqual(["a2"]);
  });

  it("sends nothing from a device that is behind, or while another one is sending", async () => {
    await connect();
    await send(event("a"));
    expect(await ask({ action: "send", version: 2, timeZone: "UTC", events: [] })).toMatchObject({ outcome: "behind" });
    world.links.get("ro").busy_until = new Date(Date.now() + 60_000).toISOString();
    expect(await send()).toMatchObject({ outcome: "busy" });
    expect(world.titles()).toEqual(["a"]);
    world.links.get("ro").busy_until = new Date(Date.now() - 1000).toISOString();
    expect(await send()).toMatchObject({ outcome: "sent" });
  });

  it("makes the calendar again if it was deleted in Google", async () => {
    await connect();
    await send(event("a"), event("b"));
    world.calendars.clear();
    await send(event("a"), event("b"));
    expect(world.titles()).toEqual(["a", "b"]);
  });

  it("notices that Google ended the connection, and carries on in the same calendar after connecting again", async () => {
    await connect();
    await send(event("a"));
    world.accepted = false;
    expect(await send(event("b"))).toMatchObject({ outcome: "lost" });
    expect(world.links.get("ro")).toMatchObject({ refresh_token: null, busy_until: null });
    expect(await send(event("b"))).toMatchObject({ outcome: "off" });
    world.accepted = true;
    await connect();
    await send(event("b"));
    expect(world.calendars.size).toBe(1);
    expect(world.titles()).toEqual(["b"]);
  });

  it("waits when Google asks to slow down, and lets go of the lock when it gives up", async () => {
    await connect();
    world.trouble = [{ match: /events/, status: 403, reason: "rateLimitExceeded", times: 2 }];
    expect(await send(event("a"))).toMatchObject({ outcome: "sent" });
    world.trouble = [{ match: /events/, status: 500, reason: "", times: 9 }];
    expect((await send(event("a"), event("b"))).error).toBeTruthy();
    expect(world.links.get("ro").busy_until).toBeNull();
    world.trouble = [];
    await send(event("a"), event("b"));
    expect(world.titles()).toEqual(["a", "b"]);
  });

  it("sends the others when Google refuses one, and says which", async () => {
    await connect();
    world.trouble = [{ match: /POST .*events/, status: 400, reason: "invalid", times: 1 }];
    await send(event("a"), event("b"));
    expect(world.titles()).toEqual(["b"]);
    expect(world.links.get("ro").problem).toContain("“a”");
    await send(event("a"), event("b"));
    expect(world.links.get("ro").problem).toBeNull();
  });

  it("takes the calendar and the key away when disconnecting", async () => {
    await connect();
    await send(event("a"));
    expect(await ask({ action: "disconnect" })).toMatchObject({ ok: true });
    expect(world.calendars.size).toBe(0);
    expect(world.log).toContain("POST /revoke");
    expect([world.links.size, world.sent.size]).toEqual([0, 0]);
  });

  it("can forget a connection Google already ended", async () => {
    await connect();
    world.accepted = false;
    expect(await ask({ action: "disconnect" })).toMatchObject({ ok: true });
    expect(world.links.size).toBe(0);
  });
});
