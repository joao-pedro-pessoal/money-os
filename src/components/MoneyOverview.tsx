import GetStarted from "./GetStarted";
import FirstAccount from "./FirstAccount";
import { currentUserId } from "@/actions/session";
import { listTransactions } from "@/actions/transactions";
import { currentInvestments } from "@/actions/releaseEdition";
import Link from "next/link";
import { textForRequest } from "@/actions/pageLanguage";
import { getNetWorth } from "@/actions/networth";
import { getAccountComposition, getMonthShape } from "@/actions/dashboard";
import { listAccountsWithState, listArchivedAccounts } from "@/actions/accounts";
import { listBudgets } from "@/actions/budgets";
import { listBucketsWithTotals } from "@/actions/buckets";
import { getTotalNetWorthOverTime } from "@/actions/analytics";
import { getDueSubscriptionCharges } from "@/actions/subscriptionCharges";
import { listSubscriptions } from "@/actions/subscriptions";
import { listExpected } from "@/actions/expected";
import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import TryQuickEntry from "./TryQuickEntry";
import { Money } from "./PrivacyContext";
import NetWorthChart from "./NetWorthChart";
import DueSubscriptionCharges from "./DueSubscriptionCharges";
import MonthCloseNotice from "./MonthCloseNotice";
import PageTabs from "./PageTabs";
import { analyticsTabs } from "@/lib/navigation";
import Section from "./Section";
import DonutChart from "./DonutChart";
import ProgressBars, { budgetTone } from "./ProgressBars";
import AccountQuick from "./AccountQuick";
import ArrangeOrder from "./ArrangeOrder";
import { inSavedOrder } from "@/actions/orderStore";
import { RECORDED_VALUE_COPY } from "@/lib/accounting/recordedHistory";
import PhoneHome from "./PhoneHome";
import ComputerHome from "./ComputerHome";
import { getRates } from "@/actions/fx";
import { getKeptForBudgets } from "@/actions/budgets";
import { getHomeCardFigures } from "@/actions/settings";
import { HOME_CARD_LABELS, type HomeCardFigure } from "@/lib/dashboard/homeCard";
import { sumInBase } from "@/lib/fx";
import { availableFromAccount } from "@/lib/accounting/unallocated";

