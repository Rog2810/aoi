import { describe, expect, it } from "vitest";
import { parseTimeText } from "../../src/ui/timeText";

describe("parseTimeText", () => {
  it("reads 24-hour times in several spellings", () => {
    expect(parseTimeText("17:30")).toBe("17:30");
    expect(parseTimeText("1730")).toBe("17:30");
    expect(parseTimeText("930")).toBe("09:30");
    expect(parseTimeText("9.15")).toBe("09:15");
    expect(parseTimeText("17")).toBe("17:00");
    expect(parseTimeText(" 0:05 ")).toBe("00:05");
  });
  it("reads am and pm", () => {
    expect(parseTimeText("5:30pm")).toBe("17:30");
    expect(parseTimeText("5 PM")).toBe("17:00");
    expect(parseTimeText("12am")).toBe("00:00");
    expect(parseTimeText("12pm")).toBe("12:00");
    expect(parseTimeText("9a")).toBe("09:00");
  });
  it("treats an empty box as no time", () => {
    expect(parseTimeText("   ")).toBe("");
  });
  it("rejects times that don't exist", () => {
    for (const bad of ["24:00", "17:60", "13pm", "0am", "abc", "17:3", "1:2:3"]) expect(parseTimeText(bad)).toBeNull();
  });
});
