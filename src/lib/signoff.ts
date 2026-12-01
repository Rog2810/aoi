/** The minutes typed in the sign-off box, or null unless it is a whole number from 1 to 1440. */
export function parseSignOffMinutes(raw: string): number | null {
  const v = raw.trim();
  if (!/^\d{1,4}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 && n <= 1440 ? n : null;
}

/** How the signed-off time differs from the timer, or null when they match. */
export function adjustmentNote(timerMinutes: number, signedMinutes: number): string | null {
  if (timerMinutes === signedMinutes) return null;
  const diff = signedMinutes - timerMinutes;
  return `That is ${Math.abs(diff)} min ${diff > 0 ? "more" : "less"} than the timer recorded (${timerMinutes} min). Both numbers are kept.`;
}
