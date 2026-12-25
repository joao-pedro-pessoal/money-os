import { currentInvestments } from "@/actions/releaseEdition";
import { textForRequest } from "@/actions/pageLanguage";
import ResponsiveTable from "@/components/ResponsiveTable";
import { getStatistics } from "@/actions/stats";
import { Money } from "@/components/PrivacyContext";
import PageTabs from "@/components/PageTabs";
import { analyticsTabs } from "@/lib/navigation";
import BenchmarkCard from "@/components/BenchmarkCard";
import Section from "@/components/Section";
import TrendsViews from "@/components/TrendsViews";
import ProjectionScenario from "@/components/ProjectionScenario";
import IndependencePlan from "@/components/IndependencePlan";
import { RECORDED_VALUE_COPY } from "@/lib/accounting/recordedHistory";

export default async function StatisticsPage() {
  const investmentsEnabled = await currentInvestments();
  const uiText = await textForRequest();
  const s = await getStatistics();
  const c = s.baseCurrency;
  const recent = s.flows.slice(-3);
  const basis = recent.length === 1 ? uiText("recorded transactions in {0}", { 0: recent[0].month }) :
    recent.length > 1 ? uiText("the last {0} recorded months ({1} to {2})", { 0: recent.length, 1: recent[0].month, 2: recent.at(-1)!.month }) : uiText("no recorded months");

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">{uiText("Analytics")}</h1>
      <PageTabs tabs={analyticsTabs(investmentsEnabled)} />

      {/* Every figure on this page is converted to the base currency first.
          Anything that had no rate is left out and named here, rather than
          counted as though it were already in {c}. */}
      {s.unconverted.length > 0 && (
        <div className="card p-4 border-l-2" style={{ borderLeftColor: "var(--amber)" }}>
          <div className="text-sm">{uiText("Some amounts could not be converted to ")}{c}</div>
          <div className="text-xs text-[var(--muted)] mt-1">{uiText("No exchange rate for ")}{s.unconverted.join(", ")}{uiText(". Transactions, balances and bucket allocations in ")}{s.unconverted.length === 1 ? uiText("that currency") : uiText("those currencies")}{uiText(" are left out of every figure below rather than counted as ")}{c}{uiText(". Add a rate in Settings.")}</div>
        </div>
      )}

      <TrendsViews progress={<>
        <p className="text-sm text-[var(--muted)]">{uiText(RECORDED_VALUE_COPY.progress)}</p>
      {/* ---- Savings & cash flow ---- */}
      <Section
        title="Your monthly cash flow" persistKey="Saving & spending"
        defaultOpen
        essential
        summary={s.avgSavingsRate === null ? undefined : uiText("{0}% saved", { "0": s.avgSavingsRate.toFixed(1) })}
      >
        <p className="text-xs text-[var(--muted)] mb-4">{uiText("Income minus expenses is what you kept that month. Transfers between your accounts are excluded.")}</p>
        {s.flows.length === 0 ? (
          <div className="text-sm text-[var(--muted)] py-6 text-center">{uiText("No income or expenses recorded yet — add transactions or import a statement.")}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
              <div>
                <div className="text-xs text-[var(--muted)] mb-1">{uiText("Income kept")}</div>
                <div className="text-lg font-semibold">
                  {s.avgSavingsRate === null ? "—" : `${s.avgSavingsRate.toFixed(1)}%`}
                </div>
                <div className="text-xs text-[var(--muted)]">{uiText("Average monthly rate across recorded months with income")}</div>
              </div>
              <Stat label={uiText("Average monthly surplus")} value={s.avgMonthlySaving} currency={c} note={basis} />
              <Stat label={uiText("Average monthly spending")} value={s.avgMonthlyExpenses} currency={c} note={basis} />
              <div>
                <div className="text-xs text-[var(--muted)] mb-1">{uiText("Cash covers")}</div>
                <div className="text-lg font-semibold">
                  {s.runwayMonths === null ? "—" : uiText("{0} months", { "0": s.runwayMonths.toFixed(1) })}
                </div>
                <div className="text-xs text-[var(--muted)]">{uiText("Current cash divided by average monthly spending")}</div>
              </div>
            </div>

            <details className="mt-3"><summary className="cursor-pointer text-sm py-2">{uiText("Monthly breakdown (")}{Math.min(s.flows.length, 12)}{uiText(" months)")}</summary>
            <div className="overflow-x-auto">
              <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap">
                <thead>
                  <tr>
                    <th>{uiText("Month")}</th>
                    <th className="text-right">{uiText("Income")}</th>
                    <th className="text-right">{uiText("Expenses")}</th>
                    <th className="text-right">{uiText("Surplus")}</th>
                    <th className="text-right">{uiText("Saved")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...s.flows].reverse().slice(0, 12).map((f) => (
                    <tr key={f.month}>
                      <td>{f.month}</td>
                      <td className="text-right text-[var(--green)]">
                        <Money value={f.income} currency={c} />
                      </td>
                      <td className="text-right text-[var(--red)]">
                        <Money value={f.expenses} currency={c} />
                      </td>
                      <td className={`text-right ${f.net >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
                        <Money value={f.net} currency={c} />
                      </td>
                      <td className="text-right">
                        {f.savingsRate === null ? "—" : `${f.savingsRate.toFixed(0)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResponsiveTable></div>
            </div></details>
          </>
        )}
      </Section>

      {/* ---- Returns by period ---- */}
      <Section title={RECORDED_VALUE_COPY.changes} persistKey="How the money has moved" defaultOpen essential>
        <p className="text-xs text-[var(--muted)] mb-4">{uiText(RECORDED_VALUE_COPY.changesNote)}{" "}{uiText(RECORDED_VALUE_COPY.note)}</p>
        {s.history.latestDate && <p className="text-xs text-[var(--muted)] mb-4">{uiText(RECORDED_VALUE_COPY.latestDate, { 0: s.history.latestDate })}</p>}
        {s.historyPoints < 2 ? (
          <div className="text-sm text-[var(--muted)] py-6 text-center">{uiText("Not enough history yet. This fills in as balances change — each update adds a point.")}</div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            {s.returns.map((r) => (
              <div key={r.key}>
                <div className="text-xs text-[var(--muted)] mb-1">{uiText(r.label ?? "")}</div>
                {r.change === null ? (
                  <div className="text-sm text-[var(--muted)]">{uiText("Not enough history")}</div>
                ) : (
                  <>
                    <div
                      className={`text-lg font-semibold truncate ${
                        r.change >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"
                      }`}
                    >
                      {r.change >= 0 ? "+" : "−"}
                      <Money value={Math.abs(r.change)} currency={c} />
                    </div>
                    {r.percent !== null && (
                      <div className="text-xs text-[var(--muted)]">
                        {r.percent >= 0 ? "+" : ""}
                        {r.percent.toFixed(1)}%
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* ---- Drawdown ---- */}
      {s.drawdown.maxDrawdown > 0 && (
        <Section
          title={RECORDED_VALUE_COPY.falls} persistKey="Worst fall so far"
          defaultOpen
          summary={uiText("{0}% from peak", { "0": s.drawdown.maxDrawdownPercent.toFixed(1) })}
        >
          <p className="text-xs text-[var(--muted)] mb-4">{uiText("The largest recorded fall from a previous high. Withdrawals and account changes can also cause a fall.")}{" "}{uiText(RECORDED_VALUE_COPY.note)}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat
              label={uiText("Biggest drop")}
              value={s.drawdown.maxDrawdown}
              currency={c}
              className="text-[var(--red)]"
              note={uiText("{0}% from the peak", { 0: s.drawdown.maxDrawdownPercent.toFixed(1) })}
            />
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">{uiText("From peak")}</div>
              <div className="text-sm">
                <Money value={s.drawdown.peak} currency={c} />
              </div>
              <div className="text-xs text-[var(--muted)]">{s.drawdown.peakDate}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">{uiText("Down to")}</div>
              <div className="text-sm">
                <Money value={s.drawdown.trough} currency={c} />
              </div>
              <div className="text-xs text-[var(--muted)]">{s.drawdown.troughDate}</div>
            </div>
            <Stat
              label={uiText("Below all-time high")}
              value={s.drawdown.currentDrawdown}
              currency={c}
              className={s.drawdown.currentDrawdown > 0 ? "text-[var(--amber)]" : "text-[var(--green)]"}
              note={
                s.drawdown.currentDrawdown > 0
                  ? uiText("{0}% below", { 0: s.drawdown.currentDrawdownPercent.toFixed(1) })
                  : uiText("at the high")
              }
            />
          </div>
        </Section>
      )}


        <Section title="Investment return vs the market" persistKey="market-comparison" defaultOpen={false}>
          <p className="text-xs text-[var(--muted)] mb-3">{uiText("Compare investment performance after removing the effect of deposits and withdrawals.")}</p>
          <BenchmarkCard />
        </Section>
        <Section title="How your money is spread" persistKey="concentration" defaultOpen={false}>
          <p className="text-xs text-[var(--muted)] mb-3">{uiText("See how much is concentrated in one account or position.")}</p>
      {/* ---- Concentration ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ConcentrationCard
          title={uiText("Across accounts")}
          data={s.concentrationByAccount}
          what="account"
        />
        <ConcentrationCard
          title={uiText("Across positions")}
          data={s.concentrationByPosition}
          what="position"
        />
      </div>


        </Section>
      </>} scenarios={<>
        <p className="text-sm text-[var(--muted)]">{uiText("Explore assumptions about the future. These examples are separate from your recorded progress.")}</p>
        <ProjectionScenario current={s.netWorth.total} monthlySaving={s.flows.length > 0 ? s.avgMonthlySaving : null} basis={basis} currency={c} />
        <IndependencePlan
          current={s.netWorth.total}
          monthlySaving={s.flows.length > 0 ? s.avgMonthlySaving : null}
          monthlySpending={s.flows.length > 0 ? s.avgMonthlyExpenses : null}
          basis={basis}
          currency={c}
        />
      {/* ---- Bucket goals ---- */}
      {s.bucketProgress.length > 0 && (
        <Section
          title="Time to reach each goal" persistKey="When each goal arrives"
          defaultOpen
          summary={`${s.bucketProgress.length} ${s.bucketProgress.length === 1 ? "goal" : "goals"}`}
        >
          <p className="text-xs text-[var(--muted)] mb-4">{uiText("Each estimate assumes your entire average monthly surplus goes to that goal alone. These dates do not describe a plan to fund all goals at once.")}</p>
          <div className="space-y-3">
            {s.bucketProgress.map((b) => (
              <div key={b.id}>
                <div className="flex flex-wrap justify-between gap-2 text-sm mb-1">
                  <span><span translate="no">{b.name}</span></span>
                  <span className="text-[var(--muted)]">
                    <Money value={b.current} currency={c} /> / <Money value={b.target} currency={c} />
                    {b.months === 0 ? (
                      <span className="text-[var(--green)]">{uiText(" · reached")}</span>
                    ) : b.months === null ? (
                      <span className="text-[var(--amber)]">{uiText(" · not at the current rate")}</span>
                    ) : (
                      <span> · ~{b.months} {b.months === 1 ? uiText("month") : uiText("months")}</span>
                    )}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${b.percent}%`,
                      background: b.percent >= 100 ? "var(--green)" : "var(--accent)",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      </>} />
    </div>
  );
}

async function Stat({
  label,
  value,
  currency,
  className = "",
  note,
}: {
  label: string;
  value: number;
  currency: string;
  className?: string;
  note?: string;
}) {
  const uiText = await textForRequest();
  return (
    <div>
      <div className="text-xs text-[var(--muted)] mb-1">{uiText(label ?? "")}</div>
      <div className={`text-lg font-semibold truncate ${className}`}>
        <Money value={value} currency={currency} />
      </div>
      {note && <div className="text-xs text-[var(--muted)]">{uiText(note)}</div>}
    </div>
  );
}

async function ConcentrationCard({
  title,
  data,
  what,
}: {
  title: string;
  data: { index: number; largestShare: number; largestName: string | null; effectiveCount: number };
  what: "account" | "position";
}) {
  const uiText = await textForRequest();
  // Each instance is titled differently, so Section's default persistKey keeps
  // "Across accounts" and "Across positions" folding independently.
  if (data.largestName === null) {
    return (
      <Section title={title} defaultOpen summary={uiText("nothing yet")}>
        <div className="text-sm text-[var(--muted)] py-4 text-center">{uiText("Nothing to measure yet.")}</div>
      </Section>
    );
  }

  // Above ~25% in one place is where a single failure really hurts.
  const risky = data.largestShare > 25;

  return (
    <Section title={title} defaultOpen summary={uiText("{0}% largest", { "0": data.largestShare.toFixed(1) })}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <div className="text-xs text-[var(--muted)] mb-1">{uiText(what === "account" ? "Biggest account" : "Biggest position")}</div>
          <div className={`text-lg font-semibold ${risky ? "text-[var(--amber)]" : ""}`}>
            {data.largestShare.toFixed(1)}%
          </div>
          <div className="text-xs text-[var(--muted)] truncate">{data.largestName}</div>
        </div>
        <div>
          <div className="text-xs text-[var(--muted)] mb-1">{uiText("Equivalent equal-sized spread")}</div>
          <div className="text-lg font-semibold">{data.effectiveCount.toFixed(1)}</div>
          <div className="text-xs text-[var(--muted)]">{uiText(what === "account" ? "as spread out as this many equal accounts" : "as spread out as this many equal positions")}</div>
        </div>
      </div>
      {risky && (
        <div className="text-xs text-[var(--amber)] mt-3">
          {data.largestShare.toFixed(0)}{uiText("% sits in ")}{data.largestName}{uiText(". A large share of the measured total depends on this one place.")}</div>
      )}
    </Section>
  );
}
