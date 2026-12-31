"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { answerTidy, askAgain, type OwnName } from "@/actions/tidy";
import type { TidyGroup } from "@/lib/banking/tidy";
import { MANUAL_RETRY_MESSAGE, type ManualEntryResult } from "@/lib/money/manualRequest";
import { Money } from "./PrivacyContext";
import { useFormat } from "./useFormat";
import { useText } from "./useText";

type Category = { id: string; name: string; kind: string };
type Send = (work: () => Promise<ManualEntryResult>, name: string) => Promise<string>;
const FIRST = 20, OWN = "own", REFUND = "refund";
/** The group keeps its place and its state while the others are answered. */
const keyOf = (g: TidyGroup) => g.entries[g.entries.length - 1].id;

export default function TidyMovements({ groups, own, categories }: { groups: TidyGroup[]; own: OwnName[]; categories: Category[] }) {
  const uiText = useText();
  const [shown, setShown] = useState(FIRST);
  const [done, setDone] = useState<{ name: string } | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  // The row that had the focus is gone; what happened to it takes its place.
  useEffect(() => { if (done) said.current?.focus({ preventScroll: true }); }, [done]);

  const send: Send = async (work, name) => {
    let result: ManualEntryResult;
    try { result = await work(); } catch { result = { error: MANUAL_RETRY_MESSAGE }; }
    if (!result.saved) return result.error ?? MANUAL_RETRY_MESSAGE;
    setDone({ name });
    return "";
  };

  return <>
    {done && <p ref={said} role="status" tabIndex={-1} className="form-saved tidy-done">✓ {uiText("Sorted")}: <span translate="no">{done.name || uiText("No description")}</span></p>}
    {groups.length === 0
      ? <div className="card p-6 text-sm"><p>{uiText("Everything that came from the bank is sorted.")}</p>
        <Link href="/transactions" className="btn-secondary mt-3 inline-flex items-center min-h-11">{uiText("Cash Flow")}</Link></div>
      : <ul className="card px-4 divide-y divide-[var(--border)]">
        {groups.slice(0, shown).map(group => <Row key={keyOf(group)} group={group} categories={categories} send={send} />)}
      </ul>}
    {groups.length > shown && <button type="button" className="btn-secondary min-h-11" onClick={() => setShown(shown + FIRST)}>{uiText("Show more")}</button>}

    {own.length > 0 && <details className="card px-4">
      <summary className="min-h-11 flex items-center cursor-pointer text-sm">{uiText("Your own money, moved")} · {own.length}</summary>
      <p className="text-xs text-[var(--muted)] mb-2">{uiText("Counts as neither income nor spending.")}</p>
      <ul className="divide-y divide-[var(--border)]">{own.map(name => <Own key={name.ids[name.ids.length - 1]} name={name} send={send} />)}</ul>
    </details>}
  </>;
}

