import { describe, expect, it } from "vitest";
import type { Movement } from "../reading";
import { dayDistance, findCandidates, movementStates, type RecordedEntry } from "../reconcile";

const movement = (id: string, amount = "-12.50", day: string | null = "2026-12-10"): Movement => ({ id, day, valueDay: null, amount, currency: "EUR", description: "Shop" });
const entry = (id: string, over: Partial<RecordedEntry> = {}): RecordedEntry => ({ id, day: "2026-12-10", amount: "-12.50", currency: "EUR", description: "Groceries", category: "Food", source: "manual", transfer: false, ...over });

describe("possible duplicates", () => {
  const rows = [movement("one"), movement("two"), movement("pay", "100.00")];
  it("one recorded purchase is offered to both equal debits and settles only one", () => {
    const candidates = findCandidates(rows, [entry("mine")]);
    expect(candidates).toEqual({ one: ["mine"], two: ["mine"] });
    const before = movementStates(rows, candidates, {});
    expect([before.one.state, before.two.state, before.pay.state]).toEqual(["undecided", "undecided", "new"]);
    const after = movementStates(rows, candidates, { two: "mine" });
    expect(after).toEqual({ one: { state: "new" }, two: { state: "linked", entryId: "mine" }, pay: { state: "new" } });
  });
  it("never links one entry twice, or an entry that was not offered", () => {
    const candidates = findCandidates(rows, [entry("mine")]);
    const states = movementStates(rows, candidates, { one: "mine", two: "mine", pay: "mine" });
    expect(Object.values(states).filter(s => s.state === "linked")).toHaveLength(1);
    expect(states.pay.state).toBe("new");
  });
  it("undoing a choice makes both undecided again, and none of these means new", () => {
    const candidates = findCandidates(rows, [entry("mine")]);
    expect(movementStates(rows, candidates, { two: "" }).two.state).toBe("undecided");
    expect(movementStates(rows, candidates, { one: "new" }).one.state).toBe("new");
  });
  it("needs the same amount, sign and currency within three days", () => {
    const near = (over: Partial<RecordedEntry>) => findCandidates([movement("one")], [entry("mine", over)]).one ?? [];
    expect(near({ day: "2026-12-07" })).toEqual(["mine"]);
    expect(near({ day: "2026-12-06" })).toEqual([]);
    expect(near({ amount: "12.50" })).toEqual([]);
    expect(near({ amount: "-12.51" })).toEqual([]);
    expect(near({ currency: "USD" })).toEqual([]);
  });
  it("puts the nearest day first and leaves an undated movement alone", () => {
    expect(findCandidates([movement("one")], [entry("far", { day: "2026-12-08" }), entry("same")]).one).toEqual(["same", "far"]);
    expect(findCandidates([movement("one", "-12.50", null)], [entry("mine")])).toEqual({});
  });
  it("counts calendar days across both clock changes", () => {
    expect(dayDistance("2026-03-28", "2026-03-30")).toBe(2);
    expect(dayDistance("2026-10-26", "2026-10-24")).toBe(2);
  });
});
