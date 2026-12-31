import { textForRequest } from "@/actions/pageLanguage";
import { filterTransactionHistory, submitTransactionCreation, listCategories, deleteTransaction } from "@/actions/transactions";
import { listAccountsWithState } from "@/actions/accounts";
import TransferForm from "@/components/TransferForm";
import TransactionList from "@/components/TransactionList";
import TidyNotice from "@/components/TidyNotice";
import Link from "next/link";
import { getDefaultAccountId } from "@/actions/settings";
import PurchaseSavingsFields from '@/components/PurchaseSavingsFields';
import MobileFold from "@/components/MobileFold";
import { localDay } from "@/lib/calendar/localDay";
import { NO_TRANSACTION_FILTERS, type TransactionFilters } from "@/lib/money/transactionFilter";
import { getMonthlySpending } from "@/actions/dashboard";
import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import PhoneSpendingChart from "@/components/PhoneSpendingChart";
import PhoneStart from "@/components/PhoneStart";
import PhoneIcon from "@/components/PhoneIcon";
import TryQuickEntry from "@/components/TryQuickEntry";
import RetryableForm from "@/components/RetryableForm";
import TransactionRepeatFields from "@/components/TransactionRepeatFields";
import OpenDialog from "@/components/OpenDialog";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ direction?: string; import?: string; account?: string }> }) {
  const uiText = await textForRequest();
  const { direction: asked, import: brought, account: only } = await searchParams;
  const accountsRead = listAccountsWithState();
  const direction = asked === "in" || asked === "out" ? asked : null;
  const today = localDay();
  const [year, monthNumber] = today.split("-").map(Number);
  /** A phone lists everything; a computer opens on this month, like the figures that lead here. */
  const everything: TransactionFilters = {
    ...NO_TRANSACTION_FILTERS, direction,
    imports: typeof brought === "string" ? brought.split(",").filter(Boolean) : [],
    accounts: only ? (await accountsRead).filter(account => account.id === only).map(account => account.name) : [],
  };
  // A link to certain movements shows all of them, whenever they were.
  const thisMonth: TransactionFilters = everything.imports.length + everything.accounts.length > 0 ? everything : { ...everything, from: `${today.slice(0, 7)}-01`, to: new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10) };
  const [history, monthHistory, accounts, categories, defaultAccountId, spending, language] = await Promise.all([
    filterTransactionHistory(everything),
    filterTransactionHistory(thisMonth),
    accountsRead,
    listCategories(),
    getDefaultAccountId(),
    getMonthlySpending(6),
    currentLanguage(),
  ]);

  const empty = history.recorded === 0;
  const list = (layout: "phone" | "computer") => (
    <TransactionList
      key={[layout, direction, brought, only].join("-")}
      layout={layout}
      opening={layout === "phone" ? everything : thisMonth}
      history={layout === "phone" ? history : monthHistory}
      deleteAction={deleteTransaction}
      notice={<TidyNotice />}
      batchAccounts={accounts.filter(account => account.active).map(({ id, name, currency, balance, connected }) => ({ id, name, currency, balance: connected ? null : balance }))}
      batchCategories={categories.map(({ id, name, kind }) => ({ id, name, kind }))}
    />
  );
  /** Everything a movement can carry: the quick entry leaves out what repeats and what is invested. */
  const fullForm = (
      <RetryableForm action={submitTransactionCreation}>
        {/* Starts on the account you said you use most — physical cash,
            usually, since that is the one no connector fills in. Picking it
            from a list every time is friction on the one screen where
            friction decides whether the app gets used. */}
        <label className="block text-xs text-[var(--muted)]">{uiText("Account")}
        <select name="accountId" className="input" required defaultValue={defaultAccountId ?? ""}>
          {accounts.map((a) => (
            <option translate="no" key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        </label>
        <TransactionRepeatFields />
        <label className="block text-xs text-[var(--muted)]">{uiText("Category")}
        <select name="categoryId" className="input">
          <option value="">{uiText("No category")}</option>
          {categories.map((c) => (
            <option translate="no" key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        </label>
        <label className="block text-xs text-[var(--muted)]">{uiText("Amount")}
          <input name="amount" type="number" step="0.01" className="input" required />
        </label>
        <label className="block text-xs text-[var(--muted)]">{uiText("Date")}
          <input name="date" type="date" defaultValue={today} className="input" required />
        </label>
        <label className="block text-xs text-[var(--muted)]">{uiText("Description (optional)")}
          <input name="description" className="input" />
        </label>
        <PurchaseSavingsFields />
        <button type="submit" className="btn w-full">
          {uiText("Save transaction")}
        </button>
      </RetryableForm>
  );

  return (
    <div className="cash-flow-page page-medium">
      <div className="cash-flow-desktop-only">
        {list("computer")}
        <OpenDialog name="movement" title="Add income / expense">{fullForm}</OpenDialog>
      </div>
      <div className="cash-flow-phone-only transaction-page-header">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-semibold">{uiText("Cash Flow")}</h1>
          <Link href="/transactions/calendar" className="btn-secondary"><PhoneIcon name="calendar" size={18} />{uiText("Calendar")}</Link>
        </div>
      </div>

      <div className="cash-flow-tools cash-flow-phone-only">
        <MobileFold title="Actions" persistKey="cash-flow-actions">
          <div className="flex flex-wrap gap-2">
            <Link href="/savings" className="btn-secondary">{uiText("Savings / cashback")}</Link>
            <Link href="/import" className="btn-secondary">{uiText("Import statement")}</Link>
          </div>
        </MobileFold>
      {!empty && <div>
        <PhoneSpendingChart months={spending.months} currency={spending.baseCurrency} missing={spending.missing} uiText={uiText} locale={formatFor(language).locale} />
      </div>}

      <MobileFold title="Add a transaction or transfer" persistKey="add-forms">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="card p-4">
          <div className="text-sm font-medium mb-3">{uiText("Add income / expense")}</div>
          {fullForm}
        </div>

        <TransferForm accounts={accounts.filter(a => a.active)} today={today} />
      </div>
      </MobileFold>
      </div>

      <div className="cash-flow-history cash-flow-phone-only">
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
      </> : list("phone")}
      </div>
    </div>
  );
}
