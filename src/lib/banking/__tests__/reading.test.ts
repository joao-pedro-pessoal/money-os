import { describe, expect, it, vi } from "vitest";
import { buildReading, calendarDay, collectPages, decimalCents, periodEnding, READING_LIMITS } from "../reading";
import { BankingProviderError, type RawBalance, type RawMovement, type RawPage } from "../types";

const row = (over: Partial<RawMovement> = {}): RawMovement => ({ transactionId: null, entryReference: null, status: "booked", direction: "debit", amount: "12.50", currency: "EUR", bookingDate: "2026-12-10", valueDate: null, description: "Synthetic", ...over });
const balance = (type: string, amount: string, over: Partial<RawBalance> = {}): RawBalance => ({ type, amount, currency: "EUR", referenceDate: "2026-12-12", ...over });
const read = (movements: RawMovement[][], balances: RawBalance[] = []) =>
  buildReading("EUR", balances, { pages: movements.map(m => ({ movements: m, next: null })), incomplete: [] });

const example = [
  row({ transactionId: "a" }), row({ transactionId: "b" }),
  row({ transactionId: "c", direction: "credit", amount: "100.00" }),
  row({ transactionId: "d", status: "pending", amount: "30.00", bookingDate: null }),
];

describe("the worked example: 1 000 plus three movements is 1 075", () => {
  it("keeps two equal purchases, the signs, and the pending one apart", () => {
    const r = read([example], [balance("opening", "1000.00"), balance("booked", "1075.00")]);
    expect(r.totals).toEqual({ count: 3, debits: "25.00", credits: "100.00", net: "75.00" });
    expect(r.booked.map(m => m.amount).sort()).toEqual(["-12.50", "-12.50", "100.00"]);
    expect(r.pending.map(m => m.amount)).toEqual(["-30.00"]);
    expect(r.bookedBalance?.amount).toBe("1075.00");
    expect(r.unexplained).toBe("0.00");
    expect(r.incomplete).toEqual([]);
  });
  it("gives the same totals whatever order and overlap the pages come in", () => {
    for (const pages of [[example.slice(0, 2), example.slice(2)], [example.slice(2), example.slice(0, 2)], [example.slice(0, 3), example.slice(1)]])
      expect(read(pages).totals).toEqual({ count: 3, debits: "25.00", credits: "100.00", net: "75.00" });
  });
  it("says how much the movements leave unexplained", () => {
    expect(read([example], [balance("opening", "1000.00"), balance("booked", "1070.00")]).unexplained).toBe("-5.00");
  });
  it("never sends the bank's references on", () => {
    expect(JSON.stringify(read([[row({ transactionId: "secret-id", entryReference: "secret-entry" })]]))).not.toContain("secret");
  });
});

describe("absence stays absence", () => {
  it("a balance the bank did not give is null, and nothing is checked against it", () => {
    const r = read([example]);
    expect([r.bookedBalance, r.availableBalance, r.openingBalance, r.unexplained]).toEqual([null, null, null, null]);
  });
  it("a zero and a negative balance are figures", () => {
    const r = read([[]], [balance("booked", "-45.20"), balance("available", "0.00")]);
    expect(r.bookedBalance?.amount).toBe("-45.20");
    expect(r.availableBalance?.amount).toBe("0.00");
  });
  it("two figures for one balance, or an unreadable one, is no balance", () => {
    for (const balances of [[balance("booked", "1.00"), balance("booked", "2.00")], [balance("booked", "1,00")], [balance("booked", "1.00", { referenceDate: "soon" })]]) {
      const r = read([[]], balances);
      expect(r.bookedBalance).toBeNull();
      expect(r.incomplete).toContain("unreadable");
    }
  });
  it("a balance in another currency is not this account's", () => {
    expect(read([[]], [balance("booked", "10.00", { currency: "USD" })]).bookedBalance).toBeNull();
  });
});

