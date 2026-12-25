import { describe, expect, it } from "vitest";
import { daysBetween, hm, isDateKey, toDateKey } from "../src/lib/dates";

describe("daysBetween", () => {
  it("counts whole calendar days, ignoring time of day", () => {
    expect(daysBetween(toDateKey(new Date(2026, 10, 11, 23, 30)), "2026-11-20")).toBe(9);
  });
  it("stays exact across the US spring-forward day", () => {
    expect(daysBetween(toDateKey(new Date(2026, 2, 7, 0, 30)), "2026-03-09")).toBe(2);
  });
  it("is negative for past dates and 0 for the same day", () => {
    expect(daysBetween("2026-11-13", "2026-11-10")).toBe(-3);
    expect(daysBetween("2026-11-13", "2026-11-13")).toBe(0);
  });
});

describe("isDateKey", () => {
  it("accepts real dates only", () => {
    expect(isDateKey("2028-02-29")).toBe(true);
    expect(isDateKey("2026-02-31")).toBe(false);
    expect(isDateKey("2026-2-3")).toBe(false);
    expect(isDateKey("")).toBe(false);
  });
});

describe("hm", () => {
  it("writes minutes from midnight as 24-hour time, past midnight too", () => {
    expect(hm(545)).toBe("09:05");
    expect(hm(24 * 60 + 30)).toBe("00:30");
  });
});
