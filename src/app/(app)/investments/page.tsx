import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import { textForRequest } from "@/actions/pageLanguage";
import AssetSearch from "@/components/AssetSearch";
import {
  submitHoldingCreation,
  getPortfolioValueOverTime,
  listAccountsForHoldings,
} from "@/actions/investments";
import { listPlaylists } from "@/actions/playlists";
import { getPortfolioItems } from "@/actions/dashboard";
import { logosFor } from "@/actions/logos";
import { holdingLogoSymbol } from "@/lib/logos";
import PortfolioTable from "@/components/PortfolioTable";
import { portfolioSummary } from "@/lib/portfolio/positionView";
import { getPortfolioContribution } from "@/actions/investments";
import { Money } from "@/components/PrivacyContext";
import TimeSeriesCard from "@/components/TimeSeriesCard";
import RetryableForm from "@/components/RetryableForm";
import Section from "@/components/Section";
import AutoSync from "@/components/AutoSync";
import { autoRefreshPricesAction, lastQuoteRefreshAt } from "@/actions/quotes";
import { REPRICE_AFTER_MINUTES } from "@/lib/quotes/staleness";
import HoldingFormFields from "@/components/HoldingFormFields";
import Link from "next/link";
import StatementHistory from "@/components/StatementHistory";
import { getRealisedTotal } from "@/actions/dividends";
import { realisedNote } from "@/lib/trading/realised";
import PortfolioAudit from "@/components/PortfolioAudit";
import UnitemisedInvestments from "@/components/UnitemisedInvestments";
import { getUnitemisedInvestments } from "@/actions/investments";
import AdoptStatementPositions from "@/components/AdoptStatementPositions";
import {
  getImportedStatements,
  adoptStatementPositions,
  listKnownIsins,
} from "@/actions/brokerImport";
import QuoteProbe from "@/components/QuoteProbe";
import AutoPrice from "@/components/AutoPrice";
import PricingCrossCheck from "@/components/PricingCrossCheck";
import MobileFold from "@/components/MobileFold";

/** A form action may not return a value; the counts go to the audit log. */
async function adoptAction(formData: FormData) {
  "use server";
  await adoptStatementPositions(formData);
}