describe("what is not clear is shown apart, never guessed", () => {
  it.each([
    ["unknown_status", row({ status: "information" })],
    ["other_currency", row({ currency: "USD" })],
    ["no_date", row({ bookingDate: null })],
  ] as const)("%s", (reason, raw) => {
    const r = read([[raw]]);
    expect(r.review.map(m => m.reason)).toEqual([reason]);
    expect(r.totals.count).toBe(0);
  });
  it("one reference with two contents puts both in review", () => {
    const r = read([[row({ transactionId: "x" })], [row({ transactionId: "x", amount: "13.00" })]]);
    expect(r.review.map(m => m.reason)).toEqual(["conflicting_reference", "conflicting_reference"]);
  });
  it("without references, a repeat on a later page is kept and marked", () => {
    const r = read([[row()], [row()]]);
    expect([r.booked.length, r.review.map(m => m.reason)]).toEqual([1, ["possible_repeat"]]);
    expect(read([[row(), row()]]).booked).toHaveLength(2);
  });
  it.each([["amount", "abc"], ["amount", "-5.00"], ["amount", "1.005"], ["direction", "out"], ["currency", "euro"], ["bookingDate", "2026-02-31"]])("an unreadable %s (%s) marks the reading incomplete", (key, value) => {
    const r = read([[row({ [key]: value }), row({ transactionId: "ok" })]]);
    expect(r.booked).toHaveLength(1);
    expect(r.incomplete).toEqual(["unreadable"]);
  });
  it("takes the sign from the direction, not from the words", () => {
    expect(read([[row({ direction: "credit", description: "PAYMENT DEBIT -12.50" })]]).booked[0].amount).toBe("12.50");
  });
  it("removes control and direction-changing characters from descriptions", () => {
    expect(read([[row({ description: "A\u0000B\u202eC\n D" })]]).booked[0].description).toBe("A B C D");
  });
});

describe("following the pages", () => {
  const page = (next: string | null, movements = [row()]): RawPage => ({ movements, next });
  it("stops when a cursor comes back", async () => {
    const fetchPage = vi.fn(async () => page("same"));
    expect((await collectPages(fetchPage)).incomplete).toEqual(["repeated_page"]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });
  it("stops at the page and row limits", async () => {
    let n = 0;
    const endless = vi.fn(async () => page(`c${n++}`));
    expect((await collectPages(endless)).incomplete).toEqual(["too_many"]);
    expect(endless).toHaveBeenCalledTimes(READING_LIMITS.pages);
    expect((await collectPages(async () => page(null, Array(READING_LIMITS.movements + 1).fill(row())))).incomplete).toEqual(["too_many"]);
  });
  it("keeps what arrived when a later page fails, and has nothing when the first does", async () => {
    const later = await collectPages(async cursor => { if (cursor) throw new BankingProviderError("unavailable"); return page("two"); });
    expect([later.pages.length, later.incomplete]).toEqual([1, ["page_failed"]]);
    await expect(collectPages(async () => { throw new BankingProviderError("unavailable"); })).rejects.toThrow();
  });
  it("an ended consent half way is about the connection, not the page", async () => {
    await expect(collectPages(async cursor => { if (cursor) throw new BankingProviderError("expired"); return page("two"); })).rejects.toMatchObject({ reason: "expired" });
  });
});

describe("amounts and days", () => {
  it("reads decimal text exactly", () => {
    expect(decimalCents("0.1")).toBe(BigInt(10));
    expect(decimalCents("999999999999.99")).toBe(BigInt("99999999999999"));
    expect(decimalCents("12.5000")).toBe(BigInt(1250));
    for (const bad of ["", "1e3", " 1", "1.", ".5", "1.001", "1,50", 12.5, null, undefined, "NaN"]) expect(decimalCents(bad)).toBeNull();
  });
  it("keeps the civil day across the clock change and counts the window inclusively", () => {
    expect(calendarDay("2026-03-29")).toBe("2026-03-29");
    expect(periodEnding("2026-04-01", 7)).toEqual({ from: "2026-03-26", to: "2026-04-01" });
  });
});
