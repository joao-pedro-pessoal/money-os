import { describe, expect, it } from "vitest";
import { usualCategories } from "../categories";
import type { Movement } from "../reading";

const movement = (id: string, amount: string, description: string): Movement => ({ id, day: "2026-12-10", valueDay: null, amount, currency: "EUR", description });

describe("the category a movement usually has here", () => {
  it("is the last one given to the same words, in the same direction", () => {
    const filed = [
      { description: "Corner Shop", categoryId: "food", kind: "expense" },
      { description: "CORNER  SHOP ", categoryId: "home", kind: "expense" },
      { description: "corner shop", categoryId: "refund", kind: "income" }];
    expect(usualCategories([movement("a", "-1.00", " corner shop"), movement("b", "2.00", "Corner Shop"), movement("c", "-1.00", "Corner Shop 2")], filed)).toEqual({ a: "food", b: "refund" });
  });
  it("says nothing about a movement without words, even if entries without words were filed", () => {
    expect(usualCategories([movement("a", "-1.00", "  "), movement("b", "-1.00", "")], [{ description: "", categoryId: "food", kind: "expense" }, { description: " ", categoryId: "food", kind: "expense" }])).toEqual({});
  });
});
