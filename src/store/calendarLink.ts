import { calendarFile } from "../core/calendarFile";
import { allEvents } from "../core/classTimes";
import { readSnapshot, type AoiStore } from "./db";

/**
 * Where the calendar file is kept online. Anyone with its address can read it, so the name has to be impossible to
 * guess. A user has one file at most, and whether there is one says whether the link is on, for all their devices.
 */
export interface CalendarFiles {
  /** The file's name, or null when the link is off. */
  find(): Promise<string | null>;
  create(name: string, text: string): Promise<void>;
  /** False if the file isn't there any more. It must not be made again: its link was turned off. */
  replace(name: string, text: string): Promise<boolean>;
  /** Deletes every calendar file of this user, so old links stop working. */
  clear(): Promise<void>;
  address(name: string): string;
}

/** Keeps the online file the same as the events here. One at a time: callers hold the "aoi-sync" lock. */
export class CalendarLink {
  /** What this device last made sure is online, to send nothing when nothing changed. */
  private sent: string | null = null;

  constructor(
    private db: AoiStore,
    private files: CalendarFiles,
    private zone: () => string = () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  ) {}

  private text = async (): Promise<string> => calendarFile(allEvents(await readSnapshot(this.db)), this.zone());

  /** The address, or null when the link is off. */
  async look(): Promise<string | null> {
    const name = await this.files.find();
    return name && this.files.address(name);
  }

  /** Sends the events if they changed. Resolves to the address, null when the link is off, or undefined if there was nothing to do. */
  async update(): Promise<string | null | undefined> {
    const text = await this.text();
    if (text === this.sent) return undefined;
    const name = await this.files.find(); // another device may have turned it on or off
    const there = name !== null && (await this.files.replace(name, text));
    this.sent = text;
    return there ? this.files.address(name) : null;
  }

  /** Makes the link, or returns the one there is. */
  async turnOn(): Promise<string> {
    return (await this.look()) ?? this.create();
  }

  /** Makes a new link; the old one stops working. The old one goes first, so a failure never leaves it open. */
  async renew(): Promise<string> {
    await this.files.clear();
    return this.create();
  }

  turnOff = (): Promise<void> => this.files.clear();

  private async create(): Promise<string> {
    const name = `${crypto.randomUUID()}.ics`;
    const text = await this.text();
    await this.files.create(name, text);
    this.sent = text;
    return this.files.address(name);
  }
}
