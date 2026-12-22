"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { OpeningNews } from "@/actions/bankingOpening";
import { PROBLEMS } from "./bankTexts";
import { Money } from "./PrivacyContext";
import { useText } from "./useText";

/** The server decides what is due; this only stops a tab from asking at every glance. */
const ASK_AGAIN_MS = 60 * 60_000;

/** Has the saved bank connections read when the app is opened, and says what came of it. */
export default function BankOnOpen() {
  const uiText = useText();
  const router = useRouter();
  const [news, setNews] = useState<OpeningNews[]>([]);
  const askedAt = useRef(0);

  useEffect(() => {
    async function ask() {
      if (document.visibilityState !== "visible" || Date.now() - askedAt.current < ASK_AGAIN_MS) return;
      askedAt.current = Date.now();
      try {
        const answer = await fetch("/api/banking/open", { method: "POST", cache: "no-store" });
        if (!answer.ok) return;
        const found = ((await answer.json()) as OpeningNews[]).filter(n => n.created > 0 || n.waiting > 0 || n.problem);
        if (found.length > 0) setNews(found);
        if (found.some(n => n.created > 0)) router.refresh();
      } catch { /* The page itself says when Money OS cannot be reached; the bank page has the last reading. */ }
    }
    void ask();
    const again = () => void ask();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [router]);

  if (news.length === 0) return null;
  return (
    <div role="status" className="card p-4 mb-4 flex flex-wrap items-start justify-between gap-3 text-sm">
      <ul className="space-y-2 min-w-0">
        {news.map(n => (
          <li key={n.id}>
            <span className="font-medium" translate="no">{n.institution}</span>
            {n.created > 0 && <span className="block text-xs">{uiText("New movements imported: {count}", { count: n.created })}</span>}
            {n.created > 0 && n.balances && <span className="block text-xs text-[var(--muted)]">{uiText("Balance at the bank:")} <Money value={Number(n.balances.bank)} currency={n.balances.currency} />{" · "}{uiText("In Money OS")}: <Money value={Number(n.balances.here)} currency={n.balances.currency} /></span>}
            {n.waiting > 0 && <span className="block text-xs text-[var(--amber)]">{uiText("Waiting for you to decide: {count}", { count: n.waiting })}</span>}
            {n.problem && <span className="block text-xs text-[var(--amber)]">{uiText(PROBLEMS[n.problem])}</span>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {news.some(n => n.created > 0) && <Link href="/transactions" className="btn-secondary">{uiText("See movements")}</Link>}
        {news.some(n => n.waiting > 0 || n.problem || n.balances) && <Link href="/import/bank" className="btn-secondary" onClick={() => setNews([])}>{uiText("Open Bank")}</Link>}
        <button type="button" className="btn-secondary" onClick={() => setNews([])}>{uiText("Close")}</button>
      </div>
    </div>
  );
}
