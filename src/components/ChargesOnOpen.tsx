"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { RecordedCharge } from "@/actions/automaticCharges";
import { settleSubscriptionCharges } from "@/actions/subscriptionCharges";
import { deleteTransaction } from "@/actions/transactions";
import { Money } from "./PrivacyContext";
import { useBankDates } from "./useBankDates";
import { useText } from "./useText";

/** The server decides what is due; this only stops a tab from asking at every glance. */
const ASK_AGAIN_MS = 60 * 60_000;

/** Has the charges that fell due recorded when the app is opened, and says which, with a way back. */
export default function ChargesOnOpen() {
  const uiText = useText();
  const { day } = useBankDates();
  const router = useRouter();
  const [made, setMade] = useState<RecordedCharge[]>([]);
  const [undoing, setUndoing] = useState("");
  const [failed, setFailed] = useState(false);
  const askedAt = useRef(0);

  useEffect(() => {
    async function ask() {
      if (document.visibilityState !== "visible" || Date.now() - askedAt.current < ASK_AGAIN_MS) return;
      askedAt.current = Date.now();
      try {
        const news = await settleSubscriptionCharges();
        if (news === null) return;
        if (news.length > 0) setMade(before => [...before, ...news]);
        router.refresh();
      } catch { /* Nothing was recorded; the next opening asks again. */ }
    }
    void ask();
    const again = () => void ask();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [router]);

  async function undo(charge: RecordedCharge) {
    setUndoing(charge.transactionId); setFailed(false);
    const form = new FormData();
    form.set("id", charge.transactionId);
    try {
      await deleteTransaction(form);
      setMade(before => before.filter(c => c !== charge));
      router.refresh();
    } catch { setFailed(true); }
    setUndoing("");
  }

  if (made.length === 0) return null;
  return (
    <div role="status" className="card p-4 mb-4 space-y-3 text-sm" style={{ borderColor: "var(--green)" }}>
      <p className="font-semibold">{made.length === 1 ? uiText("1 subscription expense recorded") : uiText("{count} subscription expenses recorded", { count: made.length })}</p>
      <ul className="space-y-2">
        {made.map(c => (
          <li key={c.transactionId} className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span translate="no" className="block break-words">{c.name}</span>
              <span className="block text-xs text-[var(--muted)]"><Money value={c.amount} currency={c.currency} />{" · "}{day(c.dueOn)}{" · "}<span translate="no">{c.accountName}</span></span>
            </span>
            <button type="button" className="btn-secondary shrink-0" disabled={undoing !== ""} aria-label={`${uiText("Undo")}: ${c.name}`} onClick={() => void undo(c)}>{uiText("Undo")}</button>
          </li>
        ))}
      </ul>
      {failed && <p role="alert" className="text-xs text-[var(--red)]">{uiText("Could not confirm. Check Cash Flow before trying again.")}</p>}
      <div className="flex flex-wrap gap-2">
        <Link href="/subscriptions#automatic" className="btn-secondary" onClick={() => setMade([])}>{uiText("Subscriptions")}</Link>
        <button type="button" className="btn-secondary" onClick={() => setMade([])}>{uiText("Close")}</button>
      </div>
    </div>
  );
}
