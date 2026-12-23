"use client";
import { useFormat } from "@/components/useFormat";

import { useText } from "@/components/useText";
import { asPercent } from "@/lib/portfolio/returns";
import type { TwrResult, ReturnCoverage } from "@/lib/portfolio/returns";

/**
 * The two measures that answer "how is the investing going".
 *
 * Profit against cost, which is what the app showed before, stops being a
 * return the moment money moves in or out: deposit 500 € and the portfolio is
 * larger without anything having performed.
 *
 * Both figures are shown side by side and neither is called "the" return,
 * because they answer different questions and disagreeing is the normal case.
 * When they diverge, the gap is the story: it is what your timing did.
 */

function Figure({
  label,
  question,
  value,
  suffix,
  withheld,
  note,
}: {
  label: string;
  question: string;
  value: number | null;
  suffix?: string;
  withheld: string | null;
  note?: string;
}) {
  const uiText = useText();
  return (
    <div className="card p-4">
      <div className="text-sm font-medium">{uiText(label ?? "")}</div>
      <div className="text-xs text-[var(--muted)] mb-3">{uiText(question)}</div>

      {withheld ? (
        <>
          {/*
            A missing figure is stated as missing, with the reason. Showing a
            dash alone reads as zero, and zero is a measurement.
          */}
          <div className="text-lg font-semibold text-[var(--muted)]">{uiText("Not measurable yet")}</div>
          <p className="text-xs text-[var(--muted)] mt-2">{uiText(withheld)}</p>
        </>
      ) : (
        <>
          <div
            className="text-2xl font-semibold"
            style={{ color: (value ?? 0) >= 0 ? "var(--green)" : "var(--red)" }}
          >
            {value === null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`}
            {suffix && <span className="text-xs font-normal text-[var(--muted)] ml-1">{uiText(suffix)}</span>}
          </div>
          {note && <p className="text-xs text-[var(--muted)] mt-2">{note}</p>}
        </>
      )}
    </div>
  );
}

export default function PortfolioReturns({
  timeWeighted,
  moneyWeighted,
  withheld,
  coverage,
  netContributed,
  currentValue,
  currency,
}: {
  timeWeighted: TwrResult | null;
  moneyWeighted: number | null;
  withheld: { timeWeighted: string | null; moneyWeighted: string | null };
  coverage: ReturnCoverage;
  netContributed: number;
  currentValue: number;
  currency: string;
}) {
  const { fmt } = useFormat();
  const uiText = useText();
  const twrPercent = timeWeighted ? asPercent(timeWeighted.totalReturn) : null;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Figure
          label={uiText("Time-weighted return")}
          question="Were the choices good? Deposits and withdrawals are taken out."
          value={twrPercent}
          withheld={withheld.timeWeighted}
          note={
            timeWeighted
              ? timeWeighted.annualised !== null
                ? uiText("Measured {0} to {1}, {2}% a year", { 0: timeWeighted.from, 1: timeWeighted.to, 2: asPercent(timeWeighted.annualised) ?? "—" })
                : uiText("Measured {0} to {1}. Too short a window to annualise: three good weeks would read as several hundred percent a year.", { 0: timeWeighted.from, 1: timeWeighted.to })
              : undefined
          }
        />

        <Figure
          label={uiText("Money-weighted return")}
          question="How did the money actually do? Timing of deposits included."
          value={asPercent(moneyWeighted)}
          suffix="a year"
          withheld={withheld.moneyWeighted}
          note={
            moneyWeighted !== null
              ? uiText("Against {0} put in and {1} held. This is the figure a spreadsheet's XIRR gives.", { 0: fmt(netContributed, currency), 1: fmt(currentValue, currency) })
              : undefined
          }
        />
      </div>

      {/*
        The gap between the value history and the flow history is a real fact
        about this account, not an error. Stating it is what stops someone
        reading a three-week window as a lifetime record.
      */}
      {coverage.flowsBeforeHistory > 0 && coverage.historyStarts && (
        <p className="text-xs text-[var(--muted)]">
          {uiText("Deposits or withdrawals made before {0}: {1}. The portfolio's value is recorded only from that day, so anything earlier is unmeasured rather than zero.", { 0: coverage.historyStarts, 1: coverage.flowsBeforeHistory })}
        </p>
      )}
    </div>
  );
}
