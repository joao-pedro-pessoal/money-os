import { describe, expect, it } from "vitest";
import { balanceWithout, totalsWithout, transactionTotals, type TransactionRow } from "../transactionFilter";

const row = (id: number, type: string, amount: number, extra: Partial<TransactionRow> = {}): TransactionRow =>
  ({ id: String(id), date: "2026-12-01", type, amount, currency: "EUR", recorded: amount, accountId: "a", account: "Everyday", category: null, description: null, merchant: null, ...extra }) as unknown as TransactionRow;

describe("the list while a deletion can still be undone", () => {
  it("shows the totals the rest of the list would give, whichever row is out", () => {
    const rows = [row(1, "income", 2350), row(2, "expense", -12.34), row(3, "expense", -0.1), row(4, "transfer", -500), row(5, "expense", 20.2), row(6, "transfer", 500)];
    const all = transactionTotals(rows);
    for (const out of rows) expect(totalsWithout(all, out), out.id).toEqual(transactionTotals(rows.filter(r => r !== out)));
  });
  it("says what the account will hold, in the account's own money", () => {
    expect(balanceWithout(row(1, "expense", -12.34), { balance: 100, currency: "EUR" })).toBe(112.34);
    expect(balanceWithout(row(1, "income", 50), { balance: 100, currency: "EUR" })).toBe(50);
  });
  it("says nothing where the figure would not be true", () => {
    const expense = row(1, "expense", -10);
    expect(balanceWithout(expense, undefined)).toBeNull();
    expect(balanceWithout(expense, { balance: null, currency: "EUR" })).toBeNull(); // connected: the platform's figure
    expect(balanceWithout(expense, { balance: 100, currency: "USD" })).toBeNull();
    expect(balanceWithout(row(1, "transfer", -10), { balance: 100, currency: "EUR" })).toBeNull();
  });
});
