import type { SupabaseClient } from "@supabase/supabase-js";
import type { Change } from "../core/sync";
import { SyncProblem, type Remote } from "./sync";

/**
 * The only file that knows about Supabase, which keeps the synced copy and checks the sign-in. The tables and the two
 * functions called here are in supabase/sync.sql. The address and key come from .env.local (see README); the key is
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
