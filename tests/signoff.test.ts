import { describe, expect, it } from "vitest";
import { adjustmentNote, parseSignOffMinutes } from "../src/lib/signoff";
import { sessionCompletion } from "../src/lib/sessions";

describe("parseSignOffMinutes", () => {
  it("accepts whole minutes from 1 to 1440", () => {
    expect(parseSignOffMinutes("45")).toBe(45);
    expect(parseSignOffMinutes(" 90 ")).toBe(90);
    expect(parseSignOffMinutes("1440")).toBe(1440);
  });
  it("rejects blanks, zero, decimals, negatives, text and more than a day", () => {
    for (const bad of ["", "0", "1.5", "-5", "abc", "1441", "12345"]) expect(parseSignOffMinutes(bad)).toBeNull();
  });
});

describe("adjustmentNote", () => {
  it("is null when the numbers match", () => expect(adjustmentNote(35, 35)).toBeNull());
  it("says how far apart they are", () => {
    expect(adjustmentNote(35, 60)).toBe("That is 25 min more than the timer recorded (35 min). Both numbers are kept.");
    expect(adjustmentNote(60, 45)).toContain("15 min less");
  });
});

describe("sessionCompletion with a signed-off value", () => {
  const AT = new Date(2026, 10, 30, 12, 0);
  it("keeps the timer's own number only when it differs", () => {
    expect(sessionCompletion("s", 90, AT, 60)).toMatchObject({ minutesSpent: 90, timerMinutes: 60 });
    expect(sessionCompletion("s", 60, AT, 60).timerMinutes).toBeUndefined();
    expect(sessionCompletion("s", 60, AT).timerMinutes).toBeUndefined();
  });
});
