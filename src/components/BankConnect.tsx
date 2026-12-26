"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { completeBankConsent, endBankConsent, importBankMovements, openBankConnection, readBankAccount, resumeBankConsent, startBankConsent, undoBankMovements, type BankAccountView, type BankInstitutionView, type BankReadingView, type BankTargets } from "@/actions/banking";
import type { ImportOutcome } from "@/actions/bankingImport";
import { DAILY_READINGS } from "@/lib/banking/automatic";
import type { BankingFailure, FixtureScenario } from "@/lib/banking/types";
import { bankAccountName, bankInitials, findBanks } from "@/lib/banking/words";
import { newQuickEntryId } from "@/lib/money/quickEntryId";
import BankReview, { type ReviewAnswers } from "./BankReview";
import { BLOCKED, FAILURES, NOT_FINISHED, NOT_REVOKED, REFUSED, UNREACHABLE } from "./bankTexts";
import { Money } from "./PrivacyContext";
import Toggle from "./Toggle";
import { useBankDates } from "./useBankDates";
import { useText } from "./useText";

const SCENARIOS: Record<FixtureScenario, string> = {
  normal: "Everything works",
  empty: "No eligible accounts",
  interrupted: "Stops answering after the first reading",
  expired: "The connection has expired",
  partial: "Part of the movements is missing",
};
/** Survives going to the bank and back in this tab, and nothing else. */
const PENDING_KEY = "moneyos_bank_attempt";
/** Chosen in place of an account of the person's: make one when saving. */
const NEW = "new";
/** Banks listed before anything is typed. */
const LISTED = 8;
const STEPS = ["Bank", "Account", "Review"];

type Stage = "bank" | "consent" | "leaving" | "account" | "review" | "saved";
type Saved = Extract<ImportOutcome, { ok: true }>;

