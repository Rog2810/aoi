const DAY_MS = 86_400_000;

export const toDateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const keyToUtc = (key: string): number => {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Whole calendar days between two dates (UTC internally, so a 23- or 25-hour DST day never shifts the answer). */
export const daysBetween = (fromKey: string, toKey: string): number => Math.round((keyToUtc(toKey) - keyToUtc(fromKey)) / DAY_MS);

/** Pure calendar arithmetic on "YYYY-MM-DD" keys (UTC internally, so DST never matters). */
export const addDays = (key: string, n: number): string => {
  const t = new Date(keyToUtc(key) + n * DAY_MS);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
};

/** Is this text a real "YYYY-MM-DD" date? For dates that come from outside, like a web address. */
export const isDateKey = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text) && addDays(text, 0) === text;

/** Minutes from midnight as 24-hour time: 545 -> "09:05". */
export const hm = (minute: number): string => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
