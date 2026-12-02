import { describe, expect, it } from "vitest";
import { createElement, Fragment } from "react";
import { cardsOf, rowsOf } from "./stat-grid";

describe("rowsOf", () => {
  it("fills every row for any number of cards", () => {
    for (let n = 0; n <= 24; n++) {
      const rows = rowsOf(n);
      expect(rows.reduce((a, b) => a + b, 0), `${n} cards`).toBe(n);
      if (n >= 3) expect(rows.every((r) => r >= 2 && r <= 4), `${n} cards`).toBe(true);
    }
  });
});

describe("cardsOf", () => {
  it("counts cards shown together in a fragment one by one, and leaves out nothing shown", () => {
    const card = (k: string) => createElement("div", { key: k });
    const cards = cardsOf([card("a"), false, null, createElement(Fragment, { key: "f" }, card("b"), createElement(Fragment, null, card("c"), card("d")))]);
    expect(cards).toHaveLength(4);
    expect(rowsOf(cards.length)).toEqual([4]);
  });
});
