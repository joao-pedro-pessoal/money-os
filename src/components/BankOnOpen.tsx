"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { OpeningNews } from "@/actions/bankingOpening";
import { PROBLEMS } from "./bankTexts";
import { Money } from "./PrivacyContext";
import { useBankDates } from "./useBankDates";
import { useText } from "./useText";

/** The server decides what is due; this only stops a tab from asking at every glance. */
const ASK_AGAIN_MS = 60 * 60_000;

/** Has the saved bank connections read when the app is opened, and says what came of it. */
export default function BankOnOpen() {
  const uiText = useText();
  const { day, moment } = useBankDates();
  const router = useRouter();
  const [news, setNews] = useState<{ readAt: string; items: OpeningNews[] } | null>(null);
  const askedAt = useRef(0);

  useEffect(() => {
    async function ask() {
      if (document.visibilityState !== "visible" || Date.now() - askedAt.current < ASK_AGAIN_MS) return;
      askedAt.current = Date.now();
      try {
        const answer = await fetch("/api/banking/open", { method: "POST", cache: "no-store" });
        if (!answer.ok) return;
        const read = (await answer.json()) as OpeningNews[];
        const items = read.filter(n => n.created > 0 || n.waiting > 0 || n.problem || n.endsOn);
        if (items.length > 0) setNews({ readAt: new Date().toISOString(), items });
        // Even with nothing new, a balance or the time of the last reading can have changed.
        if (read.length > 0) router.refresh();
      } catch { /* The page itself says when Money OS cannot be reached; the page of the banks has the last reading. */ }
    }
    void ask();
    const again = () => void ask();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [router]);

  if (!news) return null;
  const { items, readAt } = news;
  const brought = items.flatMap(n => (n.created > 0 && n.importId ? [n.importId] : []));
  const deciding = items.filter(n => n.waiting > 0);
  const close = () => setNews(null);
  return (
    <div role="status" className="card p-4 mb-4 flex flex-wrap items-center justify-between gap-3 text-sm" style={brought.length > 0 ? { borderColor: "var(--green)" } : undefined}>
      <ul className="space-y-3 min-w-0">
        {items.map(n => (
          <li key={n.id} className="space-y-0.5">
            <p className="font-semibold">{n.created === 1 ? uiText("1 new movement from {bank}", { bank: n.institution }) : n.created > 1 ? uiText("{count} new movements from {bank}", { count: n.created, bank: n.institution }) : <span translate="no">{n.institution}</span>}</p>
            {n.created > 0 && <p className="text-xs text-[var(--muted)] first-letter:uppercase">{uiText("read {when}", { when: moment(readAt) })}
              {n.balances && <>{" · "}{uiText("Balance")} <Money value={Number(n.balances.here)} currency={n.balances.currency} />{" · "}{Number(n.balances.here) === Number(n.balances.bank) ? uiText("Same as the bank's") : <>{uiText("At the bank")}: <Money value={Number(n.balances.bank)} currency={n.balances.currency} /></>}</>}</p>}
            {n.waiting > 0 && <p className="text-xs text-[var(--amber)]">{n.waiting === 1 ? uiText("1 movement waits for your answer.") : uiText("{count} movements wait for your answer.", { count: n.waiting })}</p>}
            {n.problem && <p className="text-xs text-[var(--amber)]">{uiText(PROBLEMS[n.problem])}</p>}
            {n.endsOn && <p className="text-xs text-[var(--amber)]">{uiText("Access ends on {date}. Connect again to keep it.", { date: day(n.endsOn) })}</p>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {brought.length > 0 && <Link href={`/transactions?import=${brought.join(",")}`} className="btn-secondary" onClick={close}>{uiText("See only these")}</Link>}
        {deciding.length > 0 && <Link href={deciding.length === 1 ? `/import/bank/connect?review=${deciding[0].id}` : "/import/bank"} className="btn-secondary" onClick={close}>{uiText("Decide now")}</Link>}
        {deciding.length === 0 && items.some(n => n.problem || n.endsOn) && <Link href="/import/bank" className="btn-secondary" onClick={close}>{uiText("Banks")}</Link>}
        <button type="button" className="btn-secondary" onClick={close}>{uiText("Close")}</button>
      </div>
    </div>
  );
}
