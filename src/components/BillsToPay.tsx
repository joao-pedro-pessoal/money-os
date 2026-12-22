import { submitBillCancellation, submitBillCreation, submitBillPayment, submitBillSkip, type BillOccurrence } from "@/actions/bills";
import { SUPPORTED_CURRENCIES } from "@/lib/fx";
import BillScheduleFields from "./BillScheduleFields";
import ConfirmSubmitButton from "./ConfirmSubmitButton";
import PhoneIcon from "./PhoneIcon";
import { Money } from "./PrivacyContext";
import RetryableForm from "./RetryableForm";

type Account = { id: string; name: string; currency: string };
type Category = { id: string; name: string };
type UiText = (key: string) => string;

const STATUS_LABELS = {
  pending: "Pending payment",
  partial: "Partially paid",
  paid: "Paid in full",
  skipped: "Skipped payment",
} as const;

export default function BillsToPay({ bills, accounts, categories, baseCurrency, today, locale, uiText }: {
  bills: BillOccurrence[];
  accounts: Account[];
  categories: Category[];
  baseCurrency: string;
  today: string;
  locale: string;
  uiText: UiText;
}) {
  const open = bills.filter(bill => bill.remaining > 0);
  const overdue = open.filter(bill => bill.overdue);
  const upcoming = open.filter(bill => !bill.overdue);
  const history = bills.filter(bill => bill.remaining === 0).reverse();
  const firstOpen = new Map<string, string>();
  for (const bill of open) if (!firstOpen.has(bill.billId)) firstOpen.set(bill.billId, bill.dueOn);
  const totals = new Map<string, number>();
  for (const bill of open) totals.set(bill.currency, (totals.get(bill.currency) ?? 0) + Math.round(bill.remaining * 100));

  return (
    <section id="bills" className="space-y-4 scroll-mt-24" aria-labelledby="bills-title">
      <h1 id="bills-title" className="text-lg font-semibold ph-route-title">
        <span className="phone-only ph-icon-box"><PhoneIcon name="repeat" /></span>{uiText("Bills to pay")}
      </h1>
      {open.length > 0 && (
        <div className="card ph-metric-main p-4 flex flex-wrap gap-2 items-center justify-between">
          <span className="text-sm">{uiText("Total due")}</span>
          <div className="flex flex-wrap gap-x-3 gap-y-1 font-semibold">
            {[...totals].map(([currency, amount]) => <Money key={currency} value={amount / 100} currency={currency} />)}
          </div>
        </div>
      )}
      <details className="card p-4">
        <summary className="cursor-pointer font-medium min-h-11 content-center">{uiText("Add payment")}</summary>
        <RetryableForm action={submitBillCreation} className="mt-3" fieldsClassName="grid gap-3 md:grid-cols-2">
          <label className="block text-xs">
            {uiText("Name")}<input name="name" className="input mt-1" required />
          </label>
          <label className="block text-xs">
            {uiText("Amount")}<input name="amount" className="input mt-1" inputMode="decimal" required />
          </label>
          <label className="block text-xs">
            {uiText("Currency")}
            <select name="currency" className="input mt-1" defaultValue={baseCurrency}>
              {SUPPORTED_CURRENCIES.map(({ code }) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
          <label className="block text-xs">
            {uiText("Category")}
            <select name="categoryId" className="input mt-1">
              <option value="">{uiText("No category")}</option>
              {categories.map(category => <option key={category.id} value={category.id} translate="no">{category.name}</option>)}
            </select>
          </label>
          <BillScheduleFields today={today} />
          <button type="submit" className="btn min-h-11 md:col-span-2">{uiText("Save")}</button>
        </RetryableForm>
      </details>
      {!bills.length && <p className="text-sm text-[var(--muted)]">{uiText("No payments planned")}</p>}
      {[
        { title: "Payment overdue", rows: overdue },
        { title: "Upcoming payments", rows: upcoming },
        { title: "History", rows: history },
      ].map(({ title, rows }) => rows.length > 0 && (
        <section key={title} className="space-y-2">
          <h2 className="text-sm font-semibold">{uiText(title)}</h2>
          {rows.map(bill => (
            <BillRow key={`${bill.billId}:${bill.dueOn}`} bill={bill} accounts={accounts} today={today} locale={locale} uiText={uiText} canCancel={firstOpen.get(bill.billId) === bill.dueOn} />
          ))}
        </section>
      ))}
    </section>
  );
}

function BillRow({ bill, accounts, today, locale, uiText, canCancel }: {
  bill: BillOccurrence; accounts: Account[]; today: string; locale: string; uiText: UiText; canCancel: boolean;
}) {
  const day = new Date(`${bill.dueOn}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const eligible = accounts.filter(account => account.currency === bill.currency);
  const selected = eligible.find(account => account.id === bill.accountId) ?? eligible[0];
  return (
    <details className="card">
      <summary className="flex justify-between gap-3 cursor-pointer min-h-11 items-center p-4">
        <span className="min-w-0">
          <span className="block font-medium break-words" translate="no">{bill.name}</span>
          <span className="block text-xs text-[var(--muted)]">{day} · {uiText(bill.cadence === "once" ? "One-off" : "Monthly")}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-semibold"><Money value={bill.remaining || bill.amount} currency={bill.currency} /></span>
          <span className={bill.overdue ? "text-xs text-[var(--red)]" : "text-xs text-[var(--muted)]"}>
            {uiText(bill.overdue ? "Payment overdue" : STATUS_LABELS[bill.status])} <span aria-hidden="true">⌄</span>
          </span>
        </span>
      </summary>
      <div className="border-t border-[var(--border)] p-4 space-y-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>{uiText("Total")} <Money value={bill.amount} currency={bill.currency} /></span>
          {bill.paid > 0 && <span>{uiText(bill.paid >= bill.amount ? "Paid in full" : "Partially paid")} <Money value={bill.paid} currency={bill.currency} /></span>}
        </div>
        {bill.remaining > 0 && (
          <>
            {eligible.length > 0 ? (
              <RetryableForm key={bill.remaining} once action={submitBillPayment} fieldsClassName="grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="billId" value={bill.billId} />
                <input type="hidden" name="dueOn" value={bill.dueOn} />
                <label className="block text-xs">
                  {uiText("Account")}
                  <select name="accountId" className="input mt-1" defaultValue={selected?.id} required>
                    {eligible.map(account => <option key={account.id} value={account.id} translate="no">{account.name}</option>)}
                  </select>
                </label>
                <label className="block text-xs">
                  {uiText("Amount")} ({bill.currency})
                  <input name="amount" className="input mt-1" inputMode="decimal" defaultValue={bill.remaining.toFixed(2)} required />
                </label>
                <label className="block text-xs">
                  {uiText("Date")}
                  <input name="date" type="date" className="input mt-1" defaultValue={today} max={today} required />
                </label>
                <button type="submit" className="btn min-h-11 sm:col-span-3">{uiText("Record payment")}</button>
              </RetryableForm>
            ) : <p className="text-sm text-[var(--muted)]">{uiText("Choose an account in the payment currency.")}</p>}
            {bill.paid === 0 && (
              <RetryableForm once action={submitBillSkip}>
                <input type="hidden" name="billId" value={bill.billId} />
                <input type="hidden" name="dueOn" value={bill.dueOn} />
                <button type="submit" className="btn-secondary min-h-11">{uiText("Skip this charge")}</button>
              </RetryableForm>
            )}
            {canCancel && (
              <RetryableForm once action={submitBillCancellation}>
                <input type="hidden" name="billId" value={bill.billId} />
                <ConfirmSubmitButton label="Cancel payment plan" confirmMessage={uiText("Cancel this plan and keep the payments already recorded?")} />
              </RetryableForm>
            )}
          </>
        )}
      </div>
    </details>
  );
}
