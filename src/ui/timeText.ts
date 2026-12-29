/**
 * Reads a typed time and returns it as 24-hour "HH:mm", "" for an empty box, or null when it isn't a real time.
 * Accepts the ways people actually type times: 17:30, 1730, 17, 5:30pm, 5 pm, 12am, 9.15
 */
export function parseTimeText(raw: string): string | null {
  const text = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (text === "") return "";
  const m = /^(\d{1,2})(?:[:.]?(\d{2}))?(am|pm|a|p)?$/.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] === undefined ? 0 : Number(m[2]);
  const half = m[3]?.[0];
  if (minute > 59) return null;
  if (half) {
    if (hour < 1 || hour > 12) return null;
    if (half === "p" && hour < 12) hour += 12;
    if (half === "a" && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export const TIME_HINT = "Enter a time like 17:30 or 5:30pm.";

/** "17:30" (or anything parseTimeText understands) to minutes; NaN when it isn't a time, so the command explains. */
export function minutesOf(text: string): number {
  const t = parseTimeText(text);
  if (t === null) return NaN;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
