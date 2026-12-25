import { describe, expect, it } from "vitest";
import { upcomingPayments, type UpcomingSubscription } from "../upcoming";

const today = new Date(2026, 11, 25, 18);
const gym: UpcomingSubscription = {
  id: "gym", name: "Gym", amount: 29.9, currency: "EUR", cadence: "monthly", active: true, nextChargeAt: new Date(2026, 9, 25, 12),
};
const bill = (name: string, dueOn: string, remaining = 10) => ({ name, dueOn, remaining, currency: "EUR" });

describe("upcomingPayments", () => {
  it("lists late and coming bills with the subscriptions, soonest first", () => {
    const list = upcomingPayments([bill("Rent", "2027-01-01"), bill("Water", "2026-12-20")], [gym], new Set(), today);
    expect(list.map((p) => [p.name, p.on])).toEqual([["Water", "2026-12-20"], ["Gym", "2026-12-25"], ["Rent", "2027-01-01"]]);
  });

  it("moves a subscription to its next day once today's charge is answered", () => {
    expect(upcomingPayments([], [gym], new Set(["gym|2026-12-25"]), today).map((p) => p.on)).toEqual(["2027-01-25"]);
  });

  it("lists a weekly charge once, not every week", () => {
    expect(upcomingPayments([], [{ ...gym, cadence: "weekly" }], new Set(), today)).toHaveLength(1);
  });

  it("leaves out what is paid, stopped, undated or too far ahead", () => {
    expect(upcomingPayments(
      [bill("Paid", "2026-12-26", 0), bill("Far", "2027-03-01")],
      [{ ...gym, active: false }, { ...gym, nextChargeAt: null }, { ...gym, cadence: "yearly" }],
      new Set(), today
    )).toEqual([]);
  });

  it("keeps each amount in its own currency, since nothing is added up", () => {
    expect(upcomingPayments([], [{ ...gym, currency: "USD" }], new Set(), today)[0]).toMatchObject({ amount: 29.9, currency: "USD" });
  });
});
