import { describe, expect, it } from "vitest";
import { COLS, layoutProblem, ROWS } from "../../src/core/layout";
import { HOME_WIDGETS, minSizeOf, WIDGETS, widgetById } from "../../src/features/home/widgets";
import { freeName, STARTERS } from "../../src/features/layouts/starters";

describe("widget catalogue", () => {
  it("has unique ids, and sizes that fit the page and respect the minimum", () => {
    expect(new Set(WIDGETS.map((w) => w.id)).size).toBe(WIDGETS.length);
    for (const w of WIDGETS) {
      expect(w.size.w >= w.min.w && w.size.h >= w.min.h && w.size.w <= COLS && w.size.h <= ROWS, w.id).toBe(true);
    }
  });
  it("has every widget Home shows", () => expect(HOME_WIDGETS.every((id) => widgetById(id))).toBe(true));
});

describe("starting points", () => {
  it.each(STARTERS)("$id is a valid layout of known widgets", ({ widgets }) => {
    expect(layoutProblem(widgets)).toBeNull();
    for (const p of widgets) {
      expect(widgetById(p.widget), p.widget).toBeDefined();
      expect(p.w >= minSizeOf(p.widget).w && p.h >= minSizeOf(p.widget).h, p.widget).toBe(true);
    }
  });
  it("suggests a name that isn't taken", () => {
    expect(freeName("Focus", [])).toBe("Focus");
    expect(freeName("Focus", [{ name: "focus" }, { name: "Focus 2" }])).toBe("Focus 3");
  });
});
