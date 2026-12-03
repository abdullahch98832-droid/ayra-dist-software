import { describe, expect, it } from "vitest";
import { itemAmount, itemsTotal, readItems } from "./items";

describe("items of an expense voucher", () => {
  it("cost quantity x price to the paisa, rounded half up as the database does", () => {
    expect(itemAmount({ quantity: "4", price: "250" })).toBe(BigInt(100000));
    expect(itemAmount({ quantity: "2.5", price: "120.30" })).toBe(BigInt(30075));
    expect(itemAmount({ quantity: "0.33", price: "0.05" })).toBe(BigInt(2)); // 1.65 paisa
    expect(itemAmount({ quantity: "", price: "10" })).toBeNull();
    expect(itemAmount({ quantity: "1", price: "ten" })).toBeNull();
  });

  it("add up to the voucher's amount, or nothing while one is incomplete", () => {
    expect(itemsTotal([{ quantity: "4", price: "250" }, { quantity: "2.5", price: "120.30" }, { quantity: "1", price: "75" }])).toBe(BigInt(137575));
    expect(itemsTotal([{ quantity: "1", price: "75" }, { quantity: "1", price: "" }])).toBeNull();
  });

  it("come back from the database as form rows", () => {
    expect(readItems([{ name: "Wire", quantity: 2.5, price: 120.3, amount: 300.75 }])).toEqual([{ name: "Wire", quantity: "2.5", price: "120.30" }]);
    expect(readItems(null)).toEqual([]);
  });
});