/** Connecting a bank in three steps, or going back to one that is waiting for answers. */
export default function BankConnect({ institutions, targets, canKeep, canImport, failed, returnAddress, realBanks, reviewing }: {
  institutions: BankInstitutionView[];
  targets: BankTargets;
  /** This copy can remember a connection after it closes. */
  canKeep: boolean;
  /** The banks here belong with this ledger, so what is read can be saved. */
  canImport: boolean;
  /** Why there are no banks to choose from. */
  failed: BankingFailure | null;
  /** Where the real provider sends people back to; null while the banks are invented. */
  returnAddress: string | null;
  /** The banks are real ones, not a test. */
  realBanks: boolean;
  /** A saved connection to look at, in place of connecting one. */
  reviewing: { id: string; account: string } | null;
}) {
  const uiText = useText();
  const { day } = useBankDates();
  const router = useRouter();
  const [stage, setStage] = useState<Stage>(reviewing ? "review" : "bank");
  const [busy, setBusy] = useState(reviewing !== null);
  const [problem, setProblem] = useState(failed ? FAILURES[failed] : "");
  const [typed, setTyped] = useState("");
  const [everyBank, setEveryBank] = useState(false);
  const [institution, setInstitution] = useState<BankInstitutionView | null>(null);

  const [attemptId, setAttemptId] = useState("");
  const [bank, setBank] = useState<{ name: string; validUntil: string; accounts: BankAccountView[] }>({ name: "", validUntil: "", accounts: [] });
  const [bankAccountId, setBankAccountId] = useState("");
  const [target, setTarget] = useState(NEW);
  const [lasting, setLasting] = useState(canKeep);
  const [balance, setBalance] = useState(true);
  /** What the bank answered for each of its accounts, before any comparison. */
  const [found, setFound] = useState<Record<string, BankReadingView>>({});
  const [reading, setReading] = useState<BankReadingView | null>(null);
  const [answers, setAnswers] = useState<ReviewAnswers>({ from: "", choices: {}, categories: {} });
  const [changingDay, setChangingDay] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [undone, setUndone] = useState<{ removed: number; kept: number } | null>(null);
  // One id per intention: pressing again after a lost answer repeats it, and changing anything starts another.
  const intention = useRef({ what: "", id: "" });
  // An answer that arrives after going back belongs to nothing on screen.
  const run = useRef(0);
  const begun = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const bankAccount = bank.accounts.find(a => a.id === bankAccountId);
  const here = found[bankAccountId] as BankReadingView | undefined;
  const chosen = targets.accounts.find(a => a.id === target);
  const accountName = reviewing?.account ?? chosen?.name ?? (bankAccount?.name || bank.name);
  const compared = reading?.comparison?.status === "compared" ? reading.comparison : null;

  // Each step starts at its top, and says so to whoever listens to the page.
  const drawn = useRef(stage);
  useEffect(() => {
    if (drawn.current === stage) return;
    drawn.current = stage;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [stage]);

  async function attempt<T>(work: () => Promise<T>, done: (value: T) => void) {
    const mine = ++run.current;
    setBusy(true); setProblem("");
    try {
      const value = await work();
      if (mine === run.current) done(value);
    } catch {
      if (mine === run.current) setProblem(UNREACHABLE);
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }

  function startOver(message = "") {
    run.current++;
    sessionStorage.removeItem(PENDING_KEY);
    setStage("bank"); setInstitution(null); setAttemptId(""); setBankAccountId(""); setFound({}); setReading(null);
    setAnswers({ from: "", choices: {}, categories: {} }); setChangingDay(false); setBusy(false); setProblem(message);
  }

  const connect = (choice: BankInstitutionView) => {
    setInstitution(choice);
    void attempt(() => startBankConsent(choice.id, canKeep), result => {
      if (!result.ok) return setProblem(FAILURES[result.reason]);
      setAttemptId(result.attemptId);
      if (result.url === null) return setStage("consent");
      sessionStorage.setItem(PENDING_KEY, result.attemptId);
      setStage("leaving");
      window.location.assign(result.url);
    });
  };

  /** The account it already feeds, else the one that seems to be it. Shown, and changed with one tap. */
  function likelyTarget(account: BankAccountView | undefined, bankName: string): string {
    const free = targets.accounts.filter(a => !a.taken && a.bank === null);
    return targets.accounts.find(a => a.id === account?.home)?.id
      ?? free.find(a => a.institution.toLowerCase() === bankName.toLowerCase())?.id
      ?? (free.length === 1 ? free[0].id : NEW);
  }

  function connected(id: string, result: Awaited<ReturnType<typeof resumeBankConsent>>) {
    if (!result.ok) return startOver(result.reason === "authentication_required" ? NOT_FINISHED : FAILURES[result.reason]);
    setAttemptId(id); setBank({ name: result.institution, validUntil: result.validUntil, accounts: result.accounts });
    setStage("account");
    const first = result.accounts.find(a => !a.blocked) ?? result.accounts[0];
    if (first) chooseBankAccount(first, id, result.institution);
  }

  function chooseBankAccount(account: BankAccountView, id = attemptId, bankName = bank.name) {
    setBankAccountId(account.id); setTarget(likelyTarget(account, bankName)); setReading(null);
    setAnswers({ from: "", choices: {}, categories: {} });
    if (!found[account.id]) void attempt(() => readBankAccount(id, account.id, null, true), result => {
      if (!result.ok) return setProblem(FAILURES[result.reason]);
      setFound(before => ({ ...before, [account.id]: result.reading }));
    });
  }

  /** Puts the reading beside the chosen account. `held` asks the bank for nothing new. */
  const compare = (id: string, account: string, into: string, held = true, message = "") => attempt(() => readBankAccount(id, account, into, held), result => {
    if (!result.ok) return setProblem(FAILURES[result.reason]);
    const { reading: read } = result;
    if (read.comparison?.status !== "compared") return setProblem(BLOCKED.not_euro);
    const start = read.comparison.startsOn ?? read.period.from;
    setReading(read); setAnswers(before => (before.from ? before : { ...before, from: start })); setStage("review"); setProblem(message);
  });

  /** Back from the bank, whose return address said nothing, or straight to what waits for answers. */
  function takeUp() {
    const pending = returnAddress && sessionStorage.getItem(PENDING_KEY);
    if (reviewing) void attempt(() => openBankConnection(reviewing.id), result => {
      if (!result.ok) return setProblem(FAILURES[result.reason]);
      setAttemptId(result.attemptId); setBank({ name: result.institution, validUntil: result.validUntil, accounts: result.accounts });
      setBankAccountId(result.bankAccountId); setTarget(result.accountId);
      void compare(result.attemptId, result.bankAccountId, result.accountId);
    });
    else if (pending) { setStage("leaving"); void attempt(() => resumeBankConsent(pending), result => connected(pending, result)); }
  }
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void Promise.resolve().then(takeUp);
    // Once per visit; nothing it reads changes while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ends the authorisation, unless the account is read on opening. */
  const end = (id: string) => endBankConsent(id).then(({ revoked }) => { if (!revoked) setProblem(NOT_REVOKED); }, () => setProblem(NOT_REVOKED));
  function leave() {
    const ending = attemptId;
    startOver();
    if (ending) void end(ending);
  }

  function requestId(...what: unknown[]) {
    const key = JSON.stringify(what);
    if (intention.current.what !== key) intention.current = { what: key, id: newQuickEntryId() };
    return intention.current.id;
  }
  function save(categories: Record<string, string>) {
    if (!compared) return;
    const options = { categories, lasting: lasting && canKeep && !reviewing, balance };
    const { from, choices } = answers;
    void attempt(() => importBankMovements(attemptId, compared.readingId, from, choices, requestId(compared.readingId, from, choices, options), options), result => {
      if (!result.ok) return result.reason === "changed" ? void compare(attemptId, bankAccountId, target, true, REFUSED.changed) : setProblem(REFUSED[result.reason]);
      sessionStorage.removeItem(PENDING_KEY);
      setSaved(result); setStage("saved");
      void end(attemptId);
    });
  }
  const undo = (importId: string) => void attempt(() => undoBankMovements(importId), result => setUndone(result ?? { removed: 0, kept: 0 }));

  const matching = findBanks(institutions, typed);
  const listed = everyBank || typed.trim() ? matching : matching.slice(0, LISTED);
  const step = stage === "account" ? 1 : stage === "review" ? 2 : 0;
  const testing = !realBanks && <p className="text-xs text-[var(--amber)] mt-1">{returnAddress ? uiText("Test environment") : uiText("Simulation · fictional data")}</p>;

  return (
    <div className="space-y-4 max-w-3xl ph-route" aria-busy={busy}>
      <div>
        <Link href={reviewing ? "/import/bank" : "/import"} className="text-xs text-[var(--accent-text)]">{reviewing ? uiText("← Banks") : uiText("← Import a file instead")}</Link>
        <h1 ref={heading} tabIndex={-1} className="text-lg font-semibold ph-route-title mt-2 outline-none">{reviewing ? uiText("Review movements") : uiText("Connect a bank")}</h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          {stage === "account" ? <><span translate="no">{bank.name}</span>{" · "}{uiText("access until {date}", { date: day(bank.validUntil) })}</>
            : stage === "review" && reading ? <><span translate="no">{bank.name} → {accountName}</span>{" · "}{uiText("since {date}", { date: day(answers.from) })}{" "}
                <button type="button" className="bank-change" aria-expanded={changingDay} onClick={() => setChangingDay(!changingDay)}>{uiText("change")}</button></>
            : stage === "saved" || reviewing ? null : uiText("Movements come in by themselves, and you stop typing them in.")}
        </p>
        {testing}
      </div>

      {!reviewing && stage !== "saved" && (
        <ol className="bank-steps">
          {STEPS.map((name, i) => <li key={name} data-done={i < step} aria-current={i === step ? "step" : undefined}><span aria-hidden>{i < step ? "✓" : i + 1} </span>{uiText(name)}</li>)}
        </ol>
      )}

      {problem && <div role="alert" className="text-sm text-[var(--red)]">
        <p>{uiText(problem)}</p>
        {problem === FAILURES.setup_redirect && returnAddress && <p className="text-xs break-all" translate="no"><code>{returnAddress}</code></p>}
      </div>}

      {stage === "bank" && <>
        {failed ? <button type="button" className="btn-secondary" onClick={() => { setProblem(""); window.location.reload(); }}>{uiText("Try again")}</button> : (
          <div className="card p-4 md:p-5">
            <label className="block text-sm">{uiText("Which bank is yours?")}
              <input type="search" className="input mt-1.5" placeholder={uiText("Search by name")} autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} />
            </label>
            <ul className="mt-2">
              {listed.map(i => (
                <li key={i.id} className="border-t border-[var(--border)] first:border-0">
                  <button type="button" className="bank-option" disabled={busy} onClick={() => connect(i)}>
                    <BankMark name={i.name} />
                    <span className="flex-1 min-w-0"><span translate="no" className="block text-sm font-semibold">{i.name}</span>
                      {i.scenario && <span className="block text-xs text-[var(--muted)]">{uiText(SCENARIOS[i.scenario])}</span>}</span>
                    {busy && institution?.id === i.id ? <span className="text-xs text-[var(--muted)]">{uiText("Connecting…")}</span> : <span aria-hidden className="text-[var(--muted)] rtl:-scale-x-100">→</span>}
                  </button>
                </li>
              ))}
            </ul>
            {matching.length === 0 && <p role="status" className="text-sm text-[var(--muted)] py-3">{uiText("No bank with that name. You can import a file from it instead.")}</p>}
            {listed.length < matching.length && <button type="button" className="min-h-11 text-sm text-[var(--accent-text)]" onClick={() => setEveryBank(true)}>{uiText("Show all {count} banks", { count: matching.length })}</button>}
          </div>
        )}
        <div className="card p-4 md:p-5">
          <ul className="space-y-2.5 text-sm">
            {[
              uiText("Read only: it sees accounts, balances and movements."),
              uiText("It cannot make payments or transfers."),
              uiText("You sign in on your bank's own page. Money OS never sees your password."),
              canKeep ? uiText("Disconnect whenever you like. Access ends by itself after 90 days.") : uiText("Access ends as soon as you finish."),
            ].map(promise => <li key={promise} className="flex gap-2"><span aria-hidden className="text-[var(--green)]">✓</span><span>{promise}</span></li>)}
          </ul>
          {returnAddress && !realBanks && <p className="text-xs text-[var(--amber)] mt-3">{uiText("This is the test environment: use only the test sign-in, never the one of your real bank.")}</p>}
          {!canImport && <p className="text-xs text-[var(--muted)] mt-3">{uiText("Nothing on this page is saved in Money OS.")}</p>}
        </div>
      </>}

      {stage === "consent" && institution && (
        <div className="card p-4 md:p-5 space-y-3">
          <p className="text-xs font-medium text-[var(--amber)]">{uiText("Simulated bank page")}</p>
          <h2 className="text-lg font-semibold">{uiText("Allow Money OS to read your accounts at {bank}?", { bank: institution.name })}</h2>
          <p className="text-sm text-[var(--muted)]">{uiText("With a real bank you would sign in on the bank's own page. Money OS never asks for your bank password.")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={busy} onClick={() => attempt(() => completeBankConsent(attemptId, true), result => connected(attemptId, result))}>{uiText("Allow")}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => attempt(() => completeBankConsent(attemptId, false), result => connected(attemptId, result))}>{uiText("Refuse")}</button>
            <button type="button" className="btn-secondary" onClick={leave}>{uiText("Back")}</button>
          </div>
        </div>
      )}

      {stage === "leaving" && <p role="status" className="text-sm text-[var(--muted)]">{busy ? uiText("Back from the bank. Reading your accounts…") : uiText("Opening the bank's page…")}</p>}

      {stage === "account" && (bank.accounts.length === 0 ? (
        <div className="card p-4 md:p-5 space-y-3">
          <p className="text-sm">{realBanks ? uiText("Enable Banking gives only the accounts you linked to your application there, and none of these is. Link this account at Enable Banking and connect again.") : uiText("The bank gave access but listed no accounts that can be read. Go back and choose another bank.")}</p>
          <button type="button" className="btn-secondary" onClick={leave}>{uiText("Back")}</button>
        </div>
      ) : <>
        <fieldset className="card p-4 md:p-5">
          <legend className="sr-only">{uiText("Account at the bank")}</legend>
          <h2 aria-hidden className="text-lg font-semibold mb-2">{bank.accounts.length === 1 ? uiText("Account found at the bank") : uiText("Which account at the bank?")}</h2>
          <div className="space-y-2">
            {bank.accounts.map(a => {
              const read = found[a.id] as BankReadingView | undefined;
              return (
                <BankChoice key={a.id} name="bank-account" single={bank.accounts.length === 1} checked={a.id === bankAccountId} disabled={busy} onChoose={() => chooseBankAccount(a)}
                  title={a.name || uiText("Account")} mark={bank.name}
                  detail={a.blocked ? uiText(BLOCKED[a.blocked]) : bankAccountName("", a.ending).trim()}
                  end={read ? read.bookedBalance && <Money value={Number(read.bookedBalance.amount)} currency={read.bookedBalance.currency} /> : busy && a.id === bankAccountId ? <span className="text-xs font-normal text-[var(--muted)]">{uiText("Reading the account…")}</span> : null} />
              );
            })}
          </div>
        </fieldset>

        {bankAccount && !bankAccount.blocked && <>
          <fieldset className="card p-4 md:p-5">
            <legend className="sr-only">{uiText("Where do the movements go?")}</legend>
            <h2 aria-hidden className="text-lg font-semibold mb-2">{uiText("Where do the movements go?")}</h2>
            <div className="space-y-2">
              {targets.accounts.map(a => {
                const used = a.taken ? uiText("Already receives data from another connection") : a.bank !== null && a.id !== bankAccount.home ? uiText("Already receives from {bank}", { bank: a.bank }) : null;
                return <BankChoice key={a.id} name="target" checked={a.id === target} disabled={busy || used !== null} onChoose={() => setTarget(a.id)} title={a.name}
                  detail={used ?? <>{a.id === bankAccount.home ? uiText("Already receives these movements") : uiText("Already in Money OS")}{" · "}<Money value={Number(a.balance)} currency={a.currency} /></>} />;
              })}
              {bankAccount.home === null && <BankChoice name="target" checked={target === NEW} disabled={busy || (here !== undefined && here.bookedBalance === null)} onChoose={() => setTarget(NEW)}
                title={uiText("Create a new account")} detail={here?.bookedBalance === null ? uiText("The bank did not say the balance, so it cannot start from here.") : uiText("It gets the bank's name and balance")} />}
            </div>
          </fieldset>
          <div className="card p-4 md:p-5 space-y-4">
            {canKeep && <Toggle label={uiText("Read the bank every time I open Money OS")} hint={uiText("Up to {count} times a day", { count: DAILY_READINGS })} checked={lasting} disabled={busy} onChange={setLasting} />}
            <Toggle label={canKeep && lasting ? uiText("Keep the balance the same as the bank's") : uiText("Use the bank's balance")} checked={balance && here?.bookedBalance !== null} disabled={busy || !here?.bookedBalance} onChange={setBalance}
              hint={here?.bookedBalance ? <>{uiText("Balance")}: {chosen && Number(chosen.balance) !== Number(here.bookedBalance.amount) && <><Money value={Number(chosen.balance)} currency={chosen.currency} />{" → "}</>}<Money value={Number(here.bookedBalance.amount)} currency={here.bookedBalance.currency} /></>
                : here ? uiText("The bank did not say the balance.") : undefined} />
          </div>
        </>}

        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn min-h-11" disabled={busy || !here || !bankAccount || bankAccount.blocked !== null} onClick={() => void compare(attemptId, bankAccountId, target)}>{busy && here ? uiText("Please wait…") : uiText("Continue")}</button>
          <button type="button" className="btn-secondary" onClick={leave}>{uiText("Back")}</button>
        </div>
      </>)}

      {stage === "review" && !reading && (busy
        ? <p role="status" className="text-sm text-[var(--muted)]">{uiText("Reading the account…")}</p>
        : <Link href="/import/bank" className="btn-secondary">{uiText("Back")}</Link>)}
      {stage === "review" && reading && compared && <>
        {changingDay && (
          <label className="card p-4 block text-sm">{uiText("First day to bring in")}
            <input type="date" className="input mt-1.5 max-w-60 block" value={answers.from} min={reading.period.from} max={reading.period.to} disabled={busy} onChange={e => e.target.value && setAnswers({ ...answers, from: e.target.value })} />
            <span className="block text-xs text-[var(--muted)] mt-1.5">{uiText("Choose a later day if a file already covers the earlier ones.")}</span>
          </label>
        )}
        <BankReview reading={reading} comparison={compared} categories={targets.categories} answers={answers} setAnswers={setAnswers} turnsOn={lasting && canKeep && !reviewing} busy={busy}
          readAgain={() => void compare(attemptId, bankAccountId, target, false)} save={save}
          back={() => { if (reviewing) { void end(attemptId); router.push("/import/bank"); } else { setProblem(""); setStage("account"); } }} />
      </>}

      {stage === "saved" && saved && (
        <div className="card p-5 space-y-3" role="status">
          {undone ? <p className="text-sm">{undone.kept > 0 ? uiText("Import undone. {removed} removed; {kept} kept because you changed them.", undone) : uiText("Import undone.")}</p> : <>
            <h2 className="text-lg font-semibold"><span aria-hidden className="text-[var(--green)]">✓ </span>
              {saved.created === 1 ? uiText("1 movement saved in {account}", { account: accountName }) : saved.created > 1 ? uiText("{count} movements saved in {account}", { count: saved.created, account: accountName }) : saved.connected ? uiText("{bank} is connected", { bank: bank.name }) : uiText("Your answers are saved")}</h2>
            <div className="text-sm text-[var(--muted)] space-y-1">
              {saved.linked > 0 && <p>{uiText("Matched to entries you already had: {count}", { count: saved.linked })}</p>}
              {saved.waiting > 0 && <p>{saved.waiting === 1 ? uiText("1 movement waits for your answer.") : uiText("{count} movements wait for your answer.", { count: saved.waiting })}</p>}
              {saved.connected && <p>{uiText("From now on, Money OS reads the bank when you open it and tells you what came in.")}</p>}
            </div>
          </>}
          <div className="flex flex-wrap items-center gap-3">
            {saved.importId && saved.created > 0 && !undone
              ? <><Link href={`/transactions?import=${saved.importId}`} className="btn inline-flex items-center min-h-11">{uiText("See only these")}</Link><Link href="/import/bank" className="btn-secondary">{uiText("Banks")}</Link></>
              : <Link href="/import/bank" className="btn inline-flex items-center min-h-11">{uiText("Banks")}</Link>}
            {saved.importId && !undone && <button type="button" data-changes className="min-h-11 px-2 text-sm text-[var(--red)]" disabled={busy} onClick={() => undo(saved.importId!)}>{uiText("Undo")}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

/** The bank's initials, where an app of one bank would have its logo. */
export function BankMark({ name }: { name: string }) {
  return <span aria-hidden translate="no" className="bank-mark">{bankInitials(name)}</span>;
}

/** One answer of a question with a few: a whole line to press, or just the line when there is no other. */
function BankChoice({ name, title, detail, end, mark, single = false, checked, disabled, onChoose }: {
  name: string; title: string; detail: React.ReactNode; end?: React.ReactNode; mark?: string; single?: boolean; checked: boolean; disabled: boolean; onChoose: () => void;
}) {
  const body = <>
    {mark && <BankMark name={mark} />}
    <span className="flex-1 min-w-0"><span translate="no" className="block text-sm font-semibold break-words">{title}</span><span className="block text-xs text-[var(--muted)]">{detail}</span></span>
    {end && <span className="text-base font-semibold text-end">{end}</span>}
  </>;
  return single ? <div className="flex items-center gap-3 min-h-11">{body}</div>
    : <label className="bank-choice" data-disabled={disabled && !checked}><input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChoose} />{body}</label>;
}
