import { describe, expect, it } from "vitest";
import { namesEachOther, paceOf, tidyGroups, usualAnswer, type EarlierAnswer, type TidyEntry, type TidyPurchase, type TidySubscription } from "../tidy";

let n = 0;
const entry = (day: string, amount: number, description: string): TidyEntry => ({ id: `e${++n}`, day, amount, description, currency: "EUR", accountId: "a" });
const sub = (over: Partial<TidySubscription> = {}): TidySubscription => ({ id: "s", name: "ChatGPT", amount: 21.99, currency: "EUR", cadence: "monthly", anchor: "2027-01-25", ...over });
const asks = (entries: TidyEntry[], subs: TidySubscription[] = []) => tidyGroups(entries, subs).map(g => [g.description, g.question.ask, g.entries.length]);

describe("sorting what came from a bank", () => {
  it("asks once for a name, whatever its spacing and case, and apart for each direction", () => {
    const groups = tidyGroups([entry("2026-12-01", -0.1, "Shop"), entry("2026-12-09", -0.2, " SHOP "), entry("2026-12-03", 5, "Shop")], []);
    expect(groups.map(g => [g.kind, g.entries.length, g.total])).toEqual([["expense", 2, -0.3], ["income", 1, 5]]);
  });
  it("never joins two movements the bank did not name, and leaves zeros out", () => {
    expect(asks([entry("2026-12-01", -1, ""), entry("2026-12-02", -1, " "), entry("2026-12-02", 0, "Card check")])).toHaveLength(2);
  });
  it("recognises a subscription by name and price, or by day and price", () => {
    expect(asks([entry("2026-12-25", -21.99, "Chat gpt")], [sub()])).toEqual([["Chat gpt", "subscription", 1]]);
    expect(asks([entry("2026-12-25", -21.99, "OPENAI"), entry("2026-11-25", -21.99, "OPENAI")], [sub()])).toEqual([["OPENAI", "subscription", 2]]);
    // The same price on another day, or once, is only a coincidence.
    expect(asks([entry("2026-12-10", -21.99, "OPENAI"), entry("2026-11-10", -21.99, "OPENAI")], [sub()])).toEqual([["OPENAI", "create", 2]]);
    expect(asks([entry("2026-12-25", -21.99, "Restaurant")], [sub()])).toEqual([["Restaurant", "category", 1]]);
    expect(asks([entry("2026-12-25", -60, "Chat gpt")], [sub()])).toEqual([["Chat gpt", "category", 1]]);
  });
  it("keeps a weekly charge's weekday when its next day is far ahead", () => {
    const weekly = ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"].map(day => entry(day, -5, "Box"));
    expect(asks(weekly, [sub({ name: "Vegetables", amount: 5, cadence: "weekly", anchor: "2027-01-01" })])).toEqual([["Box", "subscription", 4]]);
  });
  it("tells two subscriptions of one shop apart by price", () => {
    const subs = [sub({ id: "a", name: "Apple Music", amount: 10.99 }), sub({ id: "b", name: "Apple", amount: 2.99 })];
    const groups = tidyGroups([entry("2026-12-02", -10.99, "Apple"), entry("2026-12-05", -2.99, "Apple"), entry("2026-12-06", -80, "Apple")], subs);
    expect(groups.map(g => [g.question.ask === "subscription" ? g.question.id : g.question.ask, g.total])).toEqual([["b", -2.99], ["a", -10.99], ["category", -80]]);
  });
  it("proposes a new subscription only for a steady pace and price", () => {
    expect(asks([entry("2026-12-15", -29.9, "Gym"), entry("2026-11-15", -29.9, "Gym")])).toEqual([["Gym", "create", 2]]);
    expect(asks([entry("2026-12-15", -70, "Market"), entry("2026-11-15", -29.9, "Market")])).toEqual([["Market", "category", 2]]);
    expect(paceOf(["2026-12-01", "2026-12-08"])).toBeNull();
    expect(paceOf(["2026-12-01", "2026-12-01", "2026-11-01"])).toBeNull();
    expect(paceOf(["2026-02-28", "2026-01-31", "2026-03-31"])).toBe("monthly");
  });
  it("asks about own money where the name says it moved, and about a refund where it says that", () => {
    expect(asks([entry("2026-12-27", 40, "From Fundos Monetários Flexíveis"), entry("2026-12-26", -40, "To Savings"), entry("2026-12-20", 9, "Refund Shop")]).map(a => a[1])).toEqual(["refund", "own", "own"]);
  });
  it("proposes a refund only of a purchase that could have given it", () => {
    const bought = (day: string, amount: number, over: Partial<TidyPurchase> = {}): TidyPurchase => ({ day, amount, currency: "EUR", description: "SHOP", categoryId: "c", subscription: null, ...over });
    const ask = (name: string, purchases: TidyPurchase[], ...amounts: number[]) => tidyGroups(amounts.map(a => entry("2026-12-20", a, name)), [], purchases)[0].question;
    // The newest of enough value, on or before that day: a part of it may come back, never more.
    expect(ask("Shop", [bought("2026-12-01", -60), bought("2026-12-15", -30), bought("2026-12-18", -5), bought("2026-12-24", -90)], 20)).toEqual({ ask: "refund", day: "2026-12-15", categoryId: "c", subscription: null });
    expect(ask("Shop", [bought("2026-12-15", -10)], 20).ask).toBe("category");
    expect(ask("Shop", [bought("2026-12-15", -30, { currency: "USD" })], 20).ask).toBe("category");
    expect(ask("Employer", [bought("2026-12-15", -30)], 20).ask).toBe("category");
    expect(ask("Shop", [bought("2026-12-15", -30)], 20, 400).ask).toBe("category");
    // Another name for the shop is only looked for where the bank says it is a refund.
    expect(ask("Reembolso Shop Lisboa", [bought("2026-12-15", -30)], 20)).toMatchObject({ day: "2026-12-15" });
    expect(ask("Devolução", [bought("2026-12-15", -30)], 20)).toEqual({ ask: "refund", day: null, categoryId: null, subscription: null });
    expect(ask("Shop Lisboa", [bought("2026-12-15", -30)], 20).ask).toBe("category");
    expect(ask("", [bought("2026-12-15", -30, { description: "" })], 20).ask).toBe("category");
  });
  it("needs three letters to say one name is in another", () => {
    expect([namesEachOther("X", "Xerox"), namesEachOther("ChatGPT", "CHAT GPT *PLUS"), namesEachOther("Música", "MUSICA EXEMPLO")]).toEqual([false, true, true]);
  });
});

