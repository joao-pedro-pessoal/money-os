"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { disconnectBank, followBankBalance, undoBankMovements, type BankConnectionView, type BankImportView } from "@/actions/banking";
import type { OpeningNews } from "@/actions/bankingOpening";
import { DAILY_READINGS, WARN_DAYS } from "@/lib/banking/automatic";
import { bankAccountName } from "@/lib/banking/words";
import { BankMark } from "./BankConnect";
import { Signed } from "./BankReview";
import { NOT_REVOKED, PROBLEMS, UNREACHABLE } from "./bankTexts";
import { Money } from "./PrivacyContext";
import Toggle from "./Toggle";
import { useBankDates } from "./useBankDates";
import { useText } from "./useText";

/** The connected banks, how each one is, and everything that came in from them. */
export default function Banks({ connections, history, testing }: { connections: BankConnectionView[]; history: BankImportView[]; /** Said while the banks are not real ones. */ testing: string | null }) {
  const uiText = useText();
  const { day, moment } = useBankDates();
  const router = useRouter();
  /** What is being done, so only its own button says so. */
  const [doing, setDoing] = useState("");
  const [said, setSaid] = useState<{ text: string; wrong?: boolean; importId?: string } | null>(null);

  async function act(name: string, work: () => Promise<typeof said>) {
    setDoing(name); setSaid(null);
    try { setSaid(await work()); }
    catch { setSaid({ text: uiText(UNREACHABLE), wrong: true }); }
    setDoing("");
    router.refresh();
  }

  const read = (c: BankConnectionView) => act(`read ${c.id}`, async () => {
    const answer = await fetch("/api/banking/open", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ connection: c.id }) });
    if (!answer.ok) throw new Error("unreachable");
    const [news] = (await answer.json()) as OpeningNews[];
    // Its card says what went wrong, and goes on saying it.
    if (!news || news.problem) return null;
    return news.created > 0
      ? { text: news.created === 1 ? uiText("1 new movement from {bank}", { bank: c.institution }) : uiText("{count} new movements from {bank}", { count: news.created, bank: c.institution }), importId: news.importId ?? undefined }
      : { text: uiText("Nothing new at {bank}.", { bank: c.institution }) };
  });
  const disconnect = (c: BankConnectionView) => window.confirm(uiText("Disconnect {bank}? Movements already saved stay. To have it read again you sign in at the bank again.", { bank: c.institution }))
    && void act(`end ${c.id}`, async () => (await disconnectBank(c.id)).revoked ? { text: uiText("{bank} is disconnected.", { bank: c.institution }) } : { text: uiText(NOT_REVOKED), wrong: true });
  const follow = (c: BankConnectionView, on: boolean) => act(`balance ${c.id}`, async () => { await followBankBalance(c.id, on); return null; });
  const undo = (i: BankImportView) => window.confirm(uiText("Undo what came in ({date})? Entries you changed since then stay.", { date: moment(i.at) }))
    && void act(`undo ${i.id}`, async () => {
      const outcome = await undoBankMovements(i.id);
      return { text: outcome?.kept ? uiText("Import undone. {removed} removed; {kept} kept because you changed them.", outcome) : uiText("Import undone.") };
    });

  const latest = connections.map(c => c.lastReadAt).filter(at => at !== null).sort().at(-1);
  const came = (i: BankImportView) => [
    i.entries > 0 || i.matched === 0 ? i.entries === 1 ? uiText("1 movement") : uiText("{count} movements", { count: i.entries }) : null,
    i.matched === 1 ? uiText("1 matched") : i.matched > 1 ? uiText("{count} matched", { count: i.matched }) : null,
  ].filter(Boolean).join(", ");

  return (
    <div className="space-y-4 max-w-3xl ph-route" aria-busy={doing !== ""}>
      <div>
        <h1 className="text-lg font-semibold ph-route-title">{uiText("Banks")}</h1>
        {connections.length > 0 && <p className="text-sm text-[var(--muted)] mt-1">{connections.length === 1 ? uiText("1 connected") : uiText("{count} connected", { count: connections.length })}{latest && <>{" · "}{uiText("read {when}", { when: moment(latest) })}</>}</p>}
        {testing && <p className="text-xs text-[var(--amber)] mt-1">{testing}</p>}
      </div>

      {said && <div role={said.wrong ? "alert" : "status"} className={`card p-4 flex flex-wrap items-center justify-between gap-3 text-sm ${said.wrong ? "text-[var(--red)]" : ""}`}>
        <p>{said.text}</p>
        {said.importId && <Link href={`/transactions?import=${said.importId}`} className="btn-secondary">{uiText("See only these")}</Link>}
      </div>}

      {connections.length === 0 && (
        <div className="card p-4 md:p-5 space-y-3">
          <h2 className="text-lg font-semibold">{uiText("No bank connected")}</h2>
          <p className="text-sm text-[var(--muted)]">{uiText("Connect one and its movements come in by themselves. Money OS can only read them, never move money.")}</p>
          <Link href="/import/bank/connect" className="btn inline-flex items-center min-h-11">{uiText("Connect a bank")}</Link>
        </div>
      )}

      {connections.map(c => {
        const ended = c.problem === "expired" || c.problem === "authentication_required";
        const equal = c.bankBalance !== null && Number(c.bankBalance) === Number(c.balance);
        const decide = !ended && (c.waiting > 0 || c.problem === "gap");
        return (
          <section key={c.id} className="card p-4 md:p-5 space-y-4" aria-labelledby={`bank-${c.id}`}>
            <div className="flex items-start gap-3">
              <BankMark name={c.institution} />
              <div className="flex-1 min-w-0">
                <h2 id={`bank-${c.id}`} translate="no" className="text-base font-semibold break-words leading-snug">{bankAccountName(c.institution, c.ending)}</h2>
                <p className="text-xs text-[var(--muted)]">{uiText("Saves into {account}", { account: c.account })}</p>
              </div>
              <span className={`bank-pill ${ended ? "text-[var(--red)]" : c.problem || c.waiting > 0 ? "text-[var(--amber)]" : "text-[var(--green)]"}`}>
                {ended ? uiText("Access ended") : c.problem || c.waiting > 0 ? uiText("Needs attention") : uiText("Connected")}</span>
            </div>

            <dl className="bank-facts">
              <div><dt>{uiText("Balance")}</dt><dd><Money value={Number(c.balance)} currency={c.currency} /></dd>
                {c.bankBalance !== null && <dd className={equal ? "text-[var(--green)]" : "text-[var(--muted)]"}>{equal ? uiText("Same as the bank's") : <>{uiText("At the bank")}: <Money value={Number(c.bankBalance)} currency={c.currency} /></>}</dd>}</div>
              <div><dt>{uiText("Came in this month")}</dt><dd>{c.thisMonth === 1 ? uiText("1 movement") : uiText("{count} movements", { count: c.thisMonth })}</dd></div>
              <div><dt>{ended ? uiText("Access ended") : uiText("Access until")}</dt><dd>{day(c.validUntil)}</dd>
                {!ended && <dd className={c.endsSoon ? "text-[var(--amber)]" : "text-[var(--muted)]"}>{c.endsSoon ? uiText("Ends soon: connect again to keep it.") : uiText("You are told {count} days before", { count: WARN_DAYS })}</dd>}</div>
            </dl>

            {c.waiting > 0 && <p className="text-sm text-[var(--amber)]">{c.waiting === 1 ? uiText("1 movement waits for your answer.") : uiText("{count} movements wait for your answer.", { count: c.waiting })}</p>}
            {c.problem ? <p className="text-sm text-[var(--amber)]">{uiText(PROBLEMS[c.problem])}</p>
              : c.resting && <p className="text-xs text-[var(--muted)]">{uiText("Already read {count} times today by itself, the most banks allow. It goes on tomorrow.", { count: DAILY_READINGS })}</p>}

            <Toggle label={uiText("Keep the balance the same as the bank's")} checked={c.keepBalance} disabled={doing !== ""} onChange={on => void follow(c, on)} />

            <div className="flex flex-wrap items-center gap-2">
              {decide && <Link href={`/import/bank/connect?review=${c.id}`} className="btn inline-flex items-center min-h-11">{c.waiting > 0 ? uiText("Decide now") : uiText("Review movements")}</Link>}
              {(ended || c.endsSoon) && <Link href="/import/bank/connect" className={ended ? "btn inline-flex items-center min-h-11" : "btn-secondary"}>{uiText("Connect again")}</Link>}
              {!ended && <button type="button" className="btn-secondary" disabled={doing !== ""} onClick={() => void read(c)}>{doing === `read ${c.id}` ? uiText("Reading the account…") : uiText("Read now")}</button>}
              <Link href={`/transactions?account=${c.accountId}`} className="btn-secondary">{uiText("See movements")}</Link>
              <button type="button" data-changes className="min-h-11 px-2 ms-auto text-sm text-[var(--red)]" disabled={doing !== ""} onClick={() => disconnect(c)}>{uiText("Disconnect")}</button>
            </div>
          </section>
        );
      })}

      {history.length > 0 && (
        <section className="card p-4 md:p-5">
          <h2 className="text-lg font-semibold mb-1">{uiText("What came in")}</h2>
          <ul>
            {history.map(i => (
              <li key={i.id} className="bank-row">
                <span className="min-w-0"><span className="block text-sm">{came(i)}</span>
                  <span className="block text-xs text-[var(--muted)]"><span translate="no">{i.institution}</span>{" · "}{moment(i.at)}</span></span>
                <span className="bank-amount text-sm font-semibold">{i.entries > 0 && <Signed amount={i.net} currency={i.currency} />}
                  <button type="button" data-changes className="min-h-11 ps-3 text-sm font-normal text-[var(--red)]" disabled={doing !== ""} aria-label={uiText("Undo what came in ({date})", { date: moment(i.at) })} onClick={() => undo(i)}>{uiText("Undo")}</button></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {connections.length > 0 && <Link href="/import/bank/connect" className={connections.some(c => c.waiting > 0 || c.problem) ? "btn-secondary" : "btn inline-flex items-center min-h-11"}>{uiText("Connect another bank")}</Link>}
    </div>
  );
}
