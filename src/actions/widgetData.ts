import { currentInvestments } from "@/actions/releaseEdition";
import { textForRequest } from "@/actions/pageLanguage";
import { currentLanguage } from "@/actions/language";
import { localeOf } from "@/lib/i18n/languages";
import { getNetWorth } from "@/actions/networth";
import { getTotalNetWorthOverTime } from "@/actions/analytics";
import { getAccountComposition, getMonthShape, getPortfolioItems } from "@/actions/dashboard";
import { getDividendOverview } from "@/actions/dividends";
import { listAllPositions, listConnections } from "@/actions/connections";
import { getRates } from "@/actions/fx";
import { leftOut, openTotals, resultInBase } from "@/lib/trading/openTotals";
import { groupItems, hasPnl, portfolioSummary } from "@/lib/portfolio/positionView";
import { symbolLabel } from "@/lib/portfolio/symbolNames";
import { getSymbolNames } from "@/actions/symbolNames";
import { tagLabel } from "@/lib/portfolio/tags";
import { downsample, movers, topPositions, topSlices } from "@/lib/widgets/summary";

import { requireServerSession } from "./requestSession";
import { privateSnapshot } from "./privateSnapshot";
import { withWork } from "./workGate";
import type { Language } from "@/lib/i18n/languages";
import { recordedHistory } from "@/lib/accounting/recordedHistory";

import { db } from "@/db/client";
import { subscriptionCharges } from "@/db/schema";
import { listBudgets } from "./budgets";
import { listBillOccurrences } from "./bills";
import { listSubscriptions } from "./subscriptions";
import { pageAlerts } from "./alertData";
import { shouldNotify } from "@/lib/alerts/rules";
import { monthBudgetLine } from "@/lib/ui/phoneSummary";
import { upcomingPayments } from "@/lib/widgets/upcoming";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Bills and subscription charges of the next month, leaving out what was already answered. */
async function nextPayments() {
  const [bills, subs, charges] = await Promise.all([
    listBillOccurrences(),
    listSubscriptions(),
    db.select({ id: subscriptionCharges.subscriptionId, dueOn: subscriptionCharges.dueOn }).from(subscriptionCharges),
  ]);
  return upcomingPayments(bills, subs, new Set(charges.map((c) => `${c.id}|${c.dueOn}`)), new Date());
}

/**
 * Figures for the Android app's home-screen widgets and quick settings tile.
 *
 * Behind the session cookie like every page (see src/proxy.ts): the app sends
 * the cookie its WebView holds, so a phone that is not logged in gets the login
 * redirect and the widget says so instead of showing anything. Everything is in
 * the base currency and comes from the same actions the pages render.
 */
