import { describe, expect, it } from "vitest";
import type { Movement } from "../reading";
import { dayDistance, findCandidates, markKnown, movementStates, planImport, sortMovements, toDecide, type RecordedEntry } from "../reconcile";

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

describe("what an import would write", () => {
  const rows = [movement("seen"), movement("other", "-9.00"), movement("gone", "-1.00"), movement("fresh", "-2.00"), movement("early", "-3.00", "2026-11-30")];
  const keys = Object.fromEntries(rows.map(m => [m.id, `key-${m.id}`]));
  const link = (amount: string, entryId: string | null = "e", currency = "EUR", ignored = false) => ({ amount, entryId, currency, ignored });
  const marks = markKnown(rows, keys, new Map([["key-seen", link("-12.5")], ["key-other", link("-8.00")], ["key-gone", link("-1.00", null)]]));
  it("tells a repeat from a contradiction and from something removed here", () => {
    expect(marks).toEqual({ seen: "imported", other: "changed", gone: "removed" });
    expect(markKnown([movement("seen")], keys, new Map([["key-seen", link("-12.50", null, "USD")]]))).toEqual({ seen: "changed" });
  });
  it("writes only what is new or decided, from the first day on", () => {
    const plan = (choices = {}) => { const p = planImport(rows, movementStates(rows, {}, choices, marks), "2026-12-01"); return [p.create.map(m => m.id), p.waiting.length]; };
    expect(plan()).toEqual([["fresh"], 2]);
    expect(plan({ gone: "new", seen: "new", other: "new" })).toEqual([["gone", "fresh"], 1]);
  });
  it("remembers what was left out, and does not ask again about what was removed here", () => {
    const answered = movementStates(rows, {}, { other: "skip", fresh: "skip", seen: "skip" }, marks);
    const plan = planImport(rows, answered, "2026-12-01");
    expect([plan.create, plan.skip.map(m => m.id), plan.waiting.map(m => m.id)]).toEqual([[], ["other", "fresh"], ["gone"]]);
    expect(toDecide(plan.waiting, answered)).toEqual([]);
    const next = markKnown(rows, keys, new Map([["key-fresh", link("-2.00", null, "EUR", true)]]));
    expect(next).toEqual({ fresh: "ignored" });
    expect(planImport([rows[3]], movementStates([rows[3]], { fresh: ["e"] }, {}, next), "2026-12-01")).toEqual({ create: [], link: [], skip: [], waiting: [] });
    // Still the person's to change.
    expect(movementStates([rows[3]], {}, { fresh: "new" }, next).fresh).toEqual({ state: "new" });
    // Left out at one amount says nothing about another.
    expect(markKnown([rows[3]], keys, new Map([["key-fresh", link("-2.10", null, "EUR", true)]]))).toEqual({ fresh: "changed" });
  });
  it("asks only about what the person alone can answer, and puts each movement in one place", () => {
    const all = [...rows, movement("twin")];
    const sorted = sortMovements(all, movementStates(all, { twin: ["mine"] }, {}, { ...marks, early: "ignored" }));
    expect(Object.fromEntries(Object.entries(sorted).map(([place, list]) => [place, list.map(m => m.id)]))).toEqual({ fresh: ["fresh"], ask: ["other", "twin"], aside: ["gone", "early"], here: ["seen"] });
  });
  it("does not let an answer about a settled movement claim an entry", () => {
    expect(movementStates(rows, { seen: ["mine"], fresh: ["mine"] }, { seen: "mine", fresh: "mine" }, marks)).toMatchObject({ seen: { state: "imported" }, fresh: { state: "linked", entryId: "mine" } });
  });
});
