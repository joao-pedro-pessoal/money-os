import { textForRequest } from "@/actions/pageLanguage";
import { filterTransactionHistory, submitTransactionCreation, listCategories, deleteTransaction } from "@/actions/transactions";
import { listAccountsWithState } from "@/actions/accounts";
import TransferForm from "@/components/TransferForm";
import TransactionList from "@/components/TransactionList";
import Link from "next/link";
import { getDefaultAccountId } from "@/actions/settings";
import PurchaseSavingsFields from '@/components/PurchaseSavingsFields';
import MobileFold from "@/components/MobileFold";
import { localDay } from "@/lib/calendar/localDay";
import { NO_TRANSACTION_FILTERS } from "@/lib/money/transactionFilter";
import { getMonthlySpending } from "@/actions/dashboard";
import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import PhoneSpendingChart from "@/components/PhoneSpendingChart";
import PhoneStart from "@/components/PhoneStart";
import PhoneIcon from "@/components/PhoneIcon";
import TryQuickEntry from "@/components/TryQuickEntry";
import RetryableForm from "@/components/RetryableForm";
import TransactionRepeatFields from "@/components/TransactionRepeatFields";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ direction?: string }> }) {
  const uiText = await textForRequest();
  const { direction: asked } = await searchParams;
  const direction = asked === "in" || asked === "out" ? asked : null;
  const [history, accounts, categories, defaultAccountId, spending, language] = await Promise.all([
    filterTransactionHistory({ ...NO_TRANSACTION_FILTERS, direction }),
    listAccountsWithState(),
    listCategories(),
    getDefaultAccountId(),
    getMonthlySpending(6),
    currentLanguage(),
  ]);

  const today = localDay();
  const empty = history.recorded === 0;
  const list = (
    <TransactionList
      key={direction ?? "all"}
      initialDirection={direction}
      history={history}
      deleteAction={deleteTransaction}
      batchAccounts={accounts.filter(account => account.active).map(({ id, name, currency, balance, connected }) => ({ id, name, currency, balance: connected ? null : balance }))}
      batchCategories={categories.map(({ id, name, kind }) => ({ id, name, kind }))}
    />
  );

  return (
    <div className="cash-flow-page space-y-8">
      {/* Importing is an action on this page's data, not a place of its own —
          it used to sit in the sidebar between two destinations. */}
      <div className="transaction-page-header flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold">{uiText("Cash Flow")}</h1>
          <p className="cash-flow-desktop-only text-sm text-[var(--muted)] mt-1">{uiText("Everything that came into and went out of your accounts.")}</p>
        </div>
        <Link href="/transactions/calendar" className="cash-flow-phone-only"><span className="btn-secondary"><PhoneIcon name="calendar" size={18} />{uiText("Calendar")}</span></Link>
        <div className="cash-flow-header-actions cash-flow-desktop-only flex gap-2 flex-wrap">
        <Link href="/transactions/calendar" className="btn-secondary">{uiText("Calendar")}</Link>
        <Link href="/savings" className="btn-secondary">{uiText("Savings / cashback")}</Link>
        <Link href="/import" className="btn-secondary whitespace-nowrap">{uiText("Import statement")}</Link>
        </div>
      </div>

      <div className="cash-flow-tools">
      <div className="cash-flow-phone-only">
        <MobileFold title="Actions" persistKey="cash-flow-actions">
          <div className="flex flex-wrap gap-2">
            <Link href="/savings" className="btn-secondary">{uiText("Savings / cashback")}</Link>
            <Link href="/import" className="btn-secondary">{uiText("Import statement")}</Link>
          </div>
        </MobileFold>
      </div>
      {!empty && <div className="cash-flow-phone-only">
        <PhoneSpendingChart months={spending.months} currency={spending.baseCurrency} missing={spending.missing} uiText={uiText} locale={formatFor(language).locale} />
      </div>}

      <MobileFold title="Add a transaction or transfer" persistKey="add-forms">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="card p-4">
          <div className="text-sm font-medium mb-3">{uiText("Add income / expense")}</div>
          <RetryableForm action={submitTransactionCreation}>
            {/* Starts on the account you said you use most — physical cash,
                usually, since that is the one no connector fills in. Picking it
                from a list every time is friction on the one screen where
                friction decides whether the app gets used. */}
            <select
              name="accountId"
              aria-label={uiText("Account")}
              className="input"
              required
              defaultValue={defaultAccountId ?? ""}
            >
              {accounts.map((a) => (
                <option translate="no" key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <TransactionRepeatFields />
            <select name="categoryId" aria-label={uiText("Category")} className="input">
              <option value="">{uiText("No category")}</option>
              {categories.map((c) => (
                <option translate="no" key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <label className="block text-xs text-[var(--muted)]"><span className="cash-flow-phone-only">{uiText("Amount")}</span>
              <input name="amount" aria-label={uiText("Amount")} type="number" step="0.01" placeholder={uiText("Amount")} className="input" required />
            </label>
            <label className="block text-xs text-[var(--muted)]"><span className="cash-flow-phone-only">{uiText("Date")}</span>
              <input name="date" aria-label={uiText("Date")} type="date" defaultValue={today} className="input" required />
            </label>
            <label className="block text-xs text-[var(--muted)]"><span className="cash-flow-phone-only">{uiText("Description (optional)")}</span>
              <input name="description" aria-label={uiText("Description")} placeholder={uiText("Description")} className="input" />
            </label>
            <PurchaseSavingsFields />
            <button type="submit" className="btn w-full">
              <span className="cash-flow-phone-only">{uiText("Save transaction")}</span><span className="cash-flow-desktop-only">{uiText("Add")}</span>
            </button>
          </RetryableForm>
        </div>

        <TransferForm accounts={accounts.filter(a => a.active)} today={today} />
      </div>
      </MobileFold>
      </div>

      <div className="cash-flow-history">
      {/* A first visit on a phone: no filters or empty chart to read, just the
          way to the first entry. Movements need an account to go into. */}
      {empty ? <>
        <div className="cash-flow-phone-only">
          {accounts.length === 0
            ? <PhoneStart id="cash-flow-start" icon="flows" title={uiText("No transactions yet")}
                text={uiText("Every transaction goes into an account, so add one first. Then record what comes in and goes out, or import your bank's file.")}>
                <Link href="/accounts#add-account" className="ph-primary"><PhoneIcon name="plus" size={18} strokeWidth={2} />{uiText("Add account")}</Link>
              </PhoneStart>
            : <PhoneStart id="cash-flow-start" icon="flows" title={uiText("No transactions yet")}
                text={uiText("Record what comes in and goes out with the + button, or import your bank's file to bring in months at once.")}>
                <TryQuickEntry kind="expense" label="Record a transaction" className="ph-primary" icon="plus" />
                <Link href="/import" className="ph-secondary"><PhoneIcon name="import" size={18} />{uiText("Import statement")}</Link>
              </PhoneStart>}
        </div>
        <div className="cash-flow-desktop-only">{list}</div>
      </> : list}
      </div>
    </div>
  );
}
