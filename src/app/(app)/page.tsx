import { subscriptionCountText } from "@/lib/i18n/systemText";
import { transactionDescription, transactionTypeLabel } from "@/lib/i18n/systemText";
import { currentInvestments } from "@/actions/releaseEdition";
import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import MoneyOverview from "@/components/MoneyOverview";
import ArrangeOrder from "@/components/ArrangeOrder";
import { inSavedOrder } from "@/actions/orderStore";
import { textForRequest } from "@/actions/pageLanguage";
import ResponsiveTable from "@/components/ResponsiveTable";
import { listAccountsWithState } from "@/actions/accounts";
import { listTransactions } from "@/actions/transactions";
import { getNetWorth } from "@/actions/networth";
import { getAccountPlatformTotals } from "@/actions/platformTotals";
import { getSubscriptionTotals } from "@/actions/subscriptions";
import { getRates } from "@/actions/fx";
import { sumInBase, toBase } from "@/lib/fx";
import { Money } from "@/components/PrivacyContext";
import AccountsCard, { type AccountRow } from "@/components/AccountsCard";
import NetWorthChart from "@/components/NetWorthChart";
import DonutChart from "@/components/DonutChart";
import Section from "@/components/Section";
import FlowBars from "@/components/FlowBars";
import { getAccountComposition, getMonthShape, getPortfolioItems } from "@/actions/dashboard";
import { portfolioSummary } from "@/lib/portfolio/positionView";
import { listPurposes } from "@/actions/purpose";
import { listGoalsByPriority } from "@/actions/distribute";
import { getTotalNetWorthOverTime } from "@/actions/analytics";
import { RECORDED_VALUE_COPY } from "@/lib/accounting/recordedHistory";
import Link from "next/link";
import TryQuickEntry from "@/components/TryQuickEntry";
import { availableFromAccount, explainFree, splitPortfolioCash } from "@/lib/accounting/unallocated";
import { getFavouriteCurrencies, getDashboardCurrency } from "@/actions/settings";
import { resolveDisplayCurrency } from "@/lib/fx/favourites";
import CurrencySwitch from "@/components/CurrencySwitch";
import Explain from "@/components/Explain";
import MonthCloseNotice from "@/components/MonthCloseNotice";
import SimpleOverview from "@/components/SimpleOverview";
import MobileFold from "@/components/MobileFold";
import DueSubscriptionCharges from "@/components/DueSubscriptionCharges";
import { getDueSubscriptionCharges } from "@/actions/subscriptionCharges";
import { getKeptForBudgets } from "@/actions/budgets";
import { getMonthAhead } from "@/actions/monthAhead";
import MonthAheadCard from "@/components/MonthAheadCard";
import ComputerHome from "@/components/ComputerHome";
import { listBudgets } from "@/actions/budgets";
import { listExpected } from "@/actions/expected";
import { listSubscriptions } from "@/actions/subscriptions";

