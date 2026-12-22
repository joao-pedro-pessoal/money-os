"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { adoptBankBalance, completeBankConsent, disconnectBank, endBankConsent, importBankMovements, openBankConnection, readBankAccount, resumeBankConsent, startBankConsent, undoBankMovements, type BankAccountView, type BankConnectionView, type BankInstitutionView, type BankReadingView } from "@/actions/banking";
import { movementStates, planImport, type Choices, type RecordedEntry } from "@/lib/banking/reconcile";
import type { Balance, IncompleteReason, Movement, ReviewReason } from "@/lib/banking/reading";
import type { BankingFailure, FixtureScenario } from "@/lib/banking/types";
import { formatFor } from "@/lib/format";
import { newQuickEntryId } from "@/lib/money/quickEntryId";
import type { ImportBlock, ImportOutcome } from "@/actions/bankingImport";
import BankConnections from "./BankConnections";
import { FAILURES } from "./bankTexts";
import { useLanguage } from "./LanguageContext";
import { Money } from "./PrivacyContext";
import ResponsiveTable from "./ResponsiveTable";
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
const INCOMPLETE: Record<IncompleteReason, string> = {
  page_failed: "The bank stopped answering before the end of the list.",
  repeated_page: "The bank repeated a page, so the rest could not be read.",
  too_many: "There are more movements than can be read at once.",
  unreadable: "Some of the bank's answer could not be read.",
};
const REVIEW: Record<ReviewReason, string> = {
  unknown_status: "Unknown status",
  other_currency: "In another currency",
  no_date: "No booking date",
  conflicting_reference: "Same reference, different details",
  possible_repeat: "May be listed twice",
};

const BLOCKED: Record<ImportBlock, string> = {
  real_ledger: "Importing is only possible in the test copy with its own database, so test movements never mix with your own.",
  incomplete: "An incomplete reading cannot be imported. Read the account again.",
  no_identity: "The bank did not identify this account in a lasting way, so a repeat could not be recognised. It cannot be imported.",
  account_kind: "Only a bank account that holds just money can receive these movements.",
  not_euro: "For now only accounts in euros can receive these movements.",
  other_sync: "This account already receives data from another connection, so nothing is imported into it.",
};
const REFUSED: Record<Extract<ImportOutcome, { ok: false }>["reason"] | BankingFailure, string> = {
  ...FAILURES,
  ...BLOCKED,
  changed: "Something changed since this reading. Nothing was imported. Read the account again.",
  undone: "This import was undone. Read the account again to import it.",
  nothing: "There is nothing to import with these choices.",
};
const UNDECIDED = { duplicate: "Possible duplicate", removed: "Imported before and removed here", transfer: "May be a transfer between your accounts" } as const;

type Stage = "choose" | "consent" | "leaving" | "accounts";

const NOT_REVOKED = "Disconnected here, but the bank did not confirm. Remove the access at your bank too.";