async function calculateWidget(investmentsEnabled: boolean, language: Language) {
  const uiText = await textForRequest();
  const [nw, series, composition, month, budgets, due, attention] = await Promise.all([
    getNetWorth(), getTotalNetWorthOverTime(), getAccountComposition(), getMonthShape(),
    listBudgets(), nextPayments(), pageAlerts(),
  ]);
  const now = new Date();
  const income = month.flows.income.total, expenses = month.flows.expenses.total;
  const chart = downsample(series.map((p) => ({ date: p.date, value: p.netWorth })), 60);
  const line = monthBudgetLine(budgets.items, now);
  const monthly = budgets.items.filter((b) => b.period === "monthly" && b.watching);
  const alerts = attention.alerts.filter(shouldNotify);
  const base = nw.baseCurrency;

  const money = {
    currency: base,
    updatedAt: now.toISOString(),
    netWorth: round2(nw.total),
    /** Currencies with no exchange rate, whose balances are in neither the total nor `where`. */
    unconverted: [...new Set(nw.unconverted.map((u) => u.currency))].sort(),
    series: chart,
    history: recordedHistory(chart),
    where: topSlices(composition.map((c) => ({ name: c.name, value: c.composition.total })), 4, uiText("Other")),
    month: {
      label: now.toLocaleDateString(localeOf(language), { month: "long" }),
      income: round2(income),
      expenses: round2(expenses),
      net: round2(income - expenses),
      unconverted: month.unconverted,
    },
    /** "You can still spend", from the function the home screen reads. Null without a monthly budget. */
    budget: line && {
      ...line,
      incomplete: monthly.some((b) => b.unconverted > 0),
      others: budgets.items.some((b) => b.period !== "monthly"),
    },
    due: due.slice(0, 8),
    dueCount: due.length,
    /** What the phone's notifications would say. Null when it could not be read, which is not "nothing". */
    alerts: attention.unavailable || attention.retryAfter
      ? null
      : { count: alerts.length, top: alerts.slice(0, 8).map((a) => ({ title: uiText(a.title), severity: a.severity })) },
  };
  if (!investmentsEnabled) return money;

  const [portfolio, dividends, open, connections, rates, names] = await Promise.all([
    // The same list and summary the Investments page shows.
    getPortfolioItems(),
    getDividendOverview(),
    // The same rows and totals as the Open positions page.
    listAllPositions(),
    listConnections(),
    getRates(),
    getSymbolNames(),
  ]);
  // The same totals as the Open positions page, from the same function.
  const trading = openTotals(open, connections, rates, base);

  const invested = portfolioSummary(portfolio.items);
  const measuredItems = portfolio.items.map((i) => ({
    name: symbolLabel(i.symbol, names),
    value: i.value,
    pnl: i.pnl,
    measured: hasPnl(i) && !i.costUnknown && !i.atCost,
  }));

  const thisYear = dividends.byYear.find((y) => y.year === now.getFullYear());
  const next = dividends.upcoming[0];

  return {
    ...money,
    investments: {
      value: round2(invested.floating + invested.stable),
      pnl: invested.pnl,
      pnlPercent: invested.pnlPercent,
      /** Value whose cost nobody states: in `value`, and in neither figure above. */
      costUnknown: invested.costUnknown,
      count: portfolio.items.length,
      // Every position: the widget scrolls.
      top: topPositions(measuredItems),
      allocation: topSlices(
        groupItems(portfolio.items, "assetType").map((g) => ({
          name: uiText(g.key === "—" ? "Untagged" : tagLabel(g.key, "assetType") ?? g.key),
          value: g.value,
        })),
        4,
        uiText("Other")
      ),
      movers: movers(measuredItems, 5),
    },
    dividends: {
      any: dividends.hasAny,
      total: round2(dividends.totalAll),
      distributions: dividends.totalDistributions,
      interest: dividends.totalInterest,
      unconverted: dividends.unconverted,
      thisYear: round2(thisYear?.total ?? 0),
      paymentsThisYear: thisYear?.payments ?? 0,
      next: next
        ? { name: next.instrumentName ?? next.ticker, month: next.date.toISOString() }
        : null,
    },
    trading: {
      count: open.length,
      unrealized: trading.unrealized.total,
      margin: trading.margin.total,
      /** What the result above could not include, or null. The 0.7.0 app ignores it. */
      leftOut: leftOut(trading.unrealized, "position") ? uiText(leftOut(trading.unrealized, "position")!) : null,
      top: open
        .map((p) => ({ p, pnl: resultInBase(p, rates, base) }))
        // Largest move first; a result that could not be measured last.
        .sort((a, b) => (b.pnl === null ? -1 : Math.abs(b.pnl)) - (a.pnl === null ? -1 : Math.abs(a.pnl)))
        .slice(0, 8)
        .map(({ p, pnl }) => ({ name: p.coin, side: p.side, leverage: p.leverage, pnl })),
    },
  };
}

/** The edition/language variant comes only from the verified server context. */
export async function widgetSnapshot() {
  await requireServerSession();
  const investments = await currentInvestments();
  const language = await currentLanguage();
  return privateSnapshot(`widget:v3:${investments ? "full" : "money"}:${language.toLowerCase()}`, () => withWork("widget-work", () => calculateWidget(investments, language)));
}
