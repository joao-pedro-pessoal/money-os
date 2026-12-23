"use client";

import { useState } from "react";
import { useText } from "./useText";

export default function TransactionRepeatFields() {
  const uiText = useText();
  const [type, setType] = useState("expense");
  const [repeat, setRepeat] = useState(false);

  return (
    <>
      <label className="block text-xs text-[var(--muted)]">{uiText("Transaction type")}
      <select name="type" className="input" value={type} onChange={event => {
        setType(event.target.value);
        if (event.target.value === "investment_contribution") setRepeat(false);
      }}>
        <option value="expense">{uiText("Expense")}</option>
        <option value="income">{uiText("Income")}</option>
        <option value="investment_contribution">{uiText("Long-Term Investment Contribution")}</option>
      </select>
      </label>
      {type !== "investment_contribution" && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 min-h-11 text-sm">
            <input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} />
            {uiText("Repeat")}
          </label>
          {repeat && (
            <>
              <label className="block text-xs">
                {uiText("Number of future payments")}
                <input name="repeatCount" className="input mt-1" type="number" min="1" step="1" defaultValue="1" required />
              </label>
              <p className="text-xs text-[var(--muted)]">{uiText("Only this transaction is recorded now.")}</p>
              <p className="text-xs text-[var(--muted)]">{uiText("Monthly")} · {uiText(type === "income" ? "Coming in" : "Bills to pay")}</p>
            </>
          )}
        </div>
      )}
    </>
  );
}
