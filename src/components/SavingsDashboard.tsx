"use client";

import { isRefund } from "@/lib/money/refund";
import { transactionDescription, transactionTypeLabel } from "@/lib/i18n/systemText";
import { useText } from "@/components/useText";
import { useActionState, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { getSavingsData, linkCashback, recordCashback, unlinkCashback, updatePurchaseSavings } from '@/actions/savings';
import { savingsReport } from '@/lib/money/savings';
import PurchaseSavingsFields from './PurchaseSavingsFields';
import PanelFrame from './PanelFrame';
import { newQuickEntryId } from '@/lib/money/quickEntryId';
import { Money, usePrivacy } from './PrivacyContext';
import { localDay, localMonth } from "@/lib/calendar/localDay";

type Data = Awaited<ReturnType<typeof getSavingsData>>;
type FormProps = { action: (form: FormData) => Promise<void>; children: ReactNode; label: string; once?: boolean };
function ActionForm(props: FormProps) {
  const [attempt, setAttempt] = useState(0);
  return <ActionAttempt key={attempt} {...props} restart={() => setAttempt(n => n + 1)} />;
}
function ActionAttempt({ action, children, label, once, restart }: FormProps & { restart: () => void }) {
  const uiText = useText();
  const request = useRef('');
  const [result, submit, pending] = useActionState<{ error?: string; saved?: boolean }, FormData>(async (_, form) => {
    request.current ||= newQuickEntryId();
    form.set('requestId', request.current);
    try { await action(form); return { saved: true }; }
    catch (error) { return { error: error instanceof Error ? error.message : 'Could not save. Retry with the same details.' }; }
  }, {});
  return <form action={submit} className="space-y-3"><fieldset disabled={pending || (once && result.saved)} className="space-y-3">
    {children}<button className="btn" type="submit">{pending ? uiText("Saving…") : label}</button>
  </fieldset>{result.error && <p role="alert" className="text-sm text-[var(--red)]">{uiText(result.error ?? "")}</p>}
    {result.saved && <p role="status" className="text-sm">{uiText("Saved.")}</p>}
    {once && result.saved && <button type="button" className="btn" onClick={restart}>{uiText("Record another movement")}</button>}</form>;
}

export default function SavingsDashboard({ data, initialPurchase = '' }: { data: Data; initialPurchase?: string }) {
  const uiText = useText();
  const { hidden } = usePrivacy();
  const [period, setPeriod] = useState('all');
  const [month, setMonth] = useState(localMonth());
  const [year, setYear] = useState(new Date().getFullYear().toString());
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [accountId, setAccountId] = useState(''), [categoryId, setCategoryId] = useState('');
  const [selected, setSelected] = useState(initialPurchase);
  const [search, setSearch] = useState('');
  const [visible, setVisible] = useState(30);
  const range = period === 'month' ? { from: `${month}-01`, to: `${month}-31` }
    : period === 'year' ? { from: `${year}-01-01`, to: `${year}-12-31` } : period === 'custom' ? { from, to } : {};
  const rangeFrom = range.from, rangeTo = range.to;
  const report = useMemo(() => savingsReport(data.transactions, { from: rangeFrom, to: rangeTo, accountId, categoryId }), [data.transactions, rangeFrom, rangeTo, accountId, categoryId]);
  const purchases = data.transactions.filter(t => t.type === 'expense' && Number(t.amount) < 0 && !t.cashbackForId);
  const purchase = purchases.find(t => t.id === selected);
  const labels = new Map(data.accounts.map(a => [a.id, a.name]));
  const label = (t: Data['transactions'][number]) => `${t.date.slice(0, 10)} · ${transactionDescription(t.description,uiText) || transactionTypeLabel(t.type,uiText)} · ${labels.get(t.accountId) ?? uiText('Account')}${hidden ? '' : ` · ${t.amount} ${t.currency}`}`;
  const linkedPurchaseIds = new Set(data.transactions.map(t => t.cashbackForId).filter(Boolean));
  const receipts = purchase ? data.transactions.filter(t => t.id !== purchase.id && !t.cashbackForId && !isRefund({ type: t.type, amount: Number(t.amount) }) && t.currency === purchase.currency &&
    !Number(t.discountAmount) && !Number(t.cashbackExpected) && !linkedPurchaseIds.has(t.id)) : [];
  const linked = purchase ? data.transactions.filter(t => t.cashbackForId === purchase.id) : [];
  return <div className="space-y-6">
    <PanelFrame persistKey="savings-filters" title="Filters" className="card p-4">
      <div className="flex flex-wrap gap-3 mt-3">
        <label className="text-sm">{uiText("Purchase period")}<select aria-label={uiText("Purchase period")} className="input" value={period} onChange={e => setPeriod(e.target.value)}>
          <option value="all">{uiText("All time")}</option><option value="month">{uiText("Month")}</option><option value="year">{uiText("Year")}</option><option value="custom">{uiText("Custom")}</option>
        </select></label>
        {period === 'month' && <label>{uiText("Month")}<input className="input" type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>}
        {period === 'year' && <label>{uiText("Year")}<input className="input" type="number" min="1900" max="9999" value={year} onChange={e => setYear(e.target.value)} /></label>}
        {period === 'custom' && <><label>{uiText("From")}<input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></label><label>{uiText("To")}<input type="date" className="input" value={to} onChange={e => setTo(e.target.value)} /></label></>}
        <label className="text-sm">{uiText("Purchase account")}<select aria-label={uiText("Purchase account")} className="input" value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">{uiText("All accounts")}</option>{data.accounts.map(a => <option translate="no" key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="text-sm">{uiText("Category")}<select aria-label={uiText("Category")} className="input" value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">{uiText("All categories")}</option>{data.categories.filter(c => c.kind === 'expense').map(c => <option translate="no" key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </div>
      <p className="text-xs text-[var(--muted)] mt-3">{uiText("Filters select purchases. Cashback includes all receipts and reversals linked to those purchases, even if received later. Currencies are kept separate.")}</p>
    </PanelFrame>
    {report.totals.map(t => <PanelFrame key={t.currency} persistKey={`savings-${t.currency}`} essential title={`Savings · ${t.currency}`} className="card p-4">
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-3">{[['Discounts', t.discount], ['Cashback received (net)', t.received], ['Total saved', t.total], ['Cashback pending', t.pending]].map(([name, value]) => <div key={name}><dt className="text-xs text-[var(--muted)]">{uiText(String(name))}</dt><dd className="text-lg"><Money value={Number(value)} currency={t.currency} /></dd></div>)}</dl>
    </PanelFrame>)}
    <PanelFrame persistKey="savings-history" essential title="Purchase savings history" className="card p-4">
      {!report.rows.length && <p className="text-sm mt-3">{uiText("No savings recorded for these filters. Select a purchase below to add a discount or cashback.")}</p>}
      <div className="divide-y divide-[var(--border)]">{report.rows.slice(0, visible).map(row => <div key={row.purchase.id} className="py-4 space-y-2">
        <button type="button" className="text-left underline" onClick={() => setSelected(row.purchase.id)}><span translate="no">{transactionDescription(row.purchase.description,uiText) || uiText("Purchase")}</span> · {row.purchase.date.slice(0, 10)}</button>
        <p className="text-xs text-[var(--muted)]">{labels.get(row.purchase.accountId)}{uiText(" · Paid ")}<Money value={Math.abs(Number(row.purchase.amount))} currency={row.purchase.currency} /></p>
        <p className="text-sm">{uiText("Saved ")}<Money value={row.total} currency={row.purchase.currency} />{uiText(" · discount ")}<Money value={row.discount} currency={row.purchase.currency} />{uiText(" · cashback ")}<Money value={row.received} currency={row.purchase.currency} />{uiText(" · pending ")}<Money value={row.pending} currency={row.purchase.currency} /></p>
      </div>)}</div>
      {report.rows.length > visible && <button type="button" className="btn-secondary" onClick={() => setVisible(v => v + 30)}>{uiText("Show more")}</button>}
    </PanelFrame>
    <PanelFrame persistKey="savings-edit" essential={Boolean(initialPurchase)} title="Add or edit purchase savings" className="card p-4">
      <div className="space-y-3 mt-3">
        <label className="block text-sm">{uiText("Find purchase")}<input className="input" value={search} onChange={e => setSearch(e.target.value)} placeholder={uiText("Description, date or account")} /></label>
        <label className="block text-sm">{uiText("Purchase")}<select aria-label={uiText("Purchase")} className="input" value={purchase?.id ?? ''} onChange={e => setSelected(e.target.value)}><option value="">{uiText("Choose a purchase")}</option>{purchases.filter(t => t.id === selected || label(t).toLowerCase().includes(search.toLowerCase())).map(t => <option key={t.id} value={t.id}>{label(t)}</option>)}</select></label>
        {purchase && <div key={purchase.id} className="space-y-6">
          <ActionForm key={`${purchase.id}:${purchase.discountAmount}:${purchase.cashbackExpected}`} action={updatePurchaseSavings} label={uiText("Save purchase savings")}>
            <input type="hidden" name="id" value={purchase.id} />
            <PurchaseSavingsFields discountAmount={purchase.discountAmount} cashbackExpected={purchase.cashbackExpected} />
          </ActionForm>
          <p className="text-xs text-[var(--muted)]">{uiText("Cancelled or fully returned purchase: set discount and expected cashback to zero. For a partial return, keep only the remaining benefit. Actual receipts stay in the history.")}</p>
          <details className="space-y-3"><summary className="cursor-pointer">{uiText("Link cashback already in Cash Flow")}</summary>
            <p className="text-xs text-[var(--muted)]">{uiText("Link an income receipt, or an expense if cashback was taken back. This uses the entire movement and does not change balances. One movement can belong to one purchase, in the same currency.")}</p>
            <ActionForm action={linkCashback} label={uiText("Link existing movement")}><input type="hidden" name="purchaseId" value={purchase.id} />
              <label className="block text-sm">{uiText("Cashback movement")}<select aria-label={uiText("Cashback movement")} className="input" name="receiptId" required defaultValue=""><option value="">{uiText("Choose receipt / reversal")}</option>{receipts.map(t => <option key={t.id} value={t.id}>{label(t)}</option>)}</select></label>
            </ActionForm>
          </details>
          <details className="space-y-3"><summary className="cursor-pointer">{uiText("Record cashback not yet in Cash Flow")}</summary>
            <p className="text-xs text-[var(--muted)]">{uiText("Only use this if the receipt is absent from your history. This creates a real income or expense and updates the selected account balance.")}</p>
            <ActionForm action={recordCashback} label={uiText("Record cashback movement")} once>
              <input type="hidden" name="cashbackForId" value={purchase.id} /><input type="hidden" name="description" value={`Cashback · ${purchase.description || purchase.date.slice(0, 10)}`} />
              <label className="block text-sm">{uiText("Movement")}<select aria-label={uiText("Movement")} name="type" className="input"><option value="income">{uiText("Received")}</option><option value="expense">{uiText("Reversed / taken back")}</option></select></label>
              <label className="block text-sm">{uiText("Receipt account")}<select aria-label={uiText("Receipt account")} name="accountId" className="input" required defaultValue={purchase.accountId}>{data.accounts.filter(a => a.active && a.currency === purchase.currency).map(a => <option translate="no" key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
              <label className="block text-sm">{uiText("Amount (")}{purchase.currency})<input name="amount" className="input" inputMode="decimal" required /></label>
              <label className="block text-sm">{uiText("Receipt date")}<input name="date" className="input" type="date" defaultValue={localDay()} required /></label>
            </ActionForm>
          </details>
          {linked.map(receipt => <div key={receipt.id} className="border-t border-[var(--border)] pt-3 space-y-2">
            <p>{label(receipt)}</p><Link href={`/transactions/${encodeURIComponent(receipt.id)}/edit`} className="underline text-sm">{uiText("Edit receipt")}</Link>
            <ActionForm action={unlinkCashback} label={uiText("Unlink (keep money movement)")}><input type="hidden" name="receiptId" value={receipt.id} /><input type="hidden" name="purchaseId" value={purchase.id} /></ActionForm>
          </div>)}
        </div>}
      </div>
    </PanelFrame>
  </div>;
}
