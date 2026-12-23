import { describe, expect, it } from "vitest";
import { categoryChanges, monthClose } from "../monthClose";
import type { PeriodReport } from "../monthly";

const line = (name: string, spent: number) => ({ name, spent }) as PeriodReport["categories"][number];
const report = (spent: number, transactions: number, categories: PeriodReport["categories"]) => ({ totals: { spent, transactions }, categories }) as unknown as PeriodReport;

describe("what changed since the month before", () => {
  it("lists what stopped as well as what started, largest first", () => {
    expect(categoryChanges([line("Food", 120.1), line("Travel", 500)], [line("Food", 100), line("Gym", 30), line("Rent", 900)])).toEqual([
      { name: "Rent", now: 0, before: 900, change: -900 },
      { name: "Travel", now: 500, before: 0, change: 500 },
      { name: "Gym", now: 0, before: 30, change: -30 },
      { name: "Food", now: 120.1, before: 100, change: 20.1 },
    ]);
  });
  it("leaves out what stayed the same", () => {
    expect(categoryChanges([line("Rent", 900)], [line("Rent", 900)])).toEqual([]);
  });
  it("compares with nothing when nothing was recorded before: that is not a rise from zero", () => {
    const close = monthClose(report(400, 5, [line("Food", 400)]), report(0, 0, []));
    expect(close.spentChange).toBeNull();
    expect(close.changes).toEqual([]);
  });
  it("a month recorded without spending is a real zero to compare with", () => {
    expect(monthClose(report(400, 5, [line("Food", 400)]), report(0, 1, [])).spentChange).toBe(400);
  });
});
