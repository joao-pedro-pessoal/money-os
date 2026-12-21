"use client";

import { useEffect, useRef, useState } from "react";
import { completeBankConsent, endBankConsent, readBankAccount, resumeBankConsent, startBankConsent, type BankAccountView, type BankInstitutionView, type BankReadingView } from "@/actions/banking";
import { movementStates, type Choices, type RecordedEntry } from "@/lib/banking/reconcile";
import type { Balance, IncompleteReason, Movement, ReviewReason } from "@/lib/banking/reading";
import type { BankingFailure, FixtureScenario } from "@/lib/banking/types";
import { formatFor } from "@/lib/format";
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
const FAILURES: Record<BankingFailure, string> = {
  refused: "Access was refused at the bank. Nothing was connected.",
  expired: "This bank connection has expired. Connect again to read the account.",
  authentication_required: "The bank needs you to sign in again. Start the connection again.",
  unavailable: "The bank is not answering. Try again later.",
  rate_limited: "The bank is limiting requests. Wait before trying again; it can take several hours.",
  period: "The bank does not give movements for this period.",
  uncertain: "The answer was lost on the way, so access may have been given. Check it at your bank or at Enable Banking, and remove it there.",
  setup_key: "The Enable Banking key file could not be used. Check its location, that it is outside the Money OS folder and that only you can read it.",
  setup_application: "Enable Banking did not accept this application. Check the application ID and that it is active.",
  setup_environment: "This Enable Banking application is not a test one. Only the Sandbox environment is allowed here.",
  setup_redirect: "This return address is not registered in the Enable Banking application. Add it there exactly as shown:",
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

type Stage = "choose" | "consent" | "leaving" | "accounts";

export default function BankPreview({ institutions, accounts, failed = null, returnAddress = null }: {
  institutions: BankInstitutionView[];
  accounts: { id: string; name: string; currency: string }[];
  /** Why there are no banks to choose from. */
  failed?: BankingFailure | null;
  /** Where the real provider sends people back to; null while the banks are invented. */
  returnAddress?: string | null;
}) {
  const uiText = useText();
  const { locale } = formatFor(useLanguage().language);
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
    setReading(null); setChoices({}); setBusy(false); setProblem(message);
  }

  const connect = () => attempt(() => startBankConsent(institutionId), result => {
    if (!result.ok) return setProblem(FAILURES[result.reason]);
    setAttemptId(result.attemptId);
    if (result.url === null) return setStage("consent");
    sessionStorage.setItem(PENDING_KEY, result.attemptId);
    setStage("leaving");
    window.location.assign(result.url);
  });

  function connected(result: Awaited<ReturnType<typeof resumeBankConsent>>) {
    if (!result.ok) return reset(FAILURES[result.reason]);
    setBankName(result.institution); setValidUntil(result.validUntil); setBankAccounts(result.accounts); setStage("accounts");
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
      ({ revoked }) => { if (!revoked) setProblem("Disconnected here, but the bank did not confirm. Remove the access at your bank too."); },
      () => setProblem("Disconnected here, but the bank did not confirm. Remove the access at your bank too."),
    );
  }

  const read = (account: string, compare: string) => attempt(() => readBankAccount(attemptId, account, compare || null), result => {
    // The previous reading stays, with its own time on it.
    if (!result.ok) return setProblem(FAILURES[result.reason]);
    setReading(result.reading); setChoices({});
  });

  function chooseBankAccount(id: string) {
    setBankAccountId(id); setReading(null); setChoices({});
    if (id) void read(id, compareWith);
  }
  function chooseComparison(id: string) {
    setCompareWith(id);
    setReading(current => current && { ...current, comparison: null }); setChoices({});
    if (bankAccountId) void read(bankAccountId, id);
  }

  return (
    <div className="space-y-4" aria-busy={busy}>
      {problem && <p role="alert" className="text-sm text-[var(--red)]">{uiText(problem)}</p>}
      {problem === FAILURES.setup_redirect && returnAddress && <p className="text-xs break-all" translate="no"><code>{returnAddress}</code></p>}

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
            <li>{uiText("The answer is only shown on this page. It is forgotten when you disconnect, and after 15 minutes.")}</li>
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
              <button type="button" className="btn-secondary" onClick={stop}>{uiText("Disconnect")}</button>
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
          {reading && bankAccount && (
            <BankReading reading={reading} choices={choices} setChoices={setChoices} busy={busy} day={day} locale={locale}
              refresh={() => read(bankAccountId, compareWith)} />
          )}
        </>
      )}
    </div>
  );
}

function BankReading({ reading, choices, setChoices, busy, day, locale, refresh }: {
  reading: BankReadingView; choices: Choices; setChoices: (choices: Choices) => void; busy: boolean;
  day: (value: string) => string; locale: string; refresh: () => void;
}) {
  const uiText = useText();
  const { comparison, totals, currency } = reading;
  const compared = comparison?.status === "compared" ? comparison : null;
  const states = compared ? movementStates(reading.booked, compared.candidates, choices) : null;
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
            {uiText("New: {new} · Already recorded: {linked} · To decide: {undecided}", { new: count("new"), linked: count("linked"), undecided: count("undecided") })}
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
                const offered = compared?.candidates[m.id]?.filter(id => state?.state === "linked" && state.entryId === id || state?.state === "undecided" && state.options.includes(id) || state?.state === "new" && choices[m.id] === "new" && !Object.values(states!).some(s => s.state === "linked" && s.entryId === id)) ?? [];
                return (
                  <tr key={m.id}>
                    <td><span translate="no">{m.description || "—"}</span></td>
                    <td>{when(m)}</td>
                    <td className="text-right">{money(m.amount, m.currency)}</td>
                    <td>
                      {!state ? <span className="text-[var(--muted)]">{uiText("Not compared")}</span>
                        : offered.length === 0 ? <span className="text-[var(--green)]">{uiText("New")}</span>
                        : <label className="block bank-match">
                            <span className={state.state === "undecided" ? "text-[var(--amber)]" : "text-[var(--muted)]"}>
                              {state.state === "undecided" ? uiText("Possible duplicate") : linked ? uiText("Already recorded") : uiText("New")}
                            </span>
                            <select className="input mt-1" value={linked ? linked.id : state.state === "new" ? "new" : ""}
                              aria-label={uiText("Is this already recorded?")}
                              onChange={e => setChoices({ ...choices, [m.id]: e.target.value })}>
                              <option value="">{uiText("— decide —")}</option>
                              {offered.map(id => <option key={id} value={id} translate="no">{describe(entries.get(id)!)}</option>)}
                              <option value="new">{uiText("None of these, it is new")}</option>
                            </select>
                          </label>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ResponsiveTable></div>
        )}
        <p className="text-xs text-[var(--muted)]">{uiText("Your choices only change this page. Nothing is imported, and your entries keep their category and notes.")}</p>
      </div>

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
