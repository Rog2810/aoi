import type { SupabaseClient } from "@supabase/supabase-js";
import type { Change } from "../core/sync";
import type { CalendarFiles } from "./calendarLink";
import { SyncProblem, type Remote } from "./sync";

/**
 * The only file that knows about Supabase, which keeps the synced copy and checks the sign-in. The tables, the two
 * functions and the bucket used here are in supabase/sync.sql. The address and key come from .env.local (see README); the key is
 * meant to be public, and without signing in it opens nothing.
 */
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY ?? "";

/** False until both are set. Aoi then works on this device only, as it always did. */
export const canSync = URL !== "" && KEY !== "";

let client: Promise<SupabaseClient> | undefined;
/** Loaded only when it's needed. The sign-in is remembered in this browser and renews itself. */
export const getSupabase = (): Promise<SupabaseClient> =>
  (client ??= import("@supabase/supabase-js").then(({ createClient }) => createClient(URL, KEY, { auth: { storageKey: "aoi-sign-in", detectSessionInUrl: false } })));

/** The sign-in is no longer accepted. */
export class SignedOut extends Error {}

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await (await getSupabase()).rpc(name, args);
  if (!error) return data as T;
  if (status === 401 || error.code === "42501") throw new SignedOut(error.message); // not signed in, or no longer
  if (error.code === "PGRST202") throw new SyncProblem("The sync database isn’t set up yet. Run supabase/sync.sql in Supabase.");
  throw new Error(error.message);
}

export const supabaseRemote: Remote = {
  pull: (since) => call<{ version: number; changes: Change[] }>("sync_pull", { since }),
  push: (since, changes) => call<number | null>("sync_push", { since, changes }),
};

const BUCKET = "calendar";
/** Kept by Supabase's servers for a minute at most, so changes and a link that was turned off come through quickly. */
const FILE = { contentType: "text/calendar; charset=utf-8", cacheControl: "60" };

/** Supabase answers "not there" and "not allowed" with these, as the status or as a code in the answer. */
const isStatus = (e: unknown, ...codes: number[]): boolean => {
  const { status, statusCode } = e as { status?: number; statusCode?: string };
  return codes.some((c) => status === c || statusCode === String(c));
};

/** The user's calendar file, in a folder of their own that only they can write to and look in. */
export function supabaseCalendar(userId: string): CalendarFiles {
  const bucket = async () => (await getSupabase()).storage.from(BUCKET);
  const list = async (): Promise<{ name: string; id: string | null }[]> => {
    const { data, error } = await (await bucket()).list(userId);
    if (error && !isStatus(error, 404)) throw new Error(error.message);
    return (data ?? []).filter((f) => f.name.endsWith(".ics"));
  };
  const remove = async (names: string[]) => {
    const { error } = await (await bucket()).remove(names.map((n) => `${userId}/${n}`));
    if (error) throw new Error(error.message);
  };
  return {
    find: async () => (await list())[0]?.name ?? null,
    async create(name, text) {
      const { error } = await (await bucket()).upload(`${userId}/${name}`, text, FILE);
      if (error && isStatus(error, 403, 404)) throw new SyncProblem("Calendar links aren’t set up in Supabase yet. Run supabase/sync.sql there again.");
      if (error) throw new Error(error.message);
    },
    async replace(name, text) {
      const id = async () => (await list()).find((f) => f.name === name)?.id;
      const before = await id();
      if (!before) return false;
      const { error } = await (await bucket()).update(`${userId}/${name}`, text, FILE);
      if (error) throw new Error(error.message);
      // Supabase makes the file again if it was deleted in between. It then has another id, and has to go.
      if ((await id()) === before) return true;
      await remove([name]);
      return false;
    },
    async clear() {
      const names = (await list()).map((f) => f.name);
      if (!names.length) return;
      await remove(names);
      // Files that may not be deleted are skipped without an error.
      if ((await list()).length) throw new Error("The calendar file is still there.");
    },
    address: (name) => `${URL}/storage/v1/object/public/${BUCKET}/${userId}/${name}`,
  };
}
