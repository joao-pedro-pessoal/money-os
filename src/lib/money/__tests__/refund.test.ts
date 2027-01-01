import { describe, expect, it } from "vitest";
import { canBeRefund, isRefund, spentBy } from "../refund";
import { NO_TRANSACTION_FILTERS, applyTransactionFilters, totalsWithout, transactionTotals, type TransactionRow } from "../transactionFilter";
import { byCategory, byMonth, fixedVsVariable, spendingTotals, type SpendingRow } from "@/lib/spending/analyse";
import { usualCategories } from "@/lib/banking/categories";
import { monthlyFlows } from "@/lib/stats";
import { monthlySpending } from "@/lib/ui/phoneSummary";
import { envelopeState } from "@/lib/accounting/envelopes";

const row = (id: string, type: string, amount: number, categoryName: string | null = "Shopping") => ({ id, type, amount, categoryName, date: "2026-12-10T00:00:00.000Z", currency: "EUR", accountName: "A", description: null, merchant: null }) satisfies TransactionRow;
const rows = [row("pay", "income", 950, "Salary"), row("coat", "expense", -59.9), row("back", "expense", 20), row("food", "expense", -30, "Food"), row("move", "transfer", 40)];
const spending: SpendingRow[] = rows.map(r => ({ ...r, subcategoryName: null, fixed: false }));

describe("a refund", () => {
  it("is money in that is not income", () => {
    expect(rows.filter(isRefund).map(r => r.id)).toEqual(["back"]);
    expect(rows.filter(canBeRefund).map(r => r.id)).toEqual(["pay", "back"]);
    expect(canBeRefund({ type: "income", amount: "5.00", cashbackForId: "x" })).toBe(false);
    expect(Object.is(spentBy(0), 0)).toBe(true);
  });
  it("gives every screen the same spending", () => {
    const spent = 69.9, date = new Date(2026, 11, 10);
    expect(transactionTotals(rows)).toMatchObject({ inflow: 950, outflow: spent, net: 880.1 });
    expect(spendingTotals(spending)).toMatchObject({ income: 950, spent, net: 880.1, largest: { amount: 59.9 } });
    expect(byMonth(spending)).toMatchObject([{ spent }]);
    expect(monthlyFlows(rows)).toMatchObject([{ income: 950, expenses: spent }]);
    expect(monthlySpending(rows.map(r => ({ ...r, date })), new Date(2026, 11, 20), 1)[0].total).toBe(spent);
    expect(fixedVsVariable(spending).variable).toBe(spent);
  });
  it("is on the side of what went out, so a filter and its total agree", () => {
    const out = applyTransactionFilters(rows, { ...NO_TRANSACTION_FILTERS, direction: "out" });
    expect(out.map(r => r.id)).toEqual(["coat", "back", "food"]);
    expect(transactionTotals(out).outflow).toBe(69.9);
    expect(totalsWithout(transactionTotals(rows), rows[2])).toEqual(transactionTotals(rows.filter(r => r.id !== "back")));
  });
  it("can leave a category below zero, with no share of what was spent", () => {
    const only = spending.slice(2, 4);
    expect(byCategory(only).map(g => [g.name, g.spent, g.share])).toEqual([["Food", 30, 100], ["Shopping", -20, 0]]);
    const state = envelopeState({ id: "b", name: "B", period: "monthly", limit: 100, anchor: new Date(2026, 11, 1), rollover: false, categoryIds: ["s"] }, [{ date: new Date(2026, 11, 10), amount: 20, categoryId: "s" }], new Date(2026, 11, 20));
    expect(state).toMatchObject({ spent: -20, remaining: 120, percent: 0, status: "under" });
  });
  it("stops an older income category from being put over it", () => {
    const coming = [{ id: "m", amount: "5.00", description: "Shop" }] as Parameters<typeof usualCategories>[0];
    const old = { description: "Shop", categoryId: "gift", kind: "income" }, back = { description: "Shop", categoryId: "shopping", kind: "expense", refund: true };
    expect(usualCategories(coming, [back, old])).toEqual({});
    expect(usualCategories(coming, [old, back])).toEqual({ m: "gift" });
  });
});
