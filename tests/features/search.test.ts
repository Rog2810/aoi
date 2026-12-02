import { describe, expect, it } from "vitest";
import { searchOptions } from "../../src/ui/search";

const opts = ["None", "Chemistry lab report", "Read chapter 6", "Lab safety quiz"].map((label, i) => ({ value: String(i), label }));
const labels = (q: string) => searchOptions(opts, q).map((o) => o.label);

describe("searchOptions", () => {
  it("keeps everything for empty text", () => {
    expect(labels("  ")).toHaveLength(4);
  });
  it("matches anywhere, ignoring case, with starts-with matches first", () => {
    expect(labels("LAB")).toEqual(["Lab safety quiz", "Chemistry lab report"]);
  });
  it("finds nothing for unknown text", () => {
    expect(labels("zzz")).toEqual([]);
  });
});
