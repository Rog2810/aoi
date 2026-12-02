import { describe, expect, it } from "vitest";
import { dayEndsAt, dayOf } from "../../src/core/day";

// JavaScript months start at 0: new Date(2026, 11, 2) is December 2.
describe("dayOf", () => {
  it("counts the small hours as the previous day", () => {
    expect(dayOf(new Date(2026, 11, 2, 1, 30))).toBe("2026-12-01");
    expect(dayOf(new Date(2026, 11, 2, 3, 59))).toBe("2026-12-01");
  });
  it("starts the new day at the day-end time", () => {
    expect(dayOf(new Date(2026, 11, 2, 4, 0))).toBe("2026-12-02");
    expect(dayOf(new Date(2026, 11, 2, 23, 59))).toBe("2026-12-02");
  });
  it("follows the setting", () => {
    expect(dayOf(new Date(2026, 11, 2, 1, 30), 0)).toBe("2026-12-02");
    expect(dayOf(new Date(2026, 11, 2, 5, 0), 6 * 60)).toBe("2026-12-01");
  });
  it("crosses month and year boundaries", () => {
    expect(dayOf(new Date(2027, 0, 1, 2, 0))).toBe("2026-12-31");
  });
});

describe("dayEndsAt", () => {
  it("is the next calendar date at the day-end time", () => {
    expect(dayEndsAt("2026-12-01")).toEqual(new Date(2026, 11, 2, 4, 0));
    expect(dayEndsAt("2026-12-31", 90)).toEqual(new Date(2027, 0, 1, 1, 30));
  });
});
