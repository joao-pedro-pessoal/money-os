"use client";

import Link from "next/link";
import { useState } from "react";
import { submitAccountCreation } from "@/actions/accounts";
import DemoButton from "./DemoButton";
import RetryableForm from "./RetryableForm";
import { useText } from "./useText";

const KINDS = [
  { type: "bank", label: "Bank", name: "Everyday account" },
  { type: "cash", label: "Cash", name: "Cash" },
  { type: "other", label: "Other kind", name: "" },
] as const;

/**
 * Home before there is anything to show: one question instead of a page of
 * zeros. The first of the three steps is having an account here at all, so it
 * starts done; the last is the first entry, which GetStarted asks for once this
 * one is answered.
 */
export default function FirstAccount({ currency }: { currency: string }) {
  const uiText = useText();
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]);
  return (
    <section className="first-account" aria-labelledby="first-account-title">
      <div className="first-steps" role="img" aria-label={uiText("Step {0} of {1}", { "0": 2, "1": 3 })}>
        <span data-done /><span data-done /><span />
      </div>
      <h1 id="first-account-title">{uiText("Which account do you use most?")}</h1>
      <p className="text-sm text-[var(--muted)]">{uiText("One is enough to start. You can change everything later.")}</p>
      <RetryableForm action={submitAccountCreation} className="card p-4" fieldsClassName="space-y-4">
        <div role="group" aria-label={uiText("Kind of account")} className="flex flex-wrap gap-2">
          {KINDS.map(option => (
            <button key={option.type} type="button" className="choice-chip" aria-pressed={kind === option} onClick={() => setKind(option)}>{uiText(option.label)}</button>
          ))}
        </div>
        <input type="hidden" name="accountType" value={kind.type} />
        <input type="hidden" name="institution" value={uiText(kind.label)} />
        <input type="hidden" name="currency" value={currency} />
        {/* Keyed so each kind brings its own suggestion. */}
        <label className="block text-xs text-[var(--muted)]">{uiText("Name")}
          <input key={kind.type} name="name" className="input mt-1" defaultValue={kind.name && uiText(kind.name)} maxLength={80} required />
        </label>
        <label className="block text-xs text-[var(--muted)]">{uiText("Balance today")} ({currency})
          <input name="balance" type="number" step="0.01" inputMode="decimal" className="input mt-1" required />
        </label>
        <button type="submit" className="btn w-full min-h-11">{uiText("Create this account")}</button>
      </RetryableForm>
      <div className="flex flex-wrap justify-between gap-x-4">
        <Link href="/import" className="ph-link">{uiText("I have a statement")}</Link>
        <DemoButton className="ph-link">{uiText("See it with examples")}</DemoButton>
      </div>
    </section>
  );
}
