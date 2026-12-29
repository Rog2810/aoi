import { googleEvents, type GoogleEvent } from "../core/googleEvents";
import { allEvents } from "../core/classTimes";
import type { Iso } from "../core/model";
import { readSnapshot, type AoiStore } from "./db";

/** How the connection to Google Calendar is doing, as the online side has it. */
export interface GoogleStatus {
  connected: boolean;
  /** It was connected, but Google no longer accepts the key. */
  lost: boolean;
  /** When everything in Aoi was last known to be in Google. */
  lastSentAt: Iso | null;
  /** Something that didn't work, in words. */
  problem: string | null;
}

/**
 * The online side, which holds the key to Google and does the sending (supabase/functions/google-calendar).
 * `send` answers "sent" when Google has everything; "behind" when another device synced after `version`; "busy" when
 * another send is going on; "more" when it ran out of time; "lost" or "off" when there is no connection any more.
 */
export interface GoogleRemote {
  status(): Promise<GoogleStatus>;
  send(version: number, timeZone: string, events: GoogleEvent[]): Promise<"sent" | "behind" | "busy" | "more" | "lost" | "off">;
}

/** Keeps Google Calendar the same as the events here. One at a time: callers hold the "aoi-google" lock. */
export class GoogleSender {
  /** What this device last made sure is in Google, to send nothing when nothing changed. */
  private sent: string | null = null;

  constructor(
    private db: AoiStore,
    private remote: GoogleRemote,
    private zone: () => string = () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  ) {}

  /** Look and send again next time, whatever this device thinks it knows. */
  forget() {
    this.sent = null;
  }

  /** Sends the events if they changed. Resolves to how the connection is doing, or undefined if there was nothing to do. */
  async update(): Promise<GoogleStatus | undefined> {
    // The version first: anything synced in between then makes this "behind", never too new.
    const version = (await this.db.syncState.get("sync"))?.version ?? 0;
    const events = googleEvents(allEvents(await readSnapshot(this.db)), this.zone());
    const text = JSON.stringify(events);
    if (text === this.sent) return undefined;
    const status = await this.remote.status(); // another device may have connected or disconnected
    if (!status.connected) {
      this.sent = text;
      return status;
    }
    try {
      const outcome = await this.remote.send(version, this.zone(), events);
      if (outcome !== "behind" && outcome !== "busy" && outcome !== "more") this.sent = text; // those are tried again
      return await this.remote.status();
    } catch {
      return { ...status, problem: "Your latest changes couldn’t be sent to Google. Aoi tries again by itself." };
    }
  }
}