describe("repeating the last answer", () => {
  const charge = { id: "s", amount: 10, currency: "EUR", categoryId: "c" };
  const before = (over: Partial<EarlierAnswer>): EarlierAnswer => ({ amount: -10, description: "Shop", own: false, subscription: null, ...over });
  const now = { amount: -10.5, description: "SHOP", currency: "EUR" };
  it("repeats a subscription only near its price and in its currency", () => {
    expect(usualAnswer(now, [before({}), before({ subscription: charge })]).subscription).toEqual({ id: "s", categoryId: "c" });
    expect(usualAnswer({ ...now, amount: -30 }, [before({ subscription: charge })]).subscription).toBeNull();
    expect(usualAnswer({ ...now, currency: "USD" }, [before({ subscription: charge })]).subscription).toBeNull();
  });
  it("repeats a refund, only for money coming in and while it is the last answer", () => {
    const back = before({ amount: 5, refund: { categoryId: "c" } });
    expect(usualAnswer({ ...now, amount: 7 }, [before({}), back]).refund).toEqual({ categoryId: "c" });
    expect(usualAnswer(now, [back]).refund).toBeNull();
    expect(usualAnswer({ ...now, amount: 7 }, [before({ amount: 5 }), back]).refund).toBeNull();
  });
  it("repeats own money only while that is the last answer, in the same direction, and never for no name", () => {
    expect(usualAnswer(now, [before({ own: true })]).own).toBe(true);
    expect(usualAnswer(now, [before({}), before({ own: true })]).own).toBe(false);
    expect(usualAnswer({ ...now, amount: 10 }, [before({ own: true })]).own).toBe(false);
    expect(usualAnswer({ ...now, description: " " }, [before({ description: "", own: true })]).own).toBe(false);
  });
});