export default function BankPreview({ institutions, accounts, connections = [], canKeep = false, failed = null, returnAddress = null }: {
  institutions: BankInstitutionView[];
  accounts: { id: string; name: string; currency: string }[];
  /** Accounts already read on opening. */
  connections?: BankConnectionView[];
  /** This copy can remember a connection after it closes. */
  canKeep?: boolean;
  /** Why there are no banks to choose from. */
  failed?: BankingFailure | null;
  /** Where the real provider sends people back to; null while the banks are invented. */
  returnAddress?: string | null;
}) {
  const uiText = useText();
  const { locale } = formatFor(useLanguage().language);
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("choose");
  const [institutionId, setInstitutionId] = useState(institutions[0]?.id ?? "");
  const [attemptId, setAttemptId] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [bankAccounts, setBankAccounts] = useState<BankAccountView[]>([]);
  const [bankAccountId, setBankAccountId] = useState("");
  const [compareWith, setCompareWith] = useState("");
  const [reading, setReading] = useState<BankReadingView | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(failed ? FAILURES[failed] : "");
  const [imported, setImported] = useState<{ importId: string | null; created: number; linked: number } | null>(null);
  /** Wanted when connecting, and still wanted when importing. */
  const [lasting, setLasting] = useState(canKeep);
  /** The bank was asked for long enough, so the choice is still open when importing. */
  const [offered, setOffered] = useState(false);
  /** This authorisation is read on opening, so closing the page does not end it. */
  const [kept, setKept] = useState(false);
  const [notice, setNotice] = useState<{ text: string; values?: Record<string, number> } | null>(null);
  /** First day to import; empty until chosen, which means the whole period. */
  const [from, setFrom] = useState("");
  // One id per intention: pressing again after a lost answer repeats it, and changing anything starts another.
  const intention = useRef({ what: "", id: "" });
  // An answer that arrives after cancelling belongs to nothing on screen.
  const run = useRef(0);

  const institution = institutions.find(i => i.id === institutionId);
  const [bankName, setBankName] = useState("");
  const bankAccount = bankAccounts.find(a => a.id === bankAccountId);
  const day = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC" });

  async function attempt<T>(work: () => Promise<T>, done: (value: T) => void) {
    const mine = ++run.current;
    setBusy(true); setProblem("");
    try {
      const value = await work();
      if (mine === run.current) done(value);
    } catch {
      if (mine === run.current) setProblem("Could not reach Money OS. Try again.");
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }

  function reset(message = "") {
    run.current++;
    sessionStorage.removeItem(PENDING_KEY);
    setStage("choose"); setAttemptId(""); setValidUntil(""); setBankAccounts([]); setBankAccountId(""); setBankName("");
    setReading(null); setChoices({}); setBusy(false); setProblem(message); setFrom(""); setImported(null); setNotice(null);
    setLasting(canKeep); setOffered(false); setKept(false);
    router.refresh();
  }

  const connect = () => attempt(() => startBankConsent(institutionId, lasting), result => {
    if (!result.ok) return setProblem(FAILURES[result.reason]);
    setAttemptId(result.attemptId);
    if (result.url === null) return setStage("consent");
    sessionStorage.setItem(PENDING_KEY, result.attemptId);
    setStage("leaving");
    window.location.assign(result.url);
  });

  function connected(result: Awaited<ReturnType<typeof resumeBankConsent>>) {
    if (!result.ok) return reset(FAILURES[result.reason]);
    setBankName(result.institution); setValidUntil(result.validUntil); setBankAccounts(result.accounts); setOffered(result.lasting); setLasting(result.lasting); setStage("accounts");
  }

  // Back from the bank: the return address said nothing, so ask.
  useEffect(() => {
    const pending = returnAddress && sessionStorage.getItem(PENDING_KEY);
    if (!pending) return;
    let current = true;
    resumeBankConsent(pending).then(
      result => { if (current) { setAttemptId(pending); connected(result); } },
      () => { if (current) setProblem("Could not reach Money OS. Try again."); },
    );
    return () => { current = false; };
    // Once per visit; nothing it reads changes while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const answer = (approved: boolean) => attempt(() => completeBankConsent(attemptId, approved), connected);

  function stop() {
    const ending = attemptId;
    reset();
    if (ending) endBankConsent(ending).then(
      ({ revoked }) => { if (!revoked) setProblem(NOT_REVOKED); },
      () => setProblem(NOT_REVOKED),
    );
  }

  const openConnection = (id: string) => void attempt(() => openBankConnection(id), result => {
    if (!result.ok) { router.refresh(); return setProblem(FAILURES[result.reason]); }
    setAttemptId(result.attemptId); setKept(true); connected(result);
    setBankAccountId(result.bankAccountId); setCompareWith(result.accountId);
    void read(result.bankAccountId, result.accountId, result.attemptId);
  });
  const disconnect = (id: string) => void attempt(() => disconnectBank(id), ({ revoked }) => {
    if (!revoked) setProblem(NOT_REVOKED);
    router.refresh();
  });

  function requestId(...what: unknown[]) {
    const key = JSON.stringify(what);
    if (intention.current.what !== key) intention.current = { what: key, id: newQuickEntryId() };
    return intention.current.id;
  }

  /** Reads again so the page shows what is recorded now, keeping what was just said. */
  const readAgain = () => void read(bankAccountId, compareWith);

  function importMovements(readingId: string, from: string) {
    const turnOn = offered && lasting && !kept;
    setNotice(null);
    void attempt(() => importBankMovements(attemptId, readingId, from, choices, requestId(readingId, from, choices, turnOn), turnOn), result => {
      if (!result.ok) return setProblem(REFUSED[result.reason]);
      setImported(result);
      if (result.connected) { setKept(true); setNotice({ text: "This account is now read every time you open Money OS." }); }
      readAgain();
    });
  }
  function undo(importId: string) {
    void attempt(() => undoBankMovements(importId), result => {
      setImported(null);
      setNotice(result && result.kept > 0
        ? { text: "Import undone. {removed} removed; {kept} kept because you changed them.", values: result }
        : { text: "Import undone." });
      readAgain();
    });
  }
  function adoptBalance(readingId: string, seen: string) {
    setNotice(null);
    void attempt(() => adoptBankBalance(attemptId, readingId, seen, requestId(readingId, seen)), result => {
      if (result.error) return setProblem(result.error);
      setNotice({ text: "Balance updated." });
      readAgain();
    });
  }

  const read = (account: string, compare: string, from = attemptId) => attempt(() => readBankAccount(from, account, compare || null), result => {
    // The previous reading stays, with its own time on it.
    if (!result.ok) return setProblem(FAILURES[result.reason]);
    setReading(result.reading); setChoices({});
  });

  function chooseBankAccount(id: string) {
    setBankAccountId(id); setReading(null); setChoices({}); setFrom(""); setImported(null); setNotice(null);
    if (id) void read(id, compareWith);
  }
  function chooseComparison(id: string) {
    setCompareWith(id); setFrom(""); setImported(null); setNotice(null);
    setReading(current => current && { ...current, comparison: null }); setChoices({});
    if (bankAccountId) void read(bankAccountId, id);
  }

  return (
    <div className="space-y-4" aria-busy={busy}>
      {problem && <p role="alert" className="text-sm text-[var(--red)]">{uiText(problem)}</p>}
      {problem === FAILURES.setup_redirect && returnAddress && <p className="text-xs break-all" translate="no"><code>{returnAddress}</code></p>}

      {stage === "choose" && <BankConnections connections={connections} busy={busy} day={day} locale={locale} open={openConnection} disconnect={disconnect} />}

      {stage === "choose" && institutions.length > 0 && (
        <div className="card p-4 space-y-3">
          <h2 className="text-sm font-semibold">{uiText("Choose the bank")}</h2>
          {returnAddress ? (
            <select className="input" aria-label={uiText("Choose the bank")} value={institutionId} disabled={busy} onChange={e => setInstitutionId(e.target.value)}>
              {institutions.map(i => <option key={i.id} value={i.id} translate="no">{i.name}</option>)}
            </select>
          ) : (
            <ul className="space-y-2">
              {institutions.map(i => (
                <li key={i.id}>
                  <label className="flex items-center gap-3 min-h-11 text-sm cursor-pointer">
                    <input type="radio" name="bank" value={i.id} checked={i.id === institutionId} disabled={busy} onChange={() => setInstitutionId(i.id)} />
                    <span>
                      <span translate="no">{i.name}</span>
                      {i.scenario && <span className="block text-xs text-[var(--muted)]">{uiText(SCENARIOS[i.scenario])}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {returnAddress && <p className="text-xs text-[var(--muted)]">{uiText("You will leave Money OS and come back to this tab. Use only the test sign-in, never the one of your real bank.")}</p>}
          {canKeep && (
            <label className="flex items-start gap-3 min-h-11 text-sm cursor-pointer">
              <input type="checkbox" className="mt-1" checked={lasting} disabled={busy} onChange={e => setLasting(e.target.checked)} />
              <span>{uiText("Import by itself every time I open Money OS")}
                <span className="block text-xs text-[var(--muted)]">{uiText("The connection is kept encrypted on this computer, for up to 90 days. Only movements that need no decision enter by themselves.")}</span>
              </span>
            </label>
          )}
          <button type="button" className="btn" disabled={busy || !institution} onClick={connect}>{busy ? uiText("Connecting…") : uiText("Connect")}</button>
        </div>
      )}

      {stage === "consent" && institution && (
        <div className="card p-4 space-y-3">
          <p className="text-xs font-medium" style={{ color: "var(--amber)" }}>{uiText("Simulated bank page")}</p>
          <h2 className="text-sm font-semibold">{uiText("Allow Money OS to read your accounts at {bank}?", { bank: institution.name })}</h2>
          <ul className="list-disc ps-5 text-xs text-[var(--muted)] space-y-1">
            <li>{uiText("It can read accounts, balances and movements.")}</li>
            <li>{uiText("It cannot make payments or transfers.")}</li>
            <li>{uiText("With a real bank you would sign in on the bank's own page. Money OS never asks for your bank password.")}</li>
            <li>{uiText("The connection is forgotten when you disconnect, and after 15 minutes.")}</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={busy} onClick={() => answer(true)}>{uiText("Allow")}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => answer(false)}>{uiText("Refuse")}</button>
            <button type="button" className="btn-secondary" onClick={stop}>{uiText("Cancel")}</button>
          </div>
        </div>
      )}

      {stage === "leaving" && <p role="status" className="text-sm text-[var(--muted)]">{uiText("Opening the bank's page…")}</p>}

      {stage === "accounts" && (
        <>
          <div className="card p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold" translate="no">{bankName}</h2>
                <p className="text-xs text-[var(--muted)] mt-1">{uiText("Reading allowed until {date}", { date: day(validUntil) })}</p>
              </div>
              <button type="button" className="btn-secondary" onClick={stop}>{kept ? uiText("Close") : uiText("Disconnect")}</button>
            </div>
            {bankAccounts.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{uiText("The bank gave access but listed no accounts that can be read. Disconnect and choose another bank.")}</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs block">
                  <span className="text-[var(--muted)]">{uiText("Account at the bank")}</span>
                  <select className="input mt-1" value={bankAccountId} disabled={busy} onChange={e => chooseBankAccount(e.target.value)}>
                    <option value="">{uiText("— choose —")}</option>
                    {bankAccounts.map(a => <option key={a.id} value={a.id} translate="no">{[`${a.name || uiText("Account")}${a.ending ? ` •••• ${a.ending}` : ""}`, a.currency].filter(Boolean).join(" · ")}</option>)}
                  </select>
                </label>
                <label className="text-xs block">
                  <span className="text-[var(--muted)]">{uiText("Compare with your account")}</span>
                  <select className="input mt-1" value={compareWith} disabled={busy || accounts.length === 0} onChange={e => chooseComparison(e.target.value)}>
                    <option value="">{accounts.length === 0 ? uiText("No bank accounts in Money OS") : uiText("— do not compare —")}</option>
                    {accounts.map(a => <option key={a.id} value={a.id} translate="no">{`${a.name} · ${a.currency}`}</option>)}
                  </select>
                </label>
              </div>
            )}
          </div>
          {busy && !reading && <p role="status" className="text-sm text-[var(--muted)]">{uiText("Reading the account…")}</p>}
          {imported && (
            <div role="status" className="card p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{uiText("Imported: {created} new, {linked} matched to entries you already had.", { created: imported.created, linked: imported.linked })}</span>
              {imported.importId && <button type="button" className="btn-secondary" disabled={busy} onClick={() => undo(imported.importId!)}>{uiText("Undo import")}</button>}
            </div>
          )}
          {notice && <p role="status" className="text-sm">{uiText(notice.text, notice.values)}</p>}
          {reading && bankAccount && (
            <BankReading lasting={offered && !kept ? lasting : null} setLasting={setLasting} from={from || (reading.comparison?.status === "compared" && reading.comparison.startsOn) || reading.period.from} setFrom={setFrom} accountName={accounts.find(a => a.id === compareWith)?.name ?? ""} importMovements={importMovements} adoptBalance={adoptBalance} reading={reading} choices={choices} setChoices={setChoices} busy={busy} day={day} locale={locale}
              refresh={() => read(bankAccountId, compareWith)} />
          )}
        </>
      )}
    </div>
  );
}

function BankReading({ lasting, setLasting, from, setFrom, accountName, importMovements, adoptBalance, reading, choices, setChoices, busy, day, locale, refresh }: {
  reading: BankReadingView; choices: Choices; setChoices: (choices: Choices) => void; busy: boolean;
  day: (value: string) => string; locale: string; refresh: () => void; accountName: string;
  from: string; setFrom: (day: string) => void;
  /** Whether importing also turns on reading by itself; null when that is not a question here. */
  lasting: boolean | null; setLasting: (lasting: boolean) => void;
  importMovements: (readingId: string, from: string) => void; adoptBalance: (readingId: string, seen: string) => void;
}) {
  const uiText = useText();
  const { comparison, totals, currency } = reading;
  const compared = comparison?.status === "compared" ? comparison : null;
  const states = compared ? movementStates(reading.booked, compared.candidates, choices, compared.marks) : null;
  const plan = states ? planImport(reading.booked, states, from) : null;
  const importable = compared && compared.blocked === null ? compared : null;
  const difference = importable && reading.bookedBalance ? Number(reading.bookedBalance.amount) - Number(importable.balance) : 0;
  const entries = new Map(compared?.entries.map(e => [e.id, e]));
  const count = (state: string) => Object.values(states ?? {}).filter(s => s.state === state).length;
  const describe = (e: RecordedEntry) =>
    [day(e.day), e.description || uiText("No description"), e.category, e.transfer ? uiText("part of a transfer") : null].filter(Boolean).join(" · ");
  const when = (m: Movement) => (m.day ? day(m.day) : "—");
  const money = (value: string, unit = currency) => <Money value={Number(value)} currency={unit} />;

  const balance = (label: string, value: Balance | null) => (
    <div className="card p-4">
      <div className="text-xs text-[var(--muted)]">{uiText(label)}</div>
      {value
        ? <><div className="font-semibold mt-1">{money(value.amount, value.currency)}</div>
            {value.day && <div className="text-xs text-[var(--muted)] mt-1">{day(value.day)}</div>}</>
        : <div className="text-sm text-[var(--muted)] mt-1">{uiText("The bank did not say")}</div>}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
        <span>{uiText("{from} to {to} · last read {time}", { from: day(reading.period.from), to: day(reading.period.to), time: new Date(reading.readAt).toLocaleString(locale) })}</span>
        <button type="button" className="btn-secondary" disabled={busy} onClick={refresh}>{busy ? uiText("Reading the account…") : uiText("Read again")}</button>
      </div>

      {reading.incomplete.length > 0 && (
        <div role="alert" className="rounded-lg border p-3 text-xs space-y-1" style={{ borderColor: "var(--amber)" }}>
          <div style={{ color: "var(--amber)" }}>{uiText("This reading is incomplete. The totals below cover only what arrived.")}</div>
          {reading.incomplete.map(reason => <p key={reason} className="text-[var(--muted)]">{uiText(INCOMPLETE[reason])}</p>)}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {balance("Booked balance", reading.bookedBalance)}
        {balance("Available balance", reading.availableBalance)}
      </div>

      <div className="card p-4 space-y-3">
        <h2 className="text-sm font-semibold">{uiText("Booked movements")}</h2>
        <p className="text-xs text-[var(--muted)]">
          {totals.count === 1 ? uiText("1 movement") : uiText("{count} movements", { count: totals.count })}
          {" · "}{uiText("Out")} {money(totals.debits)}{" · "}{uiText("In")} {money(totals.credits)}{" · "}{uiText("Net")} {money(totals.net)}
        </p>
        {reading.unexplained !== null && (Number(reading.unexplained) === 0
          ? <p className="text-xs text-[var(--green)]">{uiText("The opening balance plus these movements gives the booked balance.")}</p>
          : <p className="text-xs text-[var(--amber)]">{uiText("These movements do not explain the booked balance. Difference:")} {money(reading.unexplained)}</p>)}
        {comparison?.status === "other_currency" && <p className="text-xs text-[var(--amber)]">{uiText("Your account is in another currency, so nothing was compared.")}</p>}
        {states && (
          <p className="text-xs" role="status">
            {uiText("New: {new} · Already recorded: {linked} · To decide: {undecided}", { new: count("new"), linked: count("linked") + count("imported"), undecided: count("undecided") + count("changed") })}
          </p>
        )}
        {reading.booked.length === 0 ? <p className="text-sm text-[var(--muted)]">{uiText("No movements in this period.")}</p> : (
          <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table text-xs">
            <thead><tr>
              <th>{uiText("Description")}</th><th>{uiText("Date")}</th><th className="text-right">{uiText("Amount")}</th><th>{uiText("In Money OS")}</th>
            </tr></thead>
            <tbody>
              {reading.booked.map(m => {
                const state = states?.[m.id];
                const linked = state?.state === "linked" ? entries.get(state.entryId) : undefined;
                const offered = compared?.candidates[m.id]?.filter(id => state?.state === "linked" && state.entryId === id || state?.state === "undecided" && state.options.includes(id) || (state?.state === "skipped" || state?.state === "new" && choices[m.id] === "new") && !Object.values(states!).some(s => s.state === "linked" && s.entryId === id)) ?? [];
                return (
                  <tr key={m.id}>
                    <td><span translate="no">{m.description || "—"}</span></td>
                    <td>{when(m)}</td>
                    <td className="text-right">{money(m.amount, m.currency)}</td>
                    <td>
                      {!state ? <span className="text-[var(--muted)]">{uiText("Not compared")}</span>
                        : state.state === "imported" ? <span className="text-[var(--muted)]">{uiText("Already imported")}</span>
                        : compared?.marks[m.id] === "changed" ? <label className="block bank-match">
                            <span className={state.state === "changed" ? "text-[var(--amber)]" : "text-[var(--muted)]"}>{uiText("Already imported, but the bank now shows another amount. Check it yourself.")}</span>
                            <select className="input mt-1" value={state.state === "changed" ? "" : "skip"} aria-label={uiText("Is this already recorded?")} onChange={e => setChoices({ ...choices, [m.id]: e.target.value })}>
                              <option value="">{uiText("— decide —")}</option>
                              <option value="skip">{uiText("Checked, keep what I have")}</option>
                            </select>
                          </label>
                        : offered.length === 0 && !compared?.marks[m.id] ? <span className="text-[var(--green)]">{uiText("New")}</span>
                        : <label className="block bank-match">
                            <span className={state.state === "undecided" ? "text-[var(--amber)]" : "text-[var(--muted)]"}>
                              {state.state === "undecided" ? uiText(UNDECIDED[state.why]) : linked ? uiText("Already recorded") : state.state === "skipped" ? uiText("Left out") : uiText("New")}
                            </span>
                            {compared?.mirrors[m.id]?.slice(0, 3).map(id => <span key={id} className="block text-[var(--muted)]" translate="no">{describe(entries.get(id)!)}</span>)}
                            <select className="input mt-1" value={linked ? linked.id : state.state === "new" ? "new" : state.state === "skipped" ? "skip" : ""}
                              aria-label={uiText("Is this already recorded?")}
                              onChange={e => setChoices({ ...choices, [m.id]: e.target.value })}>
                              <option value="">{uiText("— decide —")}</option>
                              {offered.map(id => <option key={id} value={id} translate="no">{describe(entries.get(id)!)}</option>)}
                              <option value="new">{offered.length > 0 ? uiText("None of these, it is new") : uiText("Import it as new")}</option>
                              <option value="skip">{uiText("Leave it out")}</option>
                            </select>
                          </label>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ResponsiveTable></div>
        )}
        <p className="text-xs text-[var(--muted)]">{importable ? uiText("Your choices are saved only when you import. Entries you already had keep their category and notes.") : uiText("Your choices only change this page. Nothing is imported, and your entries keep their category and notes.")}</p>
      </div>

      {compared && compared.blocked && <p className="text-xs text-[var(--muted)]">{uiText(BLOCKED[compared.blocked])}</p>}
      {importable && (
        <div className="card p-4 space-y-3">
          <h2 className="text-sm font-semibold">{uiText("Import into {account}", { account: accountName })}</h2>
          <label className="text-xs block max-w-60">
            <span className="text-[var(--muted)]">{uiText("From this day, included")}</span>
            <input type="date" className="input mt-1" value={from} min={reading.period.from} max={reading.period.to} disabled={busy} onChange={e => setFrom(e.target.value)} />
          </label>
          <p className="text-xs text-[var(--muted)]">{uiText("Choose a later day if a file already covers the earlier ones.")}</p>
          <p className="text-xs" role="status">{uiText("Will add {created} and match {linked}. Left out until you decide: {waiting}.", { created: plan?.create.length ?? 0, linked: plan?.link.length ?? 0, waiting: plan?.waiting.length ?? 0 })}</p>
          {lasting !== null && (
            <label className="flex items-center gap-3 min-h-11 text-sm cursor-pointer">
              <input type="checkbox" checked={lasting} disabled={busy} onChange={e => setLasting(e.target.checked)} />
              {uiText("From now on, import by itself every time I open Money OS")}
            </label>
          )}
          <button type="button" className="btn" disabled={busy || !plan || (!lasting && plan.create.length + plan.link.length + plan.skip.length === 0)} onClick={() => importMovements(importable.readingId, from)}>
            {busy ? uiText("Please wait…") : lasting ? uiText("Import and turn on") : plan && plan.create.length + plan.link.length === 0 && plan.skip.length > 0 ? uiText("Save choices") : uiText("Import movements")}
          </button>
          <p className="text-xs text-[var(--muted)]">{uiText("Importing does not change the account's balance, and it can be undone.")}</p>
        </div>
      )}
      {importable && difference !== 0 && (
        <div className="card p-4 space-y-3">
          <h2 className="text-sm font-semibold">{uiText("The balances differ")}</h2>
          <p className="text-xs text-[var(--muted)]">{uiText("Money OS")} {money(importable.balance)}{" · "}{uiText("Bank")} {money(reading.bookedBalance!.amount)}</p>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => adoptBalance(importable.readingId, importable.balance)}>{uiText("Use the bank's balance")}</button>
        </div>
      )}

      {reading.pending.length > 0 && (
        <div className="card p-4 space-y-2">
          <h2 className="text-sm font-semibold">{uiText("Pending at the bank")}</h2>
          <p className="text-xs text-[var(--muted)]">{uiText("Not booked yet and not in the totals above. They can change or disappear.")}</p>
          <MovementList rows={reading.pending} when={when} money={money} />
        </div>
      )}
      {reading.review.length > 0 && (
        <div className="card p-4 space-y-2">
          <h2 className="text-sm font-semibold">{uiText("To review")}</h2>
          <p className="text-xs text-[var(--muted)]">{uiText("Left out of the totals because something about them is not clear.")}</p>
          <MovementList rows={reading.review} when={when} money={money} note={m => uiText(REVIEW[(m as typeof reading.review[number]).reason])} />
        </div>
      )}
    </div>
  );
}

function MovementList({ rows, when, money, note }: {
  rows: Movement[]; when: (m: Movement) => string; money: (value: string, unit?: string) => React.ReactNode; note?: (m: Movement) => string;
}) {
  return (
    <ul className="divide-y divide-[var(--border)] text-xs">
      {rows.map(m => (
        <li key={m.id} className="flex justify-between gap-3 py-2">
          <span className="min-w-0"><span translate="no" className="break-words">{m.description || "—"}</span>
            <span className="block text-[var(--muted)]">{note ? `${when(m)} · ${note(m)}` : when(m)}</span></span>
          <span className="shrink-0">{money(m.amount, m.currency)}</span>
        </li>
      ))}
    </ul>
  );
}