function Row({ group, categories, send }: { group: TidyGroup; categories: Category[]; send: Send }) {
  const uiText = useText();
  const { entries, question, description, kind, currency, cadence } = group;
  const { locale } = useFormat();
  /** Set once what was proposed is turned down, or a refund still needs the category of its purchase. */
  const [instead, setInstead] = useState<"category" | "refund" | null>(null);
  const turnDown = () => { setChosen(""); setInstead("category"); };
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState("");
  /** Arrow keys change a closed list at every press, so a choice made with them waits for its button. */
  const byKey = useRef(false);
  const ask = instead ? "category" : question.ask;
  const refunding = instead === "refund";
  const fixed = ask === "subscription" || ask === "create";
  const amount = fixed ? entries[0].amount : group.total;
  const count = entries.length;
  const paid = kind === "expense";
  const howMany = uiText(paid ? (count === 1 ? "{0} payment" : "{0} payments") : (count === 1 ? "{0} payment in" : "{0} payments in"), { 0: count });
  const pace = cadence === "monthly" ? uiText("around day {0} of each month", { 0: Number(entries[0].day.slice(8)) }) : cadence === "weekly" ? uiText("every week") : "";
  const name = description || uiText("No description");

  async function answer(what: Parameters<typeof answerTidy>[1], value?: string) {
    if (pending) return;
    setPending(true);
    setError("");
    const problem = await send(() => answerTidy(entries.map(e => e.id), what, value), description);
    if (problem) { setError(problem); setPending(false); }
  }
  const choose = (value: string) => {
    if (value === REFUND) { setChosen(""); setInstead("refund"); }
    else if (value) void answer(value === OWN ? "own" : refunding ? "refund" : "category", value === OWN ? undefined : value);
  };
  const purchased = question.ask === "refund" ? categories.find(c => c.id === question.categoryId && c.kind === "expense") : undefined;
  const refundQuestion = () => {
    if (question.ask !== "refund") return "";
    if (count > 1) return purchased ? uiText("Are these refunds ({category})?", { category: purchased.name }) : uiText("Are these refunds?");
    if (question.subscription) return uiText("Is it a refund of your subscription {name}?", { name: question.subscription });
    if (!question.day) return uiText("Is it a refund?");
    const date = new Date(`${question.day}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" });
    return purchased ? uiText("Is it a refund of the purchase of {date} ({category})?", { date, category: purchased.name }) : uiText("Is it a refund of the purchase of {date}?", { date });
  };
  const button = (label: string, act: () => void, main = false) =>
    <button type="button" data-changes className={`${main ? "btn" : "btn-secondary"} min-h-11`} disabled={pending} onClick={act}>{uiText(label)}</button>;

  const picker = <span className="flex gap-2 flex-wrap">
    <select className="input tidy-category" aria-label={`${uiText(refunding ? "Category of the purchase" : "Category")}: ${name}`} value={chosen} disabled={pending} data-changes
      onKeyDown={() => { byKey.current = true; }} onPointerDown={() => { byKey.current = false; }}
      onChange={event => { setChosen(event.target.value); if (!byKey.current) choose(event.target.value); }}>
      <option value="">{uiText("Choose a category")}</option>
      {categories.filter(c => c.kind === (refunding ? "expense" : kind)).map(c => <option key={c.id} value={c.id} translate="no">{c.name}</option>)}
      {!refunding && !paid && <option value={REFUND}>{uiText("Refund of a purchase")}</option>}
      {!refunding && <option value={OWN}>{uiText("Your own money, moved")}</option>}
    </select>
    {chosen && !pending && button("Save", () => choose(chosen), true)}
    {refunding && button("Back", turnDown)}
  </span>;

  return (
    <li className="py-4 grid gap-2.5" aria-busy={pending}>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-semibold break-words" translate={description ? "no" : undefined}>{name}</span>
          <span className="block text-xs text-[var(--muted)] mt-0.5">{[howMany, pace].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex items-center gap-4 shrink-0">
          {ask === "category" && <span className="hidden lg:block">{picker}</span>}
          <strong className={`tidy-amount text-right whitespace-nowrap ${!paid && ask !== "own" ? "text-[var(--green)]" : ""}`}><bdi dir="ltr">{paid ? "−" : "+"}<Money value={Math.abs(amount)} currency={currency} /></bdi></strong>
        </span>
      </div>
      {refunding && <p className="text-sm">{uiText("Which category was the purchase in?")}</p>}
      {ask === "category" ? <span className="lg:hidden">{picker}</span> : (
        <div className="flex items-center justify-between gap-x-3 gap-y-2 flex-wrap">
          <span className="text-sm">
            {question.ask === "subscription" ? uiText("Is it your subscription {name}?", { name: question.name })
              : ask === "create" ? uiText(cadence === "weekly" ? "It repeats every week and is not in your subscriptions yet." : "It repeats every month and is not in your subscriptions yet.")
              : ask === "refund" ? refundQuestion()
              : uiText(paid ? "Is it your own money changing place, or an expense?" : "Is it your own money changing place, or income?")}
          </span>
          <span className="flex gap-2 flex-wrap">
            {question.ask === "subscription" ? <>{button("Yes, that one", () => void answer("subscription", question.id), true)}{button("No", turnDown)}</>
              : ask === "create" ? <>{button("Create subscription", () => void answer("create"), true)}{button("It's just an expense", turnDown)}</>
              : ask === "refund" ? <>{button("Yes, it's a refund", () => purchased ? void answer("refund", purchased.id) : setInstead("refund"), true)}{button("No", turnDown)}</>
              : <>{button("It's my money", () => void answer("own"))}{button(paid ? "It's an expense" : "It's income", turnDown)}</>}
          </span>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-[var(--red)]">{uiText(error)}</p>}
    </li>
  );
}

function Own({ name, send }: { name: OwnName; send: Send }) {
  const uiText = useText();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return <li className="py-2 text-sm">
    <span className="flex items-center justify-between gap-3">
      <span className="min-w-0 break-words" translate="no">{name.description || "—"} · {name.ids.length}</span>
      <button type="button" data-changes className="btn-secondary min-h-11 shrink-0" disabled={pending} onClick={async () => {
        setPending(true); setError("");
        const problem = await send(() => askAgain(name.ids), name.description);
        if (problem) { setError(problem); setPending(false); }
      }}>{uiText("Ask me again")}</button>
    </span>
    {error && <p role="alert" className="text-xs text-[var(--red)]">{uiText(error)}</p>}
  </li>;
}