/** Everyday money, using the same totals as the full edition. Never rewrites old data. */
export default async function MoneyOverview({ analytics = false }: { analytics?: boolean }) {
  const [investmentsEnabled, t, worth, month, accounts, budgets, goals, series, due, composition, subscriptions, recent, userId, coming, language] = await Promise.all([
    currentInvestments(), textForRequest(), getNetWorth(), getMonthShape(), listAccountsWithState(), listBudgets(),
    listBucketsWithTotals(), getTotalNetWorthOverTime(), getDueSubscriptionCharges(),
    getAccountComposition(), listSubscriptions(), listTransactions(6), currentUserId(), listExpected(), currentLanguage(),
  ]);
  const { locale } = formatFor(language);
  /** Every panel opens the page it summarises. */
  const openLink = (href: string) => <Link href={href} className="text-xs text-[var(--accent-text)]">{t("Open →")}</Link>;
  const accountCount = accounts.length || (await listArchivedAccounts()).length;
  // Nothing recorded anywhere yet: one question, instead of a page of zeros.
  if (!analytics && accountCount === 0 && recent.rows.length + recent.unconverted.length + budgets.items.length + goals.length + subscriptions.length + coming.rows.length === 0 && worth.owed === 0) {
    return <FirstAccount currency={worth.baseCurrency} />;
  }
  const activeSubscriptions = subscriptions.filter(sub => sub.active && sub.monthlyInBase !== null);
  const currency = worth.baseCurrency;
  /**
   * Available: the money nothing has claimed. The same sum as the full
   * dashboard's Free Cash: each account's free part (after buckets, without the
   * share marked as investing money), less any overdrawn balance, less what
   * budgets still have to spend.
   */
  const [rates, keptForBudgets, homeCard] = await Promise.all([getRates(), getKeptForBudgets(), getHomeCardFigures()]);
  const unclaimed = sumInBase(accounts.map(account => ({
    amount: availableFromAccount({ balance: account.balance, free: account.free, portfolioCashPercent: account.portfolioCashPercent === null ? null : Number(account.portfolioCashPercent) }),
    currency: account.currency,
  })), rates, currency).total;
  const available = Math.max(0, Math.round((unclaimed - keptForBudgets.total) * 100) / 100);
  /** The figures the person chose for under the total (Settings), each with where it comes from. */
  const figureValue: Record<HomeCardFigure, { value: number; href: string }> = {
    accounts: { value: worth.cash, href: "/accounts" },
    available: { value: available, href: "/accounts" },
    reserved: { value: Math.round((goals.reduce((sum, goal) => sum + goal.total, 0) + keptForBudgets.total) * 100) / 100, href: "/buckets" },
    coming: { value: coming.total, href: "/expected" },
    owed: { value: worth.owed, href: "/liabilities" },
  };
  const homeFigures = homeCard.map((id) => ({ id, label: HOME_CARD_LABELS[id], ...figureValue[id] }));
  const cards = [
    { label: "Net worth", value: worth.total, href: "/accounts" },
    { label: "Income", value: month.flows.income.total, href: "/transactions?direction=in" },
    { label: "Expenses", value: month.flows.expenses.total, href: "/analytics/spending" },
    { label: "This month", value: month.flows.income.total - month.flows.expenses.total, href: "/transactions" },
  ];
  // Three independent reads of saved orders: side by side, not one after another.
  const [budgetItems, goalItems, activeInOrder] = await Promise.all([
    inSavedOrder("budgets", budgets.items, budget => budget.id),
    inSavedOrder("buckets", goals, goal => goal.id),
    inSavedOrder("subscriptions", activeSubscriptions, sub => sub.id),
  ]);
  const blocks = await inSavedOrder("dashboard", [
    { id: "accounts", label: "Accounts", node: <>
    <Section title="Accounts" defaultOpen essential summary={<>{!analytics && <ArrangeOrder list="accounts" title="Accounts" items={accounts.map(account => ({ id: account.id, label: account.name }))} />} {openLink("/accounts")}</>}>
      {accounts.length === 0 ? <Link href="/accounts" className="btn">{t("Add account by hand")}</Link> : <>
        <DonutChart compact currency={currency} data={composition.filter(row => row.composition.total > 0).map(row => ({ name: row.name, value: row.composition.total }))} />
        <p className="text-xs text-[var(--muted)] mt-4">{t("Choose an account to set its balance or add an entry.")}</p>
        <ul className="divide-y divide-[var(--border)]">
          {accounts.map(account => <li key={account.id}>
            <AccountQuick canSend={accounts.length > 1} account={{ id: account.id, name: account.name, currency: account.currency, balance: account.balance }} className="flex w-full justify-between gap-3 py-3 min-h-11 text-left">
              <span translate="no">{account.name}</span><Money value={account.balance} currency={account.currency} />
            </AccountQuick>
          </li>)}
        </ul>
      </>}
    </Section>
    </> },
    { id: "coming", label: "Coming in", node: <>
    <Section title="Coming in" defaultOpen essential summary={openLink("/expected")}>
      {coming.rows.length === 0 ? <Link href="/expected" className="text-[var(--accent-text)]">{t("Add something coming in")}</Link> : <>
        <p className="text-xs text-[var(--muted)]">{t("Still coming, in total")}: <Money value={coming.total} currency={currency} /></p>
        <ul className="divide-y divide-[var(--border)]">
          {coming.rows.slice(0, 4).map(row => <li key={row.id}>
            <Link href="/expected" className="flex justify-between gap-3 py-3 min-h-11">
              <span className="min-w-0 truncate" translate="no">{row.name}</span>
              <span className="text-right shrink-0"><Money value={row.remaining} currency={row.currency} />{row.next && <span className={`block text-xs ${row.overdue ? "text-[var(--red)]" : "text-[var(--muted)]"}`}>{row.next.toLocaleDateString(locale)}</span>}</span>
            </Link>
          </li>)}
        </ul>
      </>}
    </Section>
    </> },
    { id: "budgets", label: "Budgets", node: <>
    <Section title="Budgets" defaultOpen essential summary={<>{!analytics && <ArrangeOrder list="budgets" title="Budgets" items={budgetItems.map(budget => ({ id: budget.id, label: budget.name }))} />} {openLink("/budgets")}</>}>
      <ProgressBars currency={currency} items={budgetItems.map(budget => ({ id: budget.id, name: budget.name, href: "/budgets", value: budget.spent, max: budget.available, tone: budgetTone(budget) }))} />
      <Link href="/budgets" className="inline-block mt-3 text-[var(--accent-text)]">{t("New budget")}</Link>
    </Section>
    </> },
    { id: "buckets", label: "Buckets", node: <>
    <Section title="Buckets" defaultOpen essential summary={<>{!analytics && <ArrangeOrder list="buckets" title="Buckets" items={goalItems.map(goal => ({ id: goal.id, label: goal.name }))} />} {openLink("/buckets")}</>}>
      <ProgressBars currency={currency} items={goalItems.map(goal => ({ id: goal.id, name: goal.name, href: `/buckets/${goal.id}`, value: goal.total, max: goal.targetAmount === null ? null : Number(goal.targetAmount) }))} />
      <Link href="/buckets" className="inline-block mt-3 text-[var(--accent-text)]">{t("Create bucket")}</Link>
    </Section>
    </> },
    { id: "subscriptions", label: "Subscriptions", node: <>
    <Section title="Subscriptions" defaultOpen essential summary={<>{!analytics && <ArrangeOrder list="subscriptions" title="Subscriptions" items={activeInOrder.map(sub => ({ id: sub.id, label: sub.name }))} />} {openLink("/subscriptions")}</>}>
      {activeSubscriptions.length === 0 ? <Link href="/subscriptions" className="text-[var(--accent-text)]">{t("Add a subscription")}</Link> : <>
        <p className="text-xs text-[var(--muted)] mb-3">{t("Committed each month")}: <Money value={activeSubscriptions.reduce((sum, sub) => sum + (sub.monthlyInBase ?? 0), 0)} currency={currency} /></p>
        <DonutChart compact currency={currency} data={activeSubscriptions.map(sub => ({ name: sub.name, value: Math.round((sub.monthlyInBase ?? 0) * 100) / 100 }))} />
        <Link href="/subscriptions" className="inline-block mt-3 text-[var(--accent-text)]">{t("Subscriptions")} →</Link>
      </>}
    </Section>
    </> },
    { id: "networth", label: RECORDED_VALUE_COPY.overTime, node: <>
    <Section title={RECORDED_VALUE_COPY.overTime} persistKey="Net worth over time" defaultOpen={analytics} essential={analytics} summary={analytics ? undefined : openLink("/analytics")}>
      <p className="text-xs text-[var(--muted)] mb-3">{t(RECORDED_VALUE_COPY.note)}</p>
      {series.some(point => point.approximate) && <p className="text-xs text-[var(--muted)] mb-3">{t("Historical values are approximate.")}</p>}
      <NetWorthChart data={series.map(point => ({ date:point.date, netWorth:point.netWorth }))} currency={currency} />
    </Section>
    </> }
  ], block => block.id);
  const getStarted = !analytics && userId ? <GetStarted key={userId} userId={userId} counts={{accounts:accountCount,transactions:recent.rows.length + recent.unconverted.length,budgets:budgets.items.length,goals:goals.length}} canRecord={accounts.length>0} /> : null;
  const nextSubscription = activeSubscriptions.filter(sub => sub.nextChargeOn).sort((a, b) => new Date(a.nextChargeOn!).getTime() - new Date(b.nextChargeOn!).getTime())[0];
  /** The phone's own home screen (F30); a computer keeps the layout below. */
  const phone = analytics ? null : <div className="phone-only"><PhoneHome
    uiText={t} locale={locale} currency={currency}
    worth={{ total: worth.total }} figures={homeFigures}
    month={{ income: month.flows.income.total, expenses: month.flows.expenses.total }}
    series={series} recent={recent.rows.slice(0, 5)} budgets={budgetItems} goals={goalItems}
    coming={{ total: coming.total, rows: coming.rows }}
    subscriptions={{ count: activeSubscriptions.length, monthly: Math.round(activeSubscriptions.reduce((sum, sub) => sum + (sub.monthlyInBase ?? 0), 0) * 100) / 100, next: nextSubscription ? { name: nextSubscription.name, on: new Date(nextSubscription.nextChargeOn!), amount: nextSubscription.monthlyInBase } : null }}
    due={{ charges: due.charges, accounts: due.accounts }}
    canSend={accounts.length > 1} hasAccounts={accounts.length > 0} getStarted={getStarted} monthClose={<MonthCloseNotice />}
  /></div>;
  const missingRates = worth.unconverted.length > 0 && <p role="status" className="card p-3 text-sm text-[var(--amber)]">{t("Some amounts could not be converted to ")}{currency}. {t("Add a rate in Settings.")}</p>;
  if (!analytics) {
    // Budgets and goals are already in the columns above these.
    const below = blocks.filter(block => block.id !== "budgets" && block.id !== "buckets");
    return <div className="page-wide">
      {phone}
      <div className="desktop-only"><ComputerHome
        t={t} locale={locale} currency={currency} worth={worth.total} figures={homeFigures} series={series}
        monthNet={month.flows.income.total > 0 || month.flows.expenses.total > 0 ? Math.round((month.flows.income.total - month.flows.expenses.total) * 100) / 100 : null}
        worthNote={worth.portfolio > 0 ? t("Includes previously recorded assets. Their records remain in your full backup.") : undefined}
        recent={recent.rows.slice(0, 6)} recentCurrency={recent.baseCurrency}
        recentNote={recent.unconverted.length > 0 && <p className="text-xs text-[var(--amber)]">{recent.unconverted.length}{t(" transaction(s) omitted because an exchange rate is missing. See all transactions for details.")}</p>}
        budgets={budgetItems} incomplete={budgetItems.some(budget => budget.unconverted > 0)}
        goals={goalItems.map(goal => ({ id: goal.id, name: goal.name, total: goal.total, target: goal.targetAmount === null ? null : Number(goal.targetAmount) }))}
        nextCharge={nextSubscription ? { name: nextSubscription.name, on: new Date(nextSubscription.nextChargeOn!), amount: nextSubscription.amount, currency: nextSubscription.currency } : null}
        late={coming.rows.filter(row => row.overdue).slice(0, 2)}
        canSend={accounts.length > 1} hasAccounts={accounts.length > 0}
        notices={<>{getStarted}<MonthCloseNotice />{missingRates}<DueSubscriptionCharges charges={due.charges} accounts={due.accounts} compact /></>}
      >
        {/* Blocks in the order the person arranged (Arrange), else this one. */}
        <div className="flex justify-end"><ArrangeOrder list="dashboard" title="Dashboard" items={below.map(block => ({ id: block.id, label: t(block.label) }))} /></div>
        <div className="home-blocks">{below.map(block => <div key={block.id} data-block={block.id}>{block.node}</div>)}</div>
      </ComputerHome></div>
    </div>;
  }
  return <div className="space-y-6">
    <h1 className="text-lg font-semibold">{t("Analytics")}</h1>
    <PageTabs tabs={analyticsTabs(investmentsEnabled)} />
    {missingRates}
    <p className="text-sm text-[var(--muted)]">{t("Income and expenses for the current month.")}</p>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {cards.map(card => <div key={card.label} className="card card-link p-4 min-w-0">
        <Link href={card.href} className="card-link-target block text-xs text-[var(--muted)] mb-2">{t(card.label)} <span aria-hidden="true">→</span></Link>
        <div className="text-xl font-semibold"><Money value={card.value} currency={currency} /></div>
        {card.label === "Net worth" && homeFigures.map((figure) => <Link key={figure.id} href={figure.href} className="above-card-link text-xs text-[var(--muted)] mt-2 block">{t(figure.label)}: <Money value={figure.value} currency={currency} /></Link>)}
        {card.label === "Net worth" && worth.portfolio > 0 && <p className="text-xs text-[var(--muted)] mt-2">{t("Includes previously recorded assets. Their records remain in your full backup.")}</p>}
      </div>)}
    </div>
    <DueSubscriptionCharges charges={due.charges} accounts={due.accounts} compact />
    <div className="flex flex-wrap gap-2">
      {accounts.length > 1 && <TryQuickEntry kind="transfer" label="Send money" className="inline-flex items-center min-h-11 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--accent-text)]" />}
      {[{href:"/accounts",label:"Accounts"},{href:"/transactions",label:"Cash Flow"},{href:"/expected",label:"Coming in"},{href:"/import",label:"Import statement"},{href:"/analytics/report",label:"Reports"}].map(link => <Link key={link.href} href={link.href} className="inline-flex items-center min-h-11 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--accent-text)]">{t(link.label)}</Link>)}
    </div>
    {blocks.map(block => <div key={block.id}>{block.node}</div>)}
  </div>;
}