/** What each main figure counts, in a sentence or two; `Explain` translates them. */
const EXPLAIN = {
  worth: "Everything you own minus what you owe, each amount counted once: a broker's balance already contains its ETFs, so they are not added again.",
  investments: "The part a market can reprice: ETFs, shares, crypto. It is a slice of your net worth, not money on top of it. Positions with no known cost are left out of the gain.",
  available: "What you could spend today: without what goals and budgets keep, what a broker holds as margin, and the cash you marked as waiting to be invested.",
  reserved: "What your goals hold and what your budgets still have to spend this period. Nothing has moved; the money is only spoken for.",
  month: "What came in minus what went out since the 1st. Transfers between your accounts and money moved into investments are left out.",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ currency?: string }>;
}) {
  const investmentsEnabled = await currentInvestments();
  const language = await currentLanguage();
  const { locale: numberLocale } = formatFor(language);
  if (!investmentsEnabled) return <MoneyOverview />;
  const uiText = await textForRequest();
  /**
   * Reading the same money in another currency.
   *
   * Display only: `base` stays what every total is stored and compared in, so
   * switching here converts what you see and changes nothing the app keeps.
   * Anything not on the favourites list falls back to the base rather than
   * rendering nulls for a currency with no rate.
   */
  const [{ currency: requestedCurrency }, favouriteCurrencies, savedDashboardCurrency] =
    await Promise.all([searchParams, getFavouriteCurrencies(), getDashboardCurrency()]);
  const [accounts, due] = await Promise.all([listAccountsWithState(), getDueSubscriptionCharges()]);
  const recentTxData = await listTransactions(8);
  const recentTx = recentTxData.rows;
  // Every money total on this page comes from one place — see
  // src/lib/accounting/networth.ts for why.
  const nw = await getNetWorth();
  const rates = await getRates();
  // What everything is stored and compared in.
  const storedBase = nw.baseCurrency;
  // What this page renders in, which may differ and says so.
  /**
   * The URL wins over the saved preference, which wins over the base.
   *
   * So the setting decides what you see every day, and a link can still show
   * you the same page in another currency without changing anything.
   */
  const display = resolveDisplayCurrency(
    requestedCurrency ?? savedDashboardCurrency,
    favouriteCurrencies,
    storedBase
  );

  /**
   * Converted once, at the boundary between "what the app stores" and "what
   * this page shows".
   *
   * Every action returns figures in the stored base currency. Threading a
   * display currency through all of them would have meant changing a dozen
   * call sites and missing one — which is exactly what happened: Net Worth was
   * rendered as euros carrying a dollar sign, while Free Cash converted
   * correctly because the page happened to compute it itself. Mislabelling a
   * total is worse than not converting it.
   */
  const inDisplay = (amount: number): number =>
    toBase(amount, storedBase, rates, display) ?? amount;

  // Figures the page converts from an account's own currency already target
  // the display currency directly; `base` below is only for those.
  const base = display;
  const platformTotals = await getAccountPlatformTotals();

  const [composition, month, purposes, netWorthSeries, ranked, portfolioItems] = await Promise.all([
    getAccountComposition(),
    getMonthShape(),
    listPurposes(),
    getTotalNetWorthOverTime(),
    listGoalsByPriority(),
    // The same list the Investments page reads, so the two cannot disagree.
    getPortfolioItems(),
  ]);

  /**
   * Most important first, not biggest first.
   *
   * Sorting by value showed whichever goal happened to hold the most, which is
   * usually the one you've already finished. Your ranking says which ones you
   * still care about.
   */
  const totalsById = new Map(purposes.purposes.map((p) => [p.id, p]));
  const topBuckets = ranked
    .map((g) => totalsById.get(g.id))
    .filter((p): p is NonNullable<typeof p> => p !== undefined)
    .slice(0, 5);
  const bucketTotalValue = purposes.purposes.reduce((s, p) => s + p.totals.total, 0);
  const totalFloating = composition.reduce((s, c) => s + c.composition.floating, 0);

  /**
   * The unrealised gain, read from the arbiter rather than recomputed.
   *
   * `portfolioSummary` works from the same items the Investments table renders,
   * which is the whole reason it exists. Summing it out of the per-account
   * composition instead gave 0,00 € against the 25,00 € that page showed — the
   * composition only sees manual holdings on accounts whose positions count on
   * top, and everything synced was invisible to it.
   *
   * `costUnknown` is market-exposed value whose cost nobody states, so it
   * contributes no gain. Carried through so the card can say the figure is
   * partial instead of presenting a subset as the whole.
   */
  const portfolio = portfolioSummary(portfolioItems.items);
  const totalPnl = {
    value: portfolio.pnl,
    costUnknown: portfolio.costUnknown,
  };

  /**
   * Flattened for the client component: a Map can't cross the boundary, and
   * the filters need a comparable value per row rather than a raw balance in
   * whatever currency the account happens to use.
   */
  const compositionById = new Map(composition.map((c) => [c.id, c.composition]));

  const accountRows: AccountRow[] = accounts.map((a) => {
    const p = platformTotals.get(a.id);
    // For a connected account, `balance` is the account's own value — show what's
    // really on the platform (equity + spot).
    const displayValue = p ? p.total : a.balance;
    const comp = compositionById.get(a.id);
    return {
      // How much of this account the market can move. Shown in parentheses so
      // the headline figure never hides how much of it isn't guaranteed.
      floating: comp?.floating ?? 0,
      id: a.id,
      name: a.name,
      institution: a.institution,
      accountType: a.accountType,
      currency: a.currency,
      displayValue,
      baseValue: toBase(displayValue, a.currency, rates, base),
      /**
       * Free means committed to nothing.
       *
       * A connected account used to report the platform's available margin and
       * stop there, silently ignoring bucket allocations — so an emergency fund
       * held on an exchange read as spendable money. Both deductions now apply,
       * to synced and manual accounts alike.
       */
      // The share of this account's spare cash that is investing money, which
      // the dashboard's free-cash figure must not include.
      portfolioCashPercent: a.portfolioCashPercent === null ? null : Number(a.portfolioCashPercent),
      free: a.free,
      freeExplained: explainFree(a.freeView, a.currency, uiText, language),
      marginUsed: p?.marginUsed ?? 0,
      /**
       * Everything converted once, here, so the card never mixes currencies.
       * A dollar figure beside a euro total is unreconcilable by eye, and this
       * is the page people check first.
       */
      // The same figure the row above states, converted — not the platform's
      // raw `available`, which is free of margin but not of bucket allocations
      // and so quietly re-offered money already promised to a goal.
      freeInBase: toBase(a.free, a.currency, rates, base) ?? undefined,
      equityInBase: toBase(p?.equity ?? 0, a.currency, rates, base) ?? undefined,
      spotInBase: toBase(p?.spot ?? 0, a.currency, rates, base) ?? undefined,
      pnlInBase: toBase(p?.unrealizedPnl ?? 0, a.currency, rates, base) ?? undefined,
      // Account value minus what the venue says you can trade with.
      inTrade:
        p === undefined
          ? undefined
          : toBase(Math.max(0, p.equity + p.spotOnTop - p.available), a.currency, rates, base) ??
            undefined,
      connected: p !== undefined,
      equity: p?.equity ?? 0,
      spot: p?.spot ?? 0,
      spotOnTop: p?.spotOnTop ?? 0,
      unrealizedPnl: p?.unrealizedPnl ?? 0,
      baseCurrency: base,
    };
  });

  const unconverted = nw.unconverted;
  const totalFree = sumInBase(
    /**
     * Only the part you could actually live on.
     *
     * Cash waiting in a broker to buy something is free in the sense that
     * nothing holds it, and not free in the sense that matters when you ask
     * "can I afford this?". Each account says what share of its spare cash is
     * investing money; that share is excluded here and reported separately.
     */
    accountRows.map((a) => ({
      amount: availableFromAccount({ balance: a.displayValue, free: a.free, portfolioCashPercent: a.portfolioCashPercent ?? null }),
      currency: a.currency,
    })),
    rates,
    base
  ).total;

  /**
   * What the budgets still have to spend this period is not free to spend:
   * 700 in the bank with 300 budgeted for food is 400 free, whether or not
   * the shopping has happened yet. It is counted with the reserved money
   * instead, below.
   */
  const budgetReserve = await getKeptForBudgets();
  const keptForBudgets = inDisplay(budgetReserve.total);
  const freeToSpend = Math.max(0, Math.round((totalFree - keptForBudgets) * 100) / 100);

  /** The rest of the month — what is due to leave and to arrive — in the currency shown. */
  const ahead = await getMonthAhead();
  const aheadShown = {
    ...ahead,
    subscriptions: { ...ahead.subscriptions, total: inDisplay(ahead.subscriptions.total) },
    bills: { ...ahead.bills, total: inDisplay(ahead.bills.total) },
    budgets: { ...ahead.budgets, total: inDisplay(ahead.budgets.total) },
    comingIn: { ...ahead.comingIn, total: inDisplay(ahead.comingIn.total) },
    net: inDisplay(ahead.net),
  };

  const investingCash = sumInBase(
    accountRows.map((a) => ({
      amount: splitPortfolioCash(a.free, a.portfolioCashPercent ?? null).belongsToPortfolio,
      currency: a.currency,
    })),
    rates,
    base
  ).total;

  // Accounts that have never been told which they are. Worth naming: until
  // one is set, its cash is counted as spendable, and that may be wrong.
  const unsetCashShare = accountRows.filter(
    (a) => a.portfolioCashPercent === null && a.free > 0
  ).length;
  const totalAllocated = sumInBase(
    accounts.map((a) => ({ amount: a.allocated, currency: a.currency })),
    rates,
    base
  ).total;

  /**
   * The month's flows, from the month — not from the eight rows shown below.
   *
   * These were filtered out of `recentTx`, which is `listTransactions(8)`: a
   * list built for the "Recent transactions" table at the bottom of the page.
   * So "Net Cash Flow (month)" was the net of at most eight transactions, and
   * the more active the month the more wrong it got — silently, because a
   * plausible small number is exactly what you would expect to see there.
   *
   * `getMonthShape` already reads the whole month and converts every row to the
   * base currency, which the reduce also wasn't doing: transactions carry their
   * own currency and were being added together regardless.
   */
  const income = month.flows.income.total;
  const expenses = month.flows.expenses.total;

  const warnings = accounts.filter((a) => a.state !== "RECONCILED");

  /**
   * The floor under monthly spending. A forecast of charges, NOT money that has
   * moved — it sits beside the cash-flow figure rather than inside it, because
   * the charges themselves already arrive as transactions.
   */
  const subs = await getSubscriptionTotals();

  const [budgets, subscriptions, expected] = await Promise.all([
    listBudgets().then((listed) => inSavedOrder("budgets", listed.items, (b) => b.id)),
    listSubscriptions(),
    listExpected(),
  ]);

  const blocks = await inSavedOrder("dashboard", [
    { id: "networth", label: uiText(RECORDED_VALUE_COPY.overTime), node: <>
      {/* Open by default: this is the shape of the whole thing at a glance. */}
      <Section
        title={RECORDED_VALUE_COPY.overTime}
        persistKey="Net worth over time"
        defaultOpen
        summary={<Link href="/analytics" className="text-xs text-[var(--accent-text)]">{uiText("More charts →")}</Link>}
      >
        {/* The series is stored in the base currency, so every point converts
            with the same helper the cards use — a chart labelled in dollars
            drawing euro values would be the same mislabelling, just harder to
            notice. */}
        <p className="text-xs text-[var(--muted)] mb-3">{uiText(RECORDED_VALUE_COPY.note)}</p>
        <NetWorthChart
          data={netWorthSeries.map((p) => ({ ...p, netWorth: inDisplay(p.netWorth) }))}
          currency={base}
        />
      </Section>
    </> },
    { id: "month-goals", label: `${uiText("This month")} · ${uiText("Goals")}`, node: <>
      {/* This month, split into what's already decided and what isn't. A single
          expenses figure can't answer "how much of this month is settled?". */}
      <div className="space-y-6">
        <Section title="This month" defaultOpen essential summary={<Link href="/transactions" className="text-xs text-[var(--accent-text)]">{uiText("Open →")}</Link>}>
          <FlowBars
            shape={{
              flows: {
                ...month.flows,
                committedNet: inDisplay(month.flows.committedNet),
                discretionary: inDisplay(month.flows.discretionary),
                income: {
                  ...month.flows.income,
                  total: inDisplay(month.flows.income.total),
                  fixed: inDisplay(month.flows.income.fixed),
                  variable: inDisplay(month.flows.income.variable),
                  unclassified: inDisplay(month.flows.income.unclassified),
                  // A percentage is already unit-free; converting it would be
                  // the bug this whole change is about, in reverse.
                  fixedPercent: month.flows.income.fixedPercent,
                },
                expenses: {
                  ...month.flows.expenses,
                  total: inDisplay(month.flows.expenses.total),
                  fixed: inDisplay(month.flows.expenses.fixed),
                  variable: inDisplay(month.flows.expenses.variable),
                  unclassified: inDisplay(month.flows.expenses.unclassified),
                  fixedPercent: month.flows.expenses.fixedPercent,
                },
              },
              unclassified: month.unclassified.map((u) => ({
                ...u,
                amount: inDisplay(u.amount),
              })),
            }}
            currency={base}
          />
        </Section>

        {/* On a computer they are in the columns above, with their bars. */}
        <div className="phone-only">
        <Section
          title="Goals"
          defaultOpen
          summary={
            <>
              {topBuckets.length} · <Money value={inDisplay(bucketTotalValue)} currency={base} />{" · "}
              <Link href="/buckets" className="text-[var(--accent-text)]">{uiText("Open →")}</Link>
            </>
          }
        >
          {topBuckets.length === 0 ? (
            <div className="text-xs text-[var(--muted)] py-4 text-center">{uiText("No buckets yet.")}{" "}
              <Link href="/buckets" className="text-[var(--accent-text)]">{uiText("Create one")}</Link>
            </div>
          ) : (
            <div className="space-y-3">
              {topBuckets.map((b) => (
                <div key={b.id}>
                  <div className="flex justify-between items-baseline text-xs mb-1">
                    <Link href={`/buckets/${b.id}`} className="hover:underline">
                      <span translate="no">{b.name}</span>
                    </Link>
                    <span className="text-[var(--muted)]">
                      <Money value={inDisplay(b.totals.total)} currency={base} />
                      {b.progress.percent !== null && ` · ${b.progress.percent.toFixed(0)}%`}
                    </span>
                  </div>
                  {b.progress.percent !== null && (
                    <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden relative">
                      <div
                        className="h-full"
                        style={{
                          width: `${Math.min(100, b.progress.percent)}%`,
                          background: b.progress.reached ? "var(--green)" : "var(--accent)",
                        }}
                      />
                      {/* Where the goal stands on guaranteed money alone — a goal
                          funded by an ETF is not the same as one funded by cash. */}
                      {b.progress.conservativePercent !== null &&
                        b.progress.conservativePercent < b.progress.percent && (
                          <div
                            className="absolute top-0 bottom-0 w-px bg-[var(--foreground)] opacity-50"
                            style={{ left: `${Math.min(100, b.progress.conservativePercent)}%` }}
                            title={uiText("{0}% guaranteed", { "0": b.progress.conservativePercent.toFixed(0) })}
                          />
                        )}
                    </div>
                  )}
                </div>
              ))}
              <Link href="/buckets" className="text-xs text-[var(--accent-text)] block pt-1">{uiText("All buckets →")}</Link>
            </div>
          )}
        </Section>
        </div>
      </div>
    </> },
    { id: "where", label: uiText("Where the money is"), node: <>
      <Section
        title="Where the money is"
        defaultOpen
        summary={
          <>
            {composition.length}{uiText(" accounts")}{totalFloating > 0 && (
              <>
                {" · "}
                <span className="text-[var(--amber)]">
                  <Money value={inDisplay(totalFloating)} currency={base} />{uiText(" variable")}</span>
              </>
            )}
            {" · "}
            <Link href="/accounts" className="text-[var(--accent-text)]">{uiText("Open →")}</Link>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-6">
          <div className="min-w-0">
            <DonutChart
              data={composition
                .filter((c) => c.composition.total > 0)
                .map((c) => ({ name: c.name, value: c.composition.total }))}
            />
          </div>
          <div className="min-w-0">
            <AccountsCard accounts={accountRows} />
          </div>
        </div>
      </Section>
    </> },
    { id: "recent", label: uiText("Recent transactions"), node: <>
      <Section title="Recent transactions" summary={uiText("{0} shown · {1}", { "0": recentTx.length, "1": recentTxData.baseCurrency })}>
        {recentTxData.approximate && <p className="text-xs text-[var(--muted)] mb-3">{uiText("Converted amounts use current exchange rates.")}</p>}
        {recentTxData.unconverted.length > 0 && <p className="text-xs text-[var(--amber)] mb-3">{recentTxData.unconverted.length}{uiText(" transaction(s) omitted because an exchange rate is missing. See all transactions for details.")}</p>}
        <div className="overflow-x-auto" role="region" aria-label={uiText("Recent transactions")} tabIndex={0}>
        <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table">
          <thead>
            <tr>
              <th>{uiText("Date")}</th>
              <th>{uiText("Description")}</th>
              <th>{uiText("Amount")}</th>
            </tr>
          </thead>
          <tbody>
            {recentTx.map((t) => (
              <tr key={t.id}>
                <td>{new Date(t.date).toLocaleDateString(numberLocale)}</td>
                <td><span translate="no">{transactionDescription(t.description,uiText) || t.categoryName || transactionTypeLabel(t.type,uiText)}</span></td>
                <td>
                  <Money value={Number(t.amount)} currency={recentTxData.baseCurrency} />
                </td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable></div>
        </div>
        <Link href="/transactions" className="text-xs text-[var(--accent-text)] block pt-3">{uiText("All transactions →")}</Link>
      </Section>
    </> }
  ], (block) => block.id);
  const currencySwitch = (
    <CurrencySwitch
      favourites={favouriteCurrencies}
      display={base}
      base={storedBase}
      hrefFor={(c) => `/?currency=${c}`}
    />
  );
  const investmentsCard = (
    <StatCard
      label={uiText("Investments")}
      simpleLabel="Investments"
      href="/investments"
      value={inDisplay(nw.portfolio)}
      floating={inDisplay(nw.floating)}
      pnl={{
        value: inDisplay(totalPnl.value),
        costUnknown: inDisplay(totalPnl.costUnknown),
      }}
      currency={base}
      explain={EXPLAIN.investments}
    />
  );
  const rateWarnings = <>
      {budgetReserve.unconverted > 0 && <p role="status" className="card p-3 text-xs text-[var(--amber)]">{uiText("Budget spending is incomplete because an exchange rate is missing. Free cash is an estimate. Refresh rates in Settings.")}</p>}
      {unconverted.length > 0 && (
        <div className="card p-4 border-l-2" style={{ borderLeftColor: "var(--amber)" }}>
          <div className="text-sm">{uiText("Some amounts could not be converted to EUR")}</div>
          <div className="text-xs text-[var(--muted)] mt-1">{uiText("No exchange rate for ")}{Array.from(new Set(unconverted.map((u) => u.currency))).join(", ")}{uiText(". Those balances — and any debt in the same currency, which would otherwise make net worth look higher than it is — are left out of the totals above rather than counted as if they were euros. Add a rate in")}{" "}
            <Link href="/settings" className="text-[var(--accent-text)]">{uiText("Settings")}</Link>
            .
          </div>
        </div>
      )}
  </>;

  const nextSubscription = subscriptions.filter((sub) => sub.active && sub.nextChargeOn).sort((a, b) => a.nextChargeOn!.getTime() - b.nextChargeOn!.getTime())[0];
  /** What the computer's main card splits the total into. Debts only when there are any. */
  const figures = [
    { id: "cash", label: "Cash", value: inDisplay(nw.cash), href: "/accounts" },
    { id: "available", label: "Available", value: freeToSpend, href: "/accounts" },
    { id: "reserved", label: "Reserved", value: inDisplay(totalAllocated) + keptForBudgets, href: "/buckets" },
    ...(nw.owed > 0 ? [{ id: "owed", label: "What you owe", value: inDisplay(nw.owed), href: "/liabilities" }] : []),
  ];
  const computer = (
    <ComputerHome
      t={uiText} locale={numberLocale} currency={base} worth={inDisplay(nw.total)} figures={figures}
      series={netWorthSeries} monthNet={income > 0 || expenses > 0 ? inDisplay(income - expenses) : null}
      worthNote={<Explain title={uiText("Net Worth")} body={[EXPLAIN.worth, `${uiText("Available")}: ${uiText(EXPLAIN.available)}`, `${uiText("Reserved")}: ${uiText(EXPLAIN.reserved)}`]}><span className="text-xs underline">{uiText("what is this?")}</span></Explain>}
      recent={recentTx.slice(0, 6)} recentCurrency={recentTxData.baseCurrency}
      recentNote={recentTxData.unconverted.length > 0 && <p className="text-xs text-[var(--amber)]">{recentTxData.unconverted.length}{uiText(" transaction(s) omitted because an exchange rate is missing. See all transactions for details.")}</p>}
      budgets={budgets.map((b) => ({ ...b, spent: inDisplay(b.spent), available: inDisplay(b.available), remaining: inDisplay(b.remaining) }))}
      incomplete={budgets.some((b) => b.unconverted > 0)}
      goals={topBuckets.map((b) => ({ id: b.id, name: b.name, total: inDisplay(b.totals.total), target: b.progress.target === null ? null : inDisplay(b.progress.target) }))}
      nextCharge={nextSubscription ? { name: nextSubscription.name, on: nextSubscription.nextChargeOn!, amount: nextSubscription.amount, currency: nextSubscription.currency } : null}
      late={expected.rows.filter((row) => row.overdue).slice(0, 2)}
      canSend={accounts.length > 1} hasAccounts={accounts.length > 0}
      headExtra={currencySwitch}
      notices={<><MonthCloseNotice />{rateWarnings}<DueSubscriptionCharges charges={due.charges} accounts={due.accounts} compact titleId="computer-due-charges" /></>}
      aside={investmentsCard}
    />
  );

  return (
    <div className="space-y-8 page-wide">
      <div className="desktop-only">{computer}</div>
      <div className="phone-only space-y-8">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-semibold">{uiText("Dashboard")}</h1>
        {currencySwitch}
      </div>

      {/* Only when a subscription has fallen due and nobody has answered it. */}
      <DueSubscriptionCharges charges={due.charges} accounts={due.accounts} compact />

      <MonthCloseNotice />
      <SimpleOverview>
        <StatCard
          label={uiText("Net Worth")}
          simpleLabel="Net worth"
          href="/accounts"
          value={inDisplay(nw.total)}
          floating={inDisplay(nw.floating)}
          pnl={{
            value: inDisplay(totalPnl.value),
            costUnknown: inDisplay(totalPnl.costUnknown),
          }}
          currency={base}
          // Through <Money>, so privacy mode hides these as it hides the figure above.
          // Also the money nothing has claimed (the Free Cash figure), so the first
          // card answers both "what do I have" and "what can I still use".
          note={
            <>
              {nw.portfolio > 0 && (
                <span className="block">
                  {uiText("Cash")} <Money value={inDisplay(nw.cash)} currency={base} /> + {uiText("Investments")}{" "}
                  <Money value={inDisplay(nw.portfolio)} currency={base} />
                </span>
              )}
              <span className="block text-xs">
                {uiText("Available")} <Money value={freeToSpend} currency={base} />
              </span>
            </>
          }
          explain={EXPLAIN.worth}
        />
        <div className="overview-secondary">
        {investmentsCard}
        </div>
        <StatCard
          label={uiText("Free Cash")}
          simpleLabel="Available to spend"
          href="/accounts"
          value={freeToSpend}
          currency={base}
          explain={EXPLAIN.available}
          note={
            investingCash > 0 ? (
              <>
                <Money value={investingCash} currency={base} />
                {uiText(" more is investing cash")}
              </>
            ) : unsetCashShare > 0 ? (
              uiText(
                unsetCashShare === 1
                  ? "{0} account hasn't said if this is investing money"
                  : "{0} accounts haven't said if this is investing money",
                { "0": unsetCashShare }
              )
            ) : undefined
          }
        />
        <div className="overview-secondary">
        <StatCard
          label={uiText("Allocated Cash")}
          simpleLabel="Reserved money"
          href="/buckets"
          value={inDisplay(totalAllocated) + keptForBudgets}
          currency={base}
          explain={EXPLAIN.reserved}
        />
        </div>
        <StatCard
          label={uiText("Net Cash Flow (month)")}
          simpleLabel="Monthly cash flow"
          href="/transactions"
          value={inDisplay(income - expenses)}
          currency={base}
          explain={EXPLAIN.month}
        />
      </SimpleOverview>

      <nav className="simple-only simple-dashboard-actions" aria-label={uiText("Everyday tasks")}>
        <Link href="/accounts">{uiText("View accounts ")}<span aria-hidden="true">→</span></Link>
        <Link href="/transactions">{uiText("View transactions ")}<span aria-hidden="true">→</span></Link>
        <Link href="/budgets">{uiText("Budgets ")}<span aria-hidden="true">→</span></Link>
        <Link href="/savings">{uiText("Savings ")}<span aria-hidden="true">→</span></Link>
        <Link href="/expected">{uiText("Coming in")} <span aria-hidden="true">→</span></Link>
        <TryQuickEntry kind="transfer" label="Send money" className="simple-dashboard-action" />
      </nav>
      </div>

      <MonthAheadCard ahead={aheadShown} currency={base} />

      {subs.activeCount > 0 && (
        <div className="card p-3 text-xs flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[var(--muted)]">
            <span className="text-[var(--foreground)]"><Money value={inDisplay(subs.monthly)} currency={base} /></span>{uiText(" a month is already committed across ")}{subscriptionCountText(subs.activeCount, true, uiText)} — <Money value={inDisplay(subs.yearly)} currency={base} />{uiText(" a year. Not counted in the figures above; those charges arrive as normal transactions.")}</span>
          <Link href="/subscriptions" className="text-[var(--accent-text)] whitespace-nowrap">{uiText("Review")}</Link>
        </div>
      )}

      {(budgetReserve.unconverted > 0 || unconverted.length > 0) && <div className="phone-only space-y-8">{rateWarnings}</div>}
      {warnings.length > 0 && (
        <div className="card p-4 space-y-2">
          <div className="text-sm font-medium">{uiText("Attention")}</div>
          {warnings.map((a) => (
            <div key={a.id} className="text-sm text-[var(--muted)] flex items-center justify-between">
              <span>
                {a.state === "OVERALLOCATED" ? "⚠️" : "🕒"} <span translate="no">{a.name}</span> — {a.state === "OVERALLOCATED" ? uiText("overallocated by €{0}", { "0": a.overallocatedBy.toFixed(2) }) : uiText("balance is stale")}
              </span>
              <Link href={`/accounts/${a.id}`} className="text-[var(--accent-text)] text-xs">{uiText("Reconcile")}</Link>
            </div>
          ))}
        </div>
      )}

      <MobileFold simpleOnly title="Details, charts and goals" persistKey="simple-dashboard-details" className="space-y-8">
      {/* Blocks in the order the person arranged (Arrange), else this one. */}
      <div className="flex justify-end"><ArrangeOrder list="dashboard" title="Dashboard" items={blocks.map((block) => ({ id: block.id, label: block.label }))} /></div>
      {/* A computer has the latest entries in the columns above. */}
      {blocks.map((block) => <div key={block.id} className={block.id === "recent" ? "phone-only" : undefined}>{block.node}</div>)}
      </MobileFold>
    </div>
  );
}

/**
 * The parentheses hold the unrealised gain or loss on the market-exposed part.
 *
 * They used to hold `floating` — how much of the total isn't guaranteed — which
 * is a founding principle of this app and is still shown, moved to the line
 * below. It was replaced because on a portfolio that is entirely invested the
 * two numbers are identical, and `1 000,00 € (1 000,00 €)` says nothing at all.
 *
 * `pnl.costUnknown` is market-exposed value whose cost nobody states — a synced
 * exchange balance reports what it is worth and never what it was bought for.
 * It contributes no gain, so when it is above zero the figure covers only part
 * of the portfolio and the card says so. A gain that quietly leaves positions
 * out is the confident-but-incomplete number this codebase keeps removing.
 */
async function StatCard({
  label,
  simpleLabel,
  value,
  floating,
  pnl,
  currency = "EUR",
  note,
  explain,
  href,
}: {
  label: string;
  simpleLabel?: string;
  value: number;
  floating?: number;
  pnl?: { value: number; costUnknown: number };
  currency?: string;
  note?: React.ReactNode;
  /** What this figure counts, shown on hover or keyboard focus. */
  explain?: string | string[];
  /** The page this figure comes from: the whole card opens it, and "what is this?" stays its own tap. */
  href?: string;
}) {
  const uiText = await textForRequest();
  const showFloating = floating !== undefined && floating > 0;
  /**
   * Nothing measurable means nothing to show. A P&L of exactly zero while some
   * of the portfolio has no cost basis is not a flat portfolio — it is a sum
   * over the part that could be measured, which was empty.
   */
  const showPnl = pnl !== undefined && !(pnl.value === 0 && pnl.costUnknown > 0);
  const up = showPnl && pnl.value >= 0;

  const card = (
    <div className={`card p-4 h-full ${href ? "card-link" : ""}`}>
      {href && <Link href={href} className="card-link-target" aria-label={label} />}
      <div className="text-xs text-[var(--muted)] mb-1"><span className={simpleLabel ? "complex-visible" : undefined}>{uiText(label ?? "")}</span>{simpleLabel && <span className="simple-only">{uiText(simpleLabel ?? "")}</span>}</div>
      <div className="text-xl font-semibold">
        <Money value={value} currency={currency} />
        {showPnl && (
          <span
            className="text-sm font-normal"
            style={{ color: up ? "var(--green)" : "var(--red)" }}
          >
            {" "}
            ({up ? "+" : "−"}
            <Money value={Math.abs(pnl.value)} currency={currency} />)
          </span>
        )}
      </div>
      {showPnl && (
        <div className="text-xs text-[var(--muted)] mt-1">{uiText(up ? "in parentheses: unrealised gain" : "in parentheses: unrealised loss")}
          {pnl.costUnknown > 0 && (
            <span style={{ color: "var(--amber)" }}>
              {" "}{uiText("· partial, ")}<Money value={pnl.costUnknown} currency={currency} />{uiText(" of it has no recorded cost")}</span>
          )}
        </div>
      )}
      {/* The founding distinction, kept: how much of this a market can move. */}
      {showFloating && (
        <div className="text-xs text-[var(--muted)] mt-1">
          <span className="text-[var(--amber)]">
            <Money value={floating} currency={currency} />
          </span>{" "}{uiText("not guaranteed")}</div>
      )}
      {note && <div className="text-xs text-[var(--muted)] mt-1">{note}</div>}
      {explain && !href && (
        <div className="text-xs mt-1" style={{ color: "var(--accent-text)" }}>{uiText("what is this?")}</div>
      )}
      {explain && href && (
        <div className="above-card-link mt-1">
          <Explain title={label} body={explain}>
            <div className="text-xs" style={{ color: "var(--accent-text)" }}>{uiText("what is this?")}</div>
          </Explain>
        </div>
      )}
    </div>
  );

  if (!explain || href) return card;
  return (
    <Explain title={label} body={explain}>
      {card}
    </Explain>
  );
}
