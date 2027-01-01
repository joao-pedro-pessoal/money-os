import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";

// The real route over the real migrations: what the phone receives, for someone
// with money in a currency nobody has a rate for (CHF) and in one that has (USD).
const state = vi.hoisted(() => ({
  db: null as unknown as PgliteDatabase<typeof schema>,
  investments: true,
  language: "pt",
}));
vi.mock("@/db/client", () => ({ get db() { return state.db; } }));
vi.mock("@/actions/session", () => ({ hasSession: async () => true, currentUserId: async () => "u" }));
vi.mock("@/actions/releaseEdition", () => ({ currentInvestments: async () => state.investments, requireInvestments: async () => {} }));
vi.mock("@/actions/language", () => ({ currentLanguage: async () => state.language }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET } from "@/app/api/widget/route";
import { getDividendOverview } from "../dividends";
import { getNetWorth } from "../networth";

const now = new Date();
const dayAhead = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe("what the widgets are sent", () => {
  let engine: PGlite;

  beforeAll(async () => {
    vi.stubEnv("APP_SECRET", "synthetic");
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("offline"); }));
    engine = new PGlite();
    const db = state.db = drizzle(engine, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    await engine.query("select set_config('app.user_id','u',false)");
    await db.insert(schema.users).values([{ id: "u" }]);
    await db.insert(schema.exchangeRates).values({ quote: "USD", rate: "1.25" });
    await db.insert(schema.categories).values({ id: "food", name: "Food", kind: "expense" });
    await db.insert(schema.accounts).values([
      { id: "bank", name: "Conta", institution: "x", accountType: "bank", currency: "EUR", balance: "2350.40" },
      { id: "swiss", name: "Conta suíça", institution: "x", accountType: "bank", currency: "CHF", balance: "5000" },
      { id: "broker", name: "Corretora", institution: "x", accountType: "broker", currency: "USD", balance: "0" },
    ] as never);
    await db.insert(schema.transactions).values([
      { date: now, amount: "1850", currency: "EUR", accountId: "bank", type: "income" },
      { date: now, amount: "-940.25", currency: "EUR", accountId: "bank", type: "expense", categoryId: "food" },
      { date: now, amount: "-700", currency: "CHF", accountId: "swiss", type: "expense" },
    ]);
    await db.insert(schema.budgets).values({ id: "b", name: "Food", period: "monthly", limitAmount: "1200", anchorDate: new Date(now.getFullYear(), now.getMonth(), 1) });
    await db.insert(schema.budgetCategories).values({ budgetId: "b", categoryId: "food" });
    await db.insert(schema.subscriptions).values([
      { id: "gym", name: "Gym", amount: "29.90", cadence: "monthly", nextChargeAt: dayAhead(0) },
      { id: "cloud", name: "Cloud", amount: "10", currency: "USD", cadence: "monthly", nextChargeAt: dayAhead(3) },
      { id: "stopped", name: "Stopped", amount: "5", cadence: "monthly", nextChargeAt: dayAhead(2), active: false },
      { id: "power", name: "Power", amount: "64.20", cadence: "monthly", isBill: true, nextChargeAt: dayAhead(1) },
    ]);
    await db.insert(schema.subscriptionCharges).values({ subscriptionId: "gym", dueOn: key(dayAhead(0)), status: "skipped" });
    await db.insert(schema.accountConnections).values({ id: "k", accountId: "broker", platform: "hyperliquid", externalId: "0x", reportingCurrency: "USD", lastEquity: "0", lastMarginUsed: "0" } as never);
    await db.insert(schema.holdings).values([
      { symbol: "VWCE", quantity: "20", avgEntryPrice: "100", currentPrice: "121", currency: "EUR", assetType: "stock_etf", accountId: "broker" },
      { symbol: "BTC", quantity: "0.02", avgEntryPrice: "50000", currentPrice: "42000", currency: "EUR", assetType: "crypto", accountId: "broker" },
    ] as never);
    // An exchange knows what a coin is worth and never what it cost.
    await db.insert(schema.platformBalances).values([{ connectionId: "k", coin: "HYPE", total: "10", usdValue: "750", countsInPortfolio: true }] as never);
    const paid = (ticker: string, amount: string, currency: string, type: string) =>
      ({ connectionId: "k", accountId: "broker", ticker, paidOn: now, amount, currency, type, externalId: ticker });
    await db.insert(schema.dividendPayments).values([
      paid("O", "100", "USD", "ORDINARY"), paid("V", "10", "EUR", "ORDINARY"),
      paid("NESN", "40", "CHF", "ORDINARY"), paid("cash", "20", "EUR", "INTEREST"),
    ] as never);
  }, 60_000);

  afterAll(async () => {
    await engine.close();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const read = async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    return response.json();
  };

  it("names the currencies its totals leave out", async () => {
    const sent = await read();
    expect(sent.netWorth).toBe((await getNetWorth()).total);
    expect(sent.unconverted).toEqual(["CHF"]);
    expect(sent.month).toMatchObject({ income: 1850, expenses: 940.25, net: 909.75, unconverted: ["CHF"] });
  });

  it("adds a year of dividends in one currency, as the Dividends page does", async () => {
    const { dividends } = await read();
    // 100 USD at 1.25 and 10 EUR. Added as they came they read 110, or 150 with the francs.
    expect(dividends).toMatchObject({ thisYear: 90, paymentsThisYear: 2, distributions: 90, interest: 20, unconverted: ["CHF"] });
    const page = await getDividendOverview();
    expect(page.byYear).toMatchObject([{ total: 90, payments: 2 }]);
    expect(page.unconverted).toEqual(["CHF"]);
  });

  it("says how much of the portfolio has no recorded cost", async () => {
    const { investments } = await read();
    expect(investments).toMatchObject({ value: 3860, pnl: 260, costUnknown: 600 });
  });

  it("sends what the budgets still allow and what is about to be paid", async () => {
    const sent = await read();
    expect(sent.budget).toMatchObject({ left: 259.75, spent: 940.25, available: 1200, over: false, others: false });
    // Today's gym charge was answered, the stopped one is gone; each amount keeps its currency.
    expect(sent.due.slice(0, 2)).toEqual([
      { name: "Power", on: key(dayAhead(1)), amount: 64.2, currency: "EUR" },
      { name: "Cloud", on: key(dayAhead(3)), amount: 10, currency: "USD" },
    ]);
    expect(sent.due.map((d: { name: string }) => d.name)).not.toContain("Stopped");
    expect(sent.dueCount).toBe(sent.due.length);
    expect(sent.alerts.count).toBe(sent.alerts.top.length);
  });

  it("sends nothing about investing in the money edition, and everything else", async () => {
    state.investments = false;
    try {
      const sent = await read();
      for (const part of ["investments", "dividends", "trading"]) expect(sent).not.toHaveProperty(part);
      expect(sent).toMatchObject({ unconverted: ["CHF"], budget: { left: 259.75 } });
    } finally {
      state.investments = true;
    }
  });
});