export default async function InvestmentsPage() {
  const language = await currentLanguage();
  const { fmt } = formatFor(language);
  const uiText = await textForRequest();
  const [
    valueSeries,
    accountList,
    playlistList,
    lastPricedAt,
  ] = await Promise.all([
    getPortfolioValueOverTime(),
    listAccountsForHoldings(),
    listPlaylists(),
    lastQuoteRefreshAt(),
  ]);
  const contribution = await getPortfolioContribution();
  // Manual holdings, open trades and coin balances in one shape, so one table
  // can group them and one chart can measure what that table is showing.
  const portfolioItems = await getPortfolioItems();
  /**
   * Each position's mark, from what has already been asked for. Decoration —
   * see `actions/logos.ts` — and read here rather than inside
   * `getPortfolioItems` so the dashboard, which shows no logos, does not pay
   * for a page of images it will not draw.
   */
  const logos = await logosFor(portfolioItems.items.map(holdingLogoSymbol));



  const unitemised = await getUnitemisedInvestments();
  const importedStatements = await getImportedStatements();
  const knownIsins = await listKnownIsins();
  const realised = await getRealisedTotal();
  const summary = portfolioSummary(portfolioItems.items);

  const base = portfolioItems.baseCurrency;
  const pnlColor =
    summary.pnl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]";
  /**
   * Says what the figure is made of, so it can't be read as sales alone. The
   * same words as on Analysis, from the same parts: the two cards used to be
   * built two ways and disagreed (`realisedTradeTotal`).
   */
  const realisedText = realisedNote({
    tradesKnown: !realised.tradesUnknown,
    tradesReported: realised.tradesReported,
    tradesDerived: realised.tradesDerived,
    manualSales: realised.manualSales,
    dividends: realised.dividends,
    interest: realised.interest,
    unconverted: realised.unconverted,
  }, uiText);

  return (
    <div className="holdings-page space-y-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold">{uiText("Investments")}</h1>
          <p className="text-xs text-[var(--muted)] mt-1">{uiText("Everything you hold, synced and manual, in one place. Account balances hold your idle cash; positions add on top.")}</p>
          {/*
            Keeps quoted prices current while this page is open.

            The scheduled route does the same, but it lives in the
            docker-compose scheduler and needs SYNC_SECRET — someone running
            `npm run dev` has neither, which is how eleven prices sat fifteen
            days old while the machinery to refresh them worked perfectly. This
            needs nothing configured and stops when the tab is not visible.
          */}
          <div className="mt-1">
            <AutoSync
              syncAction={autoRefreshPricesAction}
              lastSyncAt={lastPricedAt}
              staleMinutes={REPRICE_AFTER_MINUTES}
              intervalMinutes={REPRICE_AFTER_MINUTES}
            />
          </div>
        </div>
        <nav aria-label={uiText("Holdings sections")} className="flex flex-wrap gap-2">
          <a href="#what-you-hold" className="btn-secondary">{uiText("What you hold")}</a>
          <a href="#portfolio-value-over-time" className="btn-secondary">{uiText("Portfolio value over time")}</a>
          <Link href="/settings/names" className="btn-secondary">{uiText("Name your tickers")}</Link>
        </nav>
      </div>

      <Section title="Search assets" defaultOpen persistKey="asset-search"><AssetSearch navigate /></Section>

      {/* Computed from the same items the table shows. These used to come from
          manual holdings alone, so with everything synced they read zero while
          the table below reported a real loss. Two numbers for one question is
          worse than either being wrong. */}
      <div className="holdings-summary grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* One definition for all five cards: everything the table below shows.
            Portfolio Value used to come from getPortfolioContribution, which
            deliberately excludes positions already inside an account balance —
            so it read 84 next to a Market-exposed of 177, and the two could
            never be reconciled by anyone looking at them. What the contribution
            figure answers is a different question, and it now says so. */}
        <Stat
          label={uiText("Portfolio Value")}
          value={summary.floating + summary.stable}
          currency={base}
          note={
            contribution.portfolioValue !== summary.floating + summary.stable
              ? `${contribution.portfolioValue.toFixed(2)} of this is new to Net Worth`
              : "counted once in Net Worth"
          }
        />
        <Stat
          label={uiText("Unrealized P&L")}
          value={summary.pnl}
          currency={base}
          className={pnlColor}
          // On cost, which is what a return is measured against. The note used
          // to say "of what can move" — naming the market value as the
          // denominator when the arithmetic uses the cost, so the words and the
          // number described two different things.
          note={`${summary.pnlPercent.toFixed(2)}% on ${fmt(summary.cost, base)} invested`}
        />
        <Stat
          label={uiText("Market-exposed")}
          value={summary.floating}
          currency={base}
          note={`cost ${summary.cost.toFixed(2)}`}
        />
        <Stat
          label={uiText("Cash & stablecoins")}
          value={summary.stable}
          currency={base}
          note={
            summary.projectedYield > 0
              ? `earning ${summary.projectedYield.toFixed(2)}/yr`
              : summary.unratedStable > 0
                ? "no interest rate set"
                : undefined
          }
        />
        <Stat
          label={uiText("Realized P&L")}
          value={realised.total}
          currency={base}
          className={
            realised.total >= 0
              ? "text-[var(--green)]"
              : "text-[var(--red)]"
          }
          // Everything that has actually been paid: sales closed, dividends
          // received and interest credited. Interest and dividends belong here
          // — they arrived and stayed, and nothing about them is on paper.
          note={realisedText}
        />
      </div>

      {/* Keep both shortcut destinations visible in every display mode. */}
      <section id="portfolio-value-over-time" aria-label={uiText("Portfolio value over time")} className="scroll-mt-24">
        <TimeSeriesCard
          title={uiText("Portfolio value over time")}
          series={valueSeries.map((p) => ({ date: p.date, value: p.portfolioValue }))}
          currency={contribution.baseCurrency}
          note="Built from snapshots, so it starts the day tracking did. An imported statement reaches further back but records prices paid, not what things were worth since."
        />
      </section>

      <MobileFold simpleOnly title="History and checks" persistKey="simple-investment-analysis" className="space-y-8">
      {/* What the statement can account for, which is further back than any
          snapshot but a different measure — see the component. */}
      <MobileFold title="Statement history" persistKey="statement-history">
        <StatementHistory />
      </MobileFold>

      {/* The five cards above, reconciled per platform. */}
      <MobileFold title="Audit by platform" persistKey="portfolio-audit">
        <PortfolioAudit items={portfolioItems.items} currency={base} />
      </MobileFold>
      </MobileFold>


      {/* One table for everything you hold, grouped and filtered however you
          want to look at it — and the chart measures whatever it is showing,
          so the two cannot drift apart. Open trades are listed but NOT counted
          in Portfolio Value: their value is already inside the account equity. */}
      <div id="what-you-hold" className="holdings-list card p-4 scroll-mt-24">
        <div className="flex items-baseline justify-between gap-3 flex-wrap mb-1">
          <div className="text-sm font-medium">{uiText("What you hold")}</div>
          <div className="text-xs text-[var(--muted)]">{uiText("open trades are shown but not added to Portfolio Value")}</div>
        </div>
        <div className="text-xs text-[var(--muted)] mb-3">{uiText("Tag positions on the")}{" "}
          <Link href="/positions" className="text-[var(--accent-text)]">{uiText("Positions page")}</Link>{" "}{uiText("and they group here.")}</div>
        <PortfolioTable
          items={portfolioItems.items}
          currency={portfolioItems.baseCurrency}
          logos={logos.images}
        />
      </div>

      {/* Placed directly under the table, because the question it answers is
          "why doesn't this add up to the dashboard?" — which you ask while
          looking at the table, not somewhere else on the page. */}
      <MobileFold title="Investments not itemised" persistKey="unitemised">
        <UnitemisedInvestments
          items={unitemised.items}
          total={unitemised.total}
          currency={unitemised.baseCurrency}
        />
      </MobileFold>

      {/* Right under the table, because that is where you notice the rows are
          read-only and want to do something about it. */}
      <MobileFold title="Positions from statements" persistKey="adopt-statement">
        <AdoptStatementPositions accounts={importedStatements} action={adoptAction} />
      </MobileFold>

      <MobileFold title="Price tools" persistKey="price-tools" className="space-y-8">
        {/* Only worth showing once there are ISINs to ask about. */}
        {/* The automatic route first; the gateway probe stays as the manual
            fallback for anything Stooq doesn't carry. */}
        {knownIsins.length > 0 && <AutoPrice />}
        {/* Immediately under the button that sets the prices, because that is
            when a disagreement is worth knowing about. */}
        <PricingCrossCheck />
        {knownIsins.length > 0 && <QuoteProbe suggestions={knownIsins} />}
      </MobileFold>

      <Section title="Add a position by hand" summary={uiText("for anything not synced")}>
        <RetryableForm action={submitHoldingCreation} className="max-w-2xl">
          <AssetSearch />
          <select aria-label={uiText("Account")} name="accountId" className="input" required defaultValue="">
            <option value="">{uiText("Account holding this position…")}</option>
            {accountList.map((a) => (
              <option translate="no" key={a.id} value={a.id}>
                {a.institution} — {a.name}
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <input
              aria-label={uiText("Quantity")}
              name="quantity"
              type="number"
              step="0.00000001"
              placeholder={uiText("Quantity")}
              className="input"
              required
            />
            <select aria-label={uiText("Currency")} name="currency" className="input">
              <option value="EUR">EUR</option>
              <option value="USD">USD</option>
            </select>
          </div>

          <HoldingFormFields playlistOptions={playlistList} />

          <button type="submit" className="btn w-full">{uiText("Add position")}</button>
        </RetryableForm>
      </Section>
    </div>
  );
}

async function Stat({
  label,
  value,
  className = "",
  currency = "EUR",
  note,
}: {
  label: string;
  value: number;
  className?: string;
  currency?: string;
  note?: string;
}) {
  const uiText = await textForRequest();
  return (
    <div className="card p-4">
      <div className="text-xs text-[var(--muted)] mb-1">{uiText(label ?? "")}</div>
      <div className={`text-xl font-semibold truncate ${className}`}>
        <Money value={value} currency={currency} />
      </div>
      {note && <div className="text-xs text-[var(--muted)] mt-1 truncate">{uiText(note)}</div>}
    </div>
  );
}
