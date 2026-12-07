import PhoneIcon from "@/components/PhoneIcon";
import { transactionTypeLabel } from "@/lib/i18n/systemText";
import { textForRequest } from "@/actions/pageLanguage";
import { getTransaction, updateTransaction, listCategories, getQuickEntryOptions } from "@/actions/transactions";
import { getAccount } from "@/actions/accounts";
import { notFound, redirect } from "next/navigation";
import PurchaseSavingsFields from '@/components/PurchaseSavingsFields';
import Link from 'next/link';

export default async function EditTransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const uiText = await textForRequest();
  const { id } = await params;
  const tx = await getTransaction(id);
  if (!tx) notFound();
  if (tx.type === "transfer") redirect("/transactions");

  const [categories, options, current] = await Promise.all([listCategories(), getQuickEntryOptions(), getAccount(tx.accountId)]);
  // Only accounts in the entry's currency: moving it keeps the amount as typed.
  const accounts = options.accounts.filter((account) => account.currency === tx.currency);
  if (current && !accounts.some((account) => account.id === current.id)) accounts.unshift({ id: current.id, name: current.name, currency: current.currency });
  const relevantCategories = categories.filter((c) => c.kind === (tx.type === "income" ? "income" : "expense"));

  return (
    <div className="space-y-6 max-w-md ph-route">
      <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="receipt" /></span>{uiText("Edit transaction")}</h1>

      <div className="card p-4">
        <form action={updateTransaction} className="space-y-3 ph-edit-movement">
          <input type="hidden" name="id" value={tx.id} />
          <div className="text-xs text-[var(--muted)]">{uiText("Type: ")}{transactionTypeLabel(tx.type,uiText)}{uiText(" (can't be changed here)")}</div>
          {/* A bank-synced entry stays where the bank put it. */}
          {tx.source !== "bank" && <>
            <label className="phone-only ph-edit-label" htmlFor="edit-movement-accountId">{uiText("Account")}</label>
            <select id="edit-movement-accountId" name="accountId" defaultValue={tx.accountId} className="input" aria-label={uiText("Account")}>
              {accounts.map((account) => (
                <option translate="no" key={account.id} value={account.id}>
                  {account.name} · {account.currency}
                </option>
              ))}
            </select>
          </>}
          <label className="phone-only ph-edit-label" htmlFor="edit-movement-categoryId">{uiText("Category")}</label>
          <select id="edit-movement-categoryId" name="categoryId" defaultValue={tx.categoryId ?? ""} className="input">
            <option value="">{uiText("No category")}</option>
            {relevantCategories.map((c) => (
              <option translate="no" key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="phone-only ph-edit-label" htmlFor="edit-movement-amount">{uiText("Amount")}</label>
          <input
            id="edit-movement-amount" name="amount"
            type="number"
            step="0.01"
            defaultValue={Math.abs(Number(tx.amount))}
            className="input"
            required
          />
          <label className="phone-only ph-edit-label" htmlFor="edit-movement-date">{uiText("Date")}</label>
          <input
            id="edit-movement-date" name="date"
            type="date"
            defaultValue={new Date(tx.date).toISOString().slice(0, 10)}
            className="input"
            required
          />
          <label className="phone-only ph-edit-label" htmlFor="edit-movement-description">{uiText("Description")}</label>
          <input id="edit-movement-description" name="description" defaultValue={tx.description ?? ""} placeholder={uiText("Description")} className="input" />
          {tx.type === 'expense' && !tx.cashbackForId && <PurchaseSavingsFields discountAmount={tx.discountAmount} cashbackExpected={tx.cashbackExpected} />}
          <Link href={`/savings?purchase=${encodeURIComponent(tx.cashbackForId ?? tx.id)}`} className="text-sm underline">{uiText("View savings and cashback")}</Link>
          <button type="submit" className="btn w-full">{uiText("Save")}</button>
        </form>
      </div>
    </div>
  );
}
