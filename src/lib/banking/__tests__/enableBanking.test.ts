import { describe, expect, it } from "vitest";
import { authorizationUrl, balancesFrom, failureFor, movementFrom } from "../enableBanking";
import { buildReading } from "../reading";

describe("what Enable Banking answers, in this app's words", () => {
  const row = { transaction_id: "changes", entry_reference: "e1", transaction_amount: { amount: "12.50", currency: "EUR" }, credit_debit_indicator: "DBIT", status: "BOOK", booking_date: "2026-12-01", value_date: null, remittance_information: ["CARD", "SHOP"], creditor: { name: "Shop Ltd" } };
  it("takes the sign from the indicator and never uses transaction_id to recognise a movement", () => {
    expect(movementFrom(row)).toEqual({ transactionId: null, entryReference: "e1", status: "booked", direction: "debit", amount: "12.50", currency: "EUR", bookingDate: "2026-12-01", valueDate: null, description: "CARD SHOP" });
    expect(movementFrom({ ...row, remittance_information: [] }).description).toBe("Shop Ltd");
  });
  it("sets aside a status it does not know and what has no direction or amount", () => {
    const movements = [movementFrom({ ...row, status: "HOLD" }), movementFrom({ ...row, credit_debit_indicator: undefined }), movementFrom({})];
    const reading = buildReading("EUR", [], { pages: [{ movements, next: null }], incomplete: [] });
    expect([reading.booked.length, reading.review.map(m => m.reason), reading.incomplete]).toEqual([0, ["unknown_status"], ["unreadable"]]);
  });
  it("does not take the day's opening balance for the period's", () => {
    const balance = (balance_type: string, amount: string) => ({ balance_type, balance_amount: { amount, currency: "EUR" }, reference_date: "2026-12-20" });
    const raw = balancesFrom({ balances: [balance("OPBD", "900.00"), balance("CLBD", "1000.00"), balance("ITBD", "990.00"), balance("CLAV", "-5.10")] });
    const reading = buildReading("EUR", raw, { pages: [{ movements: [movementFrom(row)], next: null }], incomplete: [] });
    expect([reading.bookedBalance?.amount, reading.availableBalance?.amount, reading.openingBalance, reading.unexplained]).toEqual(["990.00", "-5.10", null, null]);
    expect(buildReading("EUR", balancesFrom({ balances: [] }), { pages: [], incomplete: [] }).bookedBalance).toBeNull();
    expect(() => balancesFrom({})).toThrow();
  });
  it.each(["http://auth.enablebanking.com/x", "https://enablebanking.com.evil.example/", "https://evilenablebanking.com/", "https://a@auth.enablebanking.com/", "https://auth.enablebanking.com:8443/", "javascript:alert(1)", "", null])("sends nobody to %s", url => {
    expect(() => authorizationUrl(url)).toThrow();
  });
  it("names each refusal", () => {
    expect(authorizationUrl("https://auth.enablebanking.com/ais/start?sessionid=1")).toContain("sessionid=1");
    expect([
      failureFor(429, "", "/accounts/x/balances"), failureFor(400, "ASPSP_RATE_LIMIT_EXCEEDED", "/x"), failureFor(422, "WRONG_TRANSACTIONS_PERIOD", "/x"),
      failureFor(401, "EXPIRED_SESSION", "/x"), failureFor(401, "CLOSED_SESSION", "/x"), failureFor(401, "", "/application"), failureFor(500, "", "/x"),
    ]).toEqual(["rate_limited", "rate_limited", "period", "expired", "authentication_required", "setup_application", "unavailable"]);
  });
});
