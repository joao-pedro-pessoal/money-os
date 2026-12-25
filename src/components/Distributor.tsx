"use client";
import { useFormat } from "@/components/useFormat";

import { useText } from "@/components/useText";
import ResponsiveTable from "@/components/ResponsiveTable";


import { useActionState, useId, useRef, useState, useTransition } from "react";
import { planDistribution } from "@/actions/distribute";
import { STRATEGIES, type Strategy, type Share } from "@/lib/accounting/distribute";
import { newQuickEntryId } from "@/lib/money/quickEntryId";

type Plan = Awaited<ReturnType<typeof planDistribution>>;

/**
 * "I have €800 to put away. Where does it go?"
 *
 * The default answer is a percentage split derived from your ranking, so every
 * goal advances and the important ones advance faster. That's usually what
 * people mean by priorities — not "the holiday fund gets nothing for a year",
 * which is what a strict waterfall does. The waterfall is still there for when
 * finishing one goal is the point.
 *
 * The computed shares are editable. A default you can't override is a rule, and
 * this is your money.
 */
export default function Distributor({
  available,
  currency,
  defaultShares,
  applyAction,
}: {
  available: number;
  currency: string;
  defaultShares: Share[];
  applyAction: (formData: FormData) => Promise<{ saved?: boolean; error?: string }>;
}) {
  const { fmt } = useFormat();
  const uiText = useText();
  const amountId = useId();
  const request = useRef("");
  const [applied, apply, applying] = useActionState<{ saved?: boolean; error?: string }, FormData>(async (_, form) => {
    request.current ||= newQuickEntryId();
    form.set("requestId", request.current);
    try { return await applyAction(form); }
    catch { return { error: "Connection interrupted. Retry with the same details; a saved distribution will not be duplicated." }; }
  }, {});
  const [previewError, setPreviewError] = useState("");
  const [amount, setAmount] = useState("");
  const [strategy, setStrategy] = useState<Strategy>("priority");
  const [shares, setShares] = useState<Share[]>(defaultShares);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [pending, startTransition] = useTransition();

  const value = Number(amount);
  const valid = Number.isFinite(value) && value > 0;
  const shareTotal = Math.round(shares.reduce((s, x) => s + x.percent, 0) * 100) / 100;

  function preview() {
    if (!valid) return;
    startTransition(async () => {
      setPreviewError("");
      try { setPlan(await planDistribution(value, strategy, strategy === "manual" ? shares : undefined)); }
      catch { setPreviewError("Could not load the distribution. Try again."); }
    });
  }

  function editShare(id: string, percent: number) {
    setShares(shares.map((s) => (s.id === id ? { ...s, percent } : s)));
    setStrategy("manual");
    setPlan(null);
  }

  const active = STRATEGIES.find((s) => s.value === strategy)!;

  return (
    <div className="space-y-3">
      <fieldset disabled={applying || applied.saved} className="space-y-3">
      <div className="flex gap-1 flex-wrap">
        {STRATEGIES.map((s) => (
          <button
            key={s.value}
            type="button"
            onClick={() => {
              setStrategy(s.value);
              if (s.value === "priority") setShares(defaultShares);
              setPlan(null);
            }}
            className="badge border text-xs"
            style={{
              borderColor: strategy === s.value ? "var(--accent)" : "var(--border)",
              color: strategy === s.value ? "var(--accent-text)" : "var(--muted)",
            }}
          >
            {uiText(s.label ?? "")}
          </button>
        ))}
      </div>
      <p className="text-xs text-[var(--muted)]">{uiText(active.help ?? "")}{uiText(" Nothing moves until you apply it.")}</p>

      <label htmlFor={amountId} className="block text-xs text-[var(--muted)]">
        {uiText("Amount to distribute ({0} free)", { "0": fmt(available, currency) })}
      </label>
      <div className="flex gap-2">
        <input
          id={amountId}
          type="number"
          step="0.01"
          min="0"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setPlan(null);
          }}
          placeholder="0,00"
          className="input"
        />
        <button
          type="button"
          onClick={preview}
          disabled={!valid || pending}
          className="btn whitespace-nowrap"
          style={!valid || pending ? { opacity: 0.5 } : undefined}
        >
          {pending ? uiText("Working…") : uiText("Plan it")}
        </button>
      </div>

      {valid && value > available && (
        <div className="text-xs text-[var(--amber)]">{uiText("That's more than the ")}<span translate="no">{fmt(available, currency)}</span>{uiText(" of free cash you have. The plan will show what can actually be funded.")}</div>
      )}

      {/* Editable shares. Touching one switches to "my own split", because the
          alternative is silently ignoring what you typed. */}
      {strategy !== "waterfall" && shares.length > 0 && (
        <div className="border border-[var(--border)] rounded-lg p-3 space-y-1">
          <div className="flex justify-between text-xs text-[var(--muted)] mb-1">
            <span>{uiText("Where each share goes")}</span>
            <span style={{ color: Math.abs(shareTotal - 100) > 0.01 ? "var(--amber)" : undefined }}>
              {shareTotal}%{Math.abs(shareTotal - 100) > 0.01 && " — will be scaled to 100"}
            </span>
          </div>
          {shares.map((s) => (
            <div key={s.id} className="flex items-center gap-2 text-xs">
              <span className="flex-1 truncate text-[var(--foreground)]" title={s.name}>
                <span translate="no">{s.name}</span>
              </span>
              {/* What this share is worth at the amount typed — a percentage of
                  an unknown number is hard to judge, a euro figure isn't. */}
              {valid && (
                <span className="text-xs text-[var(--muted)] whitespace-nowrap">
                  <span translate="no">{fmt((value * s.percent) / 100, currency)}</span>
                </span>
              )}
              <input
                aria-label={s.name}
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={s.percent}
                onChange={(e) => editShare(s.id, Number(e.target.value))}
                className="input input-narrow text-xs py-0.5 w-20"
              />
              <span className="text-[var(--muted)] w-3">%</span>
            </div>
          ))}
          {strategy === "manual" && (
            <button
              type="button"
              onClick={() => {
                setShares(defaultShares);
                setStrategy("priority");
                setPlan(null);
              }}
              className="text-xs text-[var(--accent-text)] hover:underline pt-1"
            >{uiText("Back to the priority split")}</button>
          )}
        </div>
      )}

      {previewError && <p role="alert" className="text-xs text-[var(--red)]">{uiText(previewError)}</p>}
      {plan?.unconverted.length ? <p className="text-xs text-[var(--amber)]">{uiText("Goal totals are incomplete because an exchange rate is missing. Refresh rates in Settings.")}</p> : null}
      {plan && (
        <div className="space-y-3">
          {plan.sourcedMoves.length === 0 ? (
            <div className="text-xs text-[var(--muted)] py-3">{uiText("Nothing to do — every goal with a target is already full.")}</div>
          ) : (
            <div className="overflow-x-auto">
              <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap text-xs">
                <thead>
                  <tr>
                    <th>{uiText("Move")}</th>
                    <th>{uiText("From")}</th>
                    <th>{uiText("To")}</th>
                    <th>{uiText("Why")}</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.sourcedMoves.map((m, i) => (
                    <tr key={i}>
                      <td className="font-medium"><span translate="no">{fmt(m.amount, plan.baseCurrency)}</span></td>
                      <td className="text-[var(--muted)]"><span translate="no">{m.accountName}</span></td>
                      <td>
                        <span translate="no">{m.bucketName}</span>
                        {m.completes && <span className="text-[var(--green)] ml-1">✓</span>}
                      </td>
                      <td className="text-[var(--muted)] max-w-[18rem] truncate" title={uiText(m.reason)}>
                        {uiText(m.reason)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResponsiveTable></div>
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span className="text-[var(--green)]">
              <span translate="no">{fmt(plan.distributed, plan.baseCurrency)}</span>{uiText(" allocated")}</span>
            {plan.leftOver > 0 && (
              <span className="text-[var(--muted)]">
                <span translate="no">{fmt(plan.leftOver, plan.baseCurrency)}</span>{uiText(" left over — every goal is full")}</span>
            )}
            {plan.unfunded > 0 && (
              <span className="text-[var(--amber)]">
                <span translate="no">{fmt(plan.unfunded, plan.baseCurrency)}</span>{uiText(" couldn't be funded from free cash")}</span>
            )}
          </div>

          {plan.stillShort.length > 0 && (
            <div className="text-xs text-[var(--muted)]">{uiText("Still short:")}{" "}
              <span translate="no">{plan.stillShort
                .slice(0, 4)
                .map((s) => `${s.name} (${fmt(s.missing, plan.baseCurrency)})`)
                .join(", ")}</span>
              {plan.stillShort.length > 4 && ` +${plan.stillShort.length - 4}`}
            </div>
          )}

          {plan.sourcedMoves.length > 0 && (
            <form action={apply} onReset={event => event.preventDefault()}>
              <input type="hidden" name="amount" value={value} />
              <input type="hidden" name="strategy" value={strategy} />
              <input type="hidden" name="shares" value={JSON.stringify(plan.shares)} />
              <button
                type="submit"
                className="btn"
                onClick={(e) => {
                  if (
                    !confirm(
                      uiText("Allocate {0} across {1} goal(s)?", { 0: fmt(plan.distributed, plan.baseCurrency), 1: plan.moves.length })
                    )
                  )
                    e.preventDefault();
                }}
              >{applying ? uiText("Saving…") : uiText("Apply these moves")}</button>
              <p className="text-xs text-[var(--muted)] mt-2">{uiText("This marks the money as reserved inside the accounts it already sits in. No real transfer happens — do that at your bank if the goal lives elsewhere.")}</p>
            </form>
          )}
        </div>
      )}
      </fieldset>
      {applied.error && <p role="alert" className="text-xs text-[var(--red)]">{uiText(applied.error)}</p>}
      {applied.saved && <><p role="status" className="text-xs">{uiText("Distribution saved.")}</p><button type="button" className="btn" onClick={() => window.location.reload()}>{uiText("Start another distribution")}</button></>}
    </div>
  );
}
