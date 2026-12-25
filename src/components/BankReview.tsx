"use client";

import { useState } from "react";
import type { BankComparison, BankReadingView, BankTargets } from "@/actions/banking";
import { kindOf, sameWords } from "@/lib/banking/categories";
import { totalsOf, type Movement } from "@/lib/banking/reading";
import { movementStates, planImport, sortMovements, type Choices, type Mark } from "@/lib/banking/reconcile";
import { BLOCKED, INCOMPLETE, UNCLEAR } from "./bankTexts";
import { Money } from "./PrivacyContext";
import { useBankDates } from "./useBankDates";
import { useText } from "./useText";

/** How many new movements to show before being asked for the rest. */
const SHOWN = 5;

export type Compared = Extract<BankComparison, { status: "compared" }>;
/** What the person settled on this page. An empty category means "none", on purpose. */
export interface ReviewAnswers { from: string; choices: Choices; categories: Record<string, string> }

/**
 * Step three: what comes in, what only the person can tell, and one button.
 *
 * What needs an answer comes first; everything the bank said that will not come
 * in stays below, closed, so nothing disappears without a trace.
 */
export default function BankReview({ reading, comparison, categories, answers, setAnswers, turnsOn, busy, readAgain, save, back }: {
  reading: BankReadingView; comparison: Compared; categories: BankTargets["categories"];
  answers: ReviewAnswers; setAnswers: (answers: ReviewAnswers) => void;
  /** Saving also has the account read on opening, so there is something to save even with nothing new. */
  turnsOn: boolean;
  busy: boolean; readAgain: () => void; save: (categories: Record<string, string>) => void; back: () => void;
}) {
  const uiText = useText();
  const { day } = useBankDates();
  const [all, setAll] = useState(false);
  const { from, choices } = answers;

  const covered = reading.booked.filter(m => m.day !== null && m.day >= from);
  const states = movementStates(reading.booked, comparison.candidates, choices, comparison.marks);
  const plan = planImport(reading.booked, states, from);
  const { fresh, ask, aside, here } = sortMovements(covered, movementStates(reading.booked, comparison.candidates, {}, comparison.marks));
  const open = ask.filter(m => ["undecided", "changed"].includes(states[m.id].state)).length;
  const totals = totalsOf(plan.create);
  const entries = new Map(comparison.entries.map(e => [e.id, e]));
  const filed = { ...comparison.categories, ...answers.categories };
  const choose = (id: string, choice: string) => setAnswers({ ...answers, choices: { ...choices, [id]: choices[id] === choice ? "" : choice } });
  const describe = (id: string) => { const e = entries.get(id)!; return [e.description || uiText("No description"), day(e.day)].join(", "); };
  /** The entries a movement could still be: another one may have taken them meanwhile. */
  const offered = (id: string) => (comparison.candidates[id] ?? []).filter(entry => !Object.entries(states).some(([other, s]) => other !== id && s.state === "linked" && s.entryId === entry));
  const money = (m: Pick<Movement, "amount" | "currency">) => <Signed amount={m.amount} currency={m.currency} />;

  /** One answer, and the same one for the others with that name that were not answered yet. */
  function file(movement: Movement, category: string) {
    const alike = plan.create.filter(m => m.id === movement.id || answers.categories[m.id] === undefined && kindOf(m) === kindOf(movement) && sameWords(m.description) === sameWords(movement.description));
    setAnswers({ ...answers, categories: { ...answers.categories, ...Object.fromEntries(alike.map(m => [m.id, category])) } });
  }
  const category = (m: Movement) => {
    const options = categories.filter(c => c.kind === kindOf(m));
    return options.length > 0 && (
      <select className="bank-category" data-empty={!filed[m.id]} value={filed[m.id] ?? ""} disabled={busy} aria-label={uiText("Category of {name}", { name: m.description })} onChange={e => file(m, e.target.value)}>
        <option value="">{uiText("Choose category")}</option>
        {options.map(c => <option key={c.id} value={c.id} translate="no">{c.name}</option>)}
      </select>
    );
  };
  const row = (m: Movement, extra?: React.ReactNode, note?: string) => (
    <li key={m.id} className="bank-row">
      <span className="min-w-0"><span translate="no" className="block text-sm break-words">{m.description || "—"}</span>
        <span className="block text-xs text-[var(--muted)]">{[m.day && day(m.day), note].filter(Boolean).join(" · ")}</span></span>
      {extra}
      <span className="bank-amount text-sm font-semibold">{money(m)}</span>
    </li>
  );
  const answer = (m: Movement, choice: string, label: string) => {
    const chosen = choices[m.id] === choice;
    return <button key={choice} type="button" className="btn-secondary" aria-pressed={chosen} disabled={busy} onClick={() => choose(m.id, choice)}>{chosen && <span aria-hidden>✓</span>}{label}</button>;
  };

  const count = plan.create.length;
  const anything = count + plan.link.length + plan.skip.length > 0;
  return (
    <div className="space-y-4">
      {reading.incomplete.length > 0 && (
        <div role="alert" className="card p-4 space-y-2 text-sm" style={{ borderColor: "var(--amber)" }}>
          <p className="text-[var(--amber)]">{uiText("The bank did not send everything, so nothing can be saved yet.")}</p>
          {reading.incomplete.map(reason => <p key={reason} className="text-xs text-[var(--muted)]">{uiText(INCOMPLETE[reason])}</p>)}
          <button type="button" className="btn-secondary" disabled={busy} onClick={readAgain}>{busy ? uiText("Reading the account…") : uiText("Read again")}</button>
        </div>
      )}

      <div className="card p-4 md:p-5">
        <p className="text-sm text-[var(--muted)]">{uiText("New movements")}</p>
        <p className="text-3xl font-bold leading-tight" role="status">{count}</p>
        {count > 0
          ? <p className="text-sm mt-1"><span className="text-[var(--green)]">{uiText("Came in")} <Money value={Number(totals.credits)} currency={reading.currency} /></span>{" · "}{uiText("Went out")} <Money value={Number(totals.debits)} currency={reading.currency} /></p>
          : <p className="text-sm mt-1 text-[var(--muted)]">{open > 0 ? uiText("Only what needs your answer is left.") : here.length > 0 ? uiText("Everything the bank shows is already here.") : uiText("The bank shows no movements in this period.")}</p>}
        {reading.unexplained !== null && Number(reading.unexplained) !== 0 && <p className="text-xs text-[var(--amber)] mt-2">{uiText("These movements do not explain the booked balance. Difference:")} <Money value={Number(reading.unexplained)} currency={reading.currency} /></p>}
      </div>

      {ask.length > 0 && (
        <section className="card p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{open === 0 ? uiText("Nothing left to decide") : open === 1 ? uiText("1 needs you") : uiText("{count} need you", { count: open })}</h2>
            {open > 0 && ask.every(m => !comparison.marks[m.id]) && <span className="bank-pill text-[var(--amber)]">{uiText("May be repeated")}</span>}
          </div>
          <ul>
            {ask.map(m => (
              <li key={m.id} className="bank-question">
                <div className="flex justify-between gap-3 text-sm font-semibold">
                  <span className="min-w-0"><span translate="no" className="break-words">{m.description || "—"}</span><span className="block text-xs font-normal text-[var(--muted)]">{day(m.day!)}</span></span>
                  <span>{money(m)}</span>
                </div>
                <Question movement={m} mark={comparison.marks[m.id]} mirror={comparison.mirrors[m.id]?.[0]} options={offered(m.id)} describe={describe} answer={answer} />
                {states[m.id].state === "new" && category(m)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {fresh.length > 0 && (
        <section className="card p-4 md:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2">
            <h2 className="text-lg font-semibold">{fresh.length === 1 ? uiText("1 new one") : uiText("The {count} new ones", { count: fresh.length })}</h2>
            {fresh.some(m => comparison.categories[m.id]) && <span className="text-xs text-[var(--muted)]">{uiText("Categories you used before")}</span>}
          </div>
          <ul>{(all ? fresh : fresh.slice(0, SHOWN)).map(m => row(m, category(m)))}</ul>
          {!all && fresh.length > SHOWN && <button type="button" className="min-h-11 text-sm text-[var(--accent-text)]" onClick={() => setAll(true)}>{uiText("Show the other {count}", { count: fresh.length - SHOWN })}</button>}
        </section>
      )}

      {aside.length + reading.pending.length + reading.review.length + here.length > 0 && (
        <section className="card p-4 md:p-5 text-sm">
          <h2 className="text-sm font-semibold">{uiText("What does not come in")}</h2>
          {here.length > 0 && <p className="mt-2 text-[var(--muted)]">{uiText("Already here: {count}", { count: here.length })}</p>}
          {aside.length > 0 && (
            <details className="bank-aside">
              <summary>{uiText("You left these out or removed them: {count}", { count: aside.length })}</summary>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setAnswers({ ...answers, choices: { ...choices, ...Object.fromEntries(aside.map(m => [m.id, "new"])) } })}>{uiText("Bring them all in")}</button>
              <ul>{aside.map(m => row(m, <span className="bank-category-place">{answer(m, "new", uiText("Bring it in"))}{states[m.id].state === "new" && category(m)}</span>))}</ul>
            </details>
          )}
          {reading.pending.length > 0 && (
            <details className="bank-aside">
              <summary>{uiText("Still pending at the bank: {count}", { count: reading.pending.length })}</summary>
              <p className="text-xs text-[var(--muted)]">{uiText("They come in once the bank books them. Until then they can change or disappear.")}</p>
              <ul>{reading.pending.map(m => row(m))}</ul>
            </details>
          )}
          {reading.review.length > 0 && (
            <details className="bank-aside">
              <summary>{uiText("Not clear in what the bank sent: {count}", { count: reading.review.length })}</summary>
              <ul>{reading.review.map(m => row(m, undefined, uiText(UNCLEAR[m.reason])))}</ul>
            </details>
          )}
        </section>
      )}

      {comparison.blocked && comparison.blocked !== "incomplete" && <p className="text-sm text-[var(--muted)]">{uiText(BLOCKED[comparison.blocked])}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {!comparison.blocked && (anything || turnsOn) && (
          <button type="button" className="btn min-h-11" disabled={busy} onClick={() => save(Object.fromEntries(plan.create.flatMap(m => (filed[m.id] ? [[m.id, filed[m.id]]] : []))))}>
            {busy ? uiText("Please wait…") : count === 1 ? uiText("Save 1 movement") : count > 1 ? uiText("Save {count} movements", { count }) : anything ? uiText("Save") : uiText("Connect the bank")}
          </button>
        )}
        <button type="button" className="btn-secondary" disabled={busy} onClick={back}>{uiText("Back")}</button>
        {!comparison.blocked && (anything || turnsOn) && <span className="text-xs text-[var(--muted)]">{open > 0 ? uiText("What you do not answer waits for you.") : uiText("You can undo it later.")}</span>}
      </div>
    </div>
  );
}

/** The sign in front of the amount, as in the list of movements. */
export function Signed({ amount, currency }: { amount: string; currency: string }) {
  const value = Number(amount);
  return <bdi dir="ltr" className={value > 0 ? "text-[var(--green)] whitespace-nowrap" : "whitespace-nowrap"}>{value < 0 ? "−" : value > 0 ? "+" : ""}<Money value={Math.abs(value)} currency={currency} /></bdi>;
}

/** What is being asked about one movement, and the answers it takes. */
function Question({ movement, mark, mirror, options, describe, answer }: {
  movement: Movement; mark: Mark | undefined; mirror: string | undefined; options: string[];
  describe: (id: string) => string; answer: (m: Movement, choice: string, label: string) => React.ReactNode;
}) {
  const uiText = useText();
  const ask = (question: string, answers: React.ReactNode) => <><p className="text-sm text-[var(--muted)]">{question}</p><div className="bank-answers">{answers}</div></>;
  const leave = answer(movement, "skip", uiText("Leave it out"));
  const its = (entry: string) => answer(movement, entry, uiText("It is {entry}", { entry: describe(entry) }));
  if (mark === "changed") return ask(uiText("You already have it, but the bank now shows another amount. Check it yourself."), answer(movement, "skip", uiText("Checked, keep what I have")));
  if (mark === "transfer" && mirror) return ask(uiText("It may be money moved between your accounts: {entry}.", { entry: describe(mirror) }), <>{options.map(its)}{answer(movement, "new", uiText("Save it as new"))}{leave}</>);
  // The entry it could be went to another movement, so there is nothing left to ask.
  if (options.length === 0) return <p className="text-sm text-[var(--green)]"><span aria-hidden>✓ </span>{uiText("Comes in as new, because the other one is already matched.")}</p>;
  const another = answer(movement, "new", uiText("It is another"));
  return options.length === 1
    ? ask(uiText("You already have {entry}. Is it the same one?", { entry: describe(options[0]) }), <>{answer(movement, options[0], uiText("It is the same"))}{another}{leave}</>)
    : ask(uiText("You already have entries like this. Is it one of them?"), <>{options.map(its)}{another}{leave}</>);
}
