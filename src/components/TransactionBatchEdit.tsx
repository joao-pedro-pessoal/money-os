"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { submitMovementBatch } from "@/actions/transactions";
import { newQuickEntryId } from "@/lib/money/quickEntryId";
import type { TransactionRow } from "@/lib/money/transactionFilter";
import { useText } from "./useText";

export type BatchAccount = { id: string; name: string; currency: string };
export type BatchCategory = { id: string; name: string; kind: string };
const OPERATIONS = {
  category: "Change category",
  account: "Move to account",
  tag: "Add tag",
  delete: "Delete selected movements",
} as const;

export default function TransactionBatchEdit({ rows, accounts, categories, tagNames, onClose, onSaved }: {
  rows: TransactionRow[];
  accounts: BatchAccount[];
  categories: BatchCategory[];
  tagNames: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const uiText = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const tagsId = useId();
  const request = useRef("");
  const [operation, setOperation] = useState<keyof typeof OPERATIONS | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const hasTransfer = rows.some(row => row.type === "transfer");
  const destinations = accounts.filter(account => rows.every(row => row.currency === account.currency));
  const availableCategories = categories.filter(category => rows.every(row => row.type === "investment_contribution" || row.type === category.kind));

  useEffect(() => { dialog.current?.showModal(); }, []);

  function submit(form: FormData) {
    if (!operation || pending) return;
    if (operation === "category" && form.get("value") === "__no_category__") form.set("value", "");
    request.current ||= newQuickEntryId();
    form.set("requestId", request.current);
    form.set("operation", operation);
    for (const row of rows) form.append("id", row.id);
    setError("");
    startTransition(async () => {
      try {
        const result = await submitMovementBatch(form);
        if (result.saved) onSaved();
        else setError(result.error ?? "Could not save. Retry with the same details.");
      } catch {
        setError("Could not save. Retry with the same details.");
      }
    });
  }

  return (
    <dialog ref={dialog} className="phone-movement-detail" aria-labelledby={titleId}
      onClose={onClose} onCancel={event => { if (pending) event.preventDefault(); }}>
      <div className="phone-movement-detail-body space-y-3">
        <h2 id={titleId}>{uiText(operation ? OPERATIONS[operation] : "Edit selection")}</h2>
        <p className="text-sm text-[var(--muted)]">{uiText("Selected movements: {0}", { "0": rows.length })}</p>
        {!operation ? (
          <div className="grid gap-2">
            {Object.entries(OPERATIONS).map(([key, label]) => (
              <button type="button" className={`btn min-h-11 text-start${key === "delete" ? " text-[var(--red)]" : ""}`} key={key}
                disabled={hasTransfer && (key === "account" || key === "category")}
                onClick={() => setOperation(key as keyof typeof OPERATIONS)}>{uiText(label)}</button>
            ))}
            <button type="button" className="btn-secondary min-h-11" onClick={() => dialog.current?.close()}>{uiText("Close")}</button>
          </div>
        ) : (
          <form action={submit}>
            <fieldset disabled={pending} className="space-y-3 text-start">
              {operation === "category" && (
                <label className="block text-sm">{uiText("Category")}
                  <select name="value" className="input mt-1" defaultValue="" required>
                    <option value="">{uiText("Choose…")}</option>
                    <option value="__no_category__">{uiText("No category")}</option>
                    {availableCategories.map(category => <option key={category.id} value={category.id} translate="no">{category.name}</option>)}
                  </select>
                </label>
              )}
              {operation === "account" && (
                <label className="block text-sm">{uiText("Account")}
                  <select name="value" className="input mt-1" defaultValue="" required>
                    <option value="">{uiText("Choose…")}</option>
                    {destinations.map(account => <option key={account.id} value={account.id} translate="no">{account.name} · {account.currency}</option>)}
                  </select>
                </label>
              )}
              {operation === "account" && !destinations.length && <p className="text-sm">{uiText("Choose an account in the same currency.")}</p>}
              {operation === "tag" && (
                <label className="block text-sm">{uiText("Tag")}
                  <input name="value" list={tagsId} className="input mt-1" required />
                  <datalist id={tagsId}>{tagNames.map(tag => <option key={tag} value={tag} />)}</datalist>
                </label>
              )}
              {operation === "delete" && (
                <p className="text-sm">{uiText(hasTransfer
                  ? "Both sides of selected transfers will be deleted and balances updated."
                  : "The selected movements will be deleted and balances updated.")}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="btn" disabled={operation === "account" && !destinations.length}>
                  {uiText(operation === "delete" ? "Delete" : "Save changes")}
                </button>
                <button type="button" className="btn-secondary" onClick={() => { setError(""); setOperation(null); }}>{uiText("Cancel")}</button>
              </div>
            </fieldset>
            {pending && <p className="mt-2 text-sm" role="status">{uiText("Saving…")}</p>}
            {error && <p className="mt-2 text-sm text-[var(--red)]" role="alert">{uiText(error)}</p>}
          </form>
        )}
      </div>
    </dialog>
  );
}
