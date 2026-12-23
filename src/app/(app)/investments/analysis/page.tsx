import { textForRequest } from "@/actions/pageLanguage";
import SymbolName from "@/components/SymbolName";
import ResponsiveTable from "@/components/ResponsiveTable";
import {
  getPortfolioAnalysis,
  getGroupedPerformance,
  getPortfolioReturns,
} from "@/actions/investments";
import { PERFORMANCE_STATUS_OPTIONS, type PerformanceFilters, type PerformanceStatus } from "@/lib/portfolio/classifiedPerformance";
import PortfolioReturns from "@/components/PortfolioReturns";
import { Money } from "@/components/PrivacyContext";
import DonutChart from "@/components/DonutChart";
import { tagLabel, type TagAxis, riskColor } from "@/lib/portfolio/tags";
import {
  GROUP_BY_OPTIONS,
  SORT_COLUMNS,
  groupValueLabel,
  type Breakdown,
  type GroupByKey,
  type GroupMember,
  type GroupPerformance,
  type SortKey,
} from "@/lib/portfolio/analysis";
import { listAnalysisViews, saveAnalysisView, deleteSavedView } from "@/actions/savedViews";
import { filterParam, serialiseView, suggestName } from "@/lib/portfolio/savedViews";
import PerformanceFilterBar from "@/components/PerformanceFilterBar";
import SavedViews from "@/components/SavedViews";
import FilterLink from "@/components/FilterLink";
import FilterSelect from "@/components/FilterSelect";
import GainAttribution from "@/components/GainAttribution";
import { getRealisedTotal } from "@/actions/dividends";
import { realisedNote } from "@/lib/trading/realised";
import ContributionBreakdown from "@/components/ContributionBreakdown";
import StatementBreakdown from "@/components/StatementBreakdown";
import { getStatementBreakdown } from "@/actions/brokerImport";
import Link from "next/link";
import { Fragment } from "react";
import { getDashboardWindowPreferences } from "@/actions/settings";
import Section from "@/components/Section";
import ExposureCards from "@/components/ExposureCards";
import { getExposure, getFeesByYear } from "@/actions/exposure";
import { logosFor } from "@/actions/logos";
import InvestmentCosts from "@/components/InvestmentCosts";

export default async function PortfolioAnalysisPage({
  searchParams,
}: {
  /** Filters repeat a parameter, one per value (`f_playlist=Core&f_playlist=Growth`). */
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const uiText = await textForRequest();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const sp = {
    groupBy: one(params.groupBy),
    then: one(params.then),
    sort: one(params.sort),
    dir: one(params.dir),
    synced: one(params.synced),
    open: one(params.open),
    sub: one(params.sub),
    status: one(params.status),
    companies: one(params.companies),
  };
  const status = PERFORMANCE_STATUS_OPTIONS.find(o => o.value === sp.status)?.value ?? "both";
  const groupBy = (GROUP_BY_OPTIONS.find((o) => o.value === sp.groupBy)?.value ?? "playlist") as GroupByKey;
  /** A second grouping inside the first ("playlist, then risk"); never the first again. */
  const thenBy = (GROUP_BY_OPTIONS.find((o) => o.value === sp.then && o.value !== groupBy)?.value ?? null) as GroupByKey | null;
  const sort = (SORT_COLUMNS.find((c) => c.key === sp.sort)?.key ?? "value") as SortKey;
  const dir: "asc" | "desc" = sp.dir === "asc" ? "asc" : "desc";
  // Cash/stablecoins count by default; "off" hides that asset category.
  const includeSynced = sp.synced !== "off";
  /**
   * Which group is opened, in the URL rather than in component state.
   *
   * This page is a server component and already builds query strings for
   * grouping and sorting, so a disclosure is one more parameter rather than a
   * reason to move the whole table to the client — and the opened view is a
   * link you can come back to.
   */
  const openGroup = sp.open ?? null;
  /** Within the opened group, which of its second-level groups is opened. */
  const openSub = thenBy ? sp.sub ?? null : null;

  const statement = await getStatementBreakdown();
  const a = await getPortfolioAnalysis(includeSynced);
  // The base currency, which need not be euros: every amount here was
  // converted to it, and used to be drawn with a euro sign regardless.
  const currency = a.currency;
  const realised = await getRealisedTotal();
  const returns = await getPortfolioReturns();
  const { preferences: windowPreferences, version: windowPreferenceVersion } = await getDashboardWindowPreferences();
  /**
   * The look-through table lists the largest companies unless asked for all of
   * them: a fund's published file names every position, and a small-cap fund
   * alone holds 3 582 of them.
   */
  const allCompanies = sp.companies === "all";
  const exposure = await getExposure(allCompanies ? 0 : 250);
  /**
   * The companies' marks, asked for by listing and stored here. Read after the
   * exposure because it is the exposure that decides which companies there are
   * — and only the ones on the page, so a picture is never fetched for a row
   * nobody sees.
   *
   * The funds held are in the list beside the companies, and not because they
   * are drawn here — they are not. It is the count of what is missing that
   * needs them: a fund bought today is not a company inside a fund, so without
   * this the button would say there is nothing to read while the new holding
   * sat in *What you hold* with a letter where its mark belongs.
   */
  const logos = await logosFor([
    ...exposure.inside.companies.map((c) => c.symbol),
    ...exposure.matches.map((m) => m.lookup),
  ]);
  const fees = await getFeesByYear();
  const {
    groups: grouped,
    options: filterOptions,
    filters,
  } = await getGroupedPerformance(
    groupBy,
    sort,
    dir,
    includeSynced,
    status,
    thenBy,
    Object.fromEntries(GROUP_BY_OPTIONS.map((o) => [o.value, params[filterParam(o.value)]]))
  );
  const filtered = Object.values(filters).some((v) => v && v.length > 0);
  const groupLabel = GROUP_BY_OPTIONS.find((o) => o.value === groupBy)!.label;
  const best = [...grouped].filter((g) => g.cost > 0).sort((x, y) => y.pnlPercent - x.pnlPercent)[0];
  const displayGroup = (axis: GroupByKey, key: string) => key !== "Unset" && ['account', 'playlist', 'symbol'].includes(axis) ? groupValueLabel(axis, key) : uiText(groupValueLabel(axis, key));
  const label = (k: string) => displayGroup(groupBy, k);
  const subLabel = (k: string) => (thenBy ? displayGroup(thenBy, k) : k);
  /**
   * The view's address with some of it changed. Filters are carried as they
   * are unless replaced, and repeat their parameter once per value.
   */
  const query = (over: Record<string, string>, withFilters: PerformanceFilters = filters) => {
    const q = new URLSearchParams({
      groupBy,
      sort,
      dir,
      synced: includeSynced ? "on" : "off",
      status,
      ...(thenBy === null ? {} : { then: thenBy }),
      ...(openGroup === null ? {} : { open: openGroup }),
      ...(openSub === null ? {} : { sub: openSub }),
      ...over,
    });
    for (const o of GROUP_BY_OPTIONS) for (const v of withFilters[o.value] ?? []) q.append(filterParam(o.value), v);
    return q.toString();
  };
  const qs = (over: Record<string, string>) => "?" + query(over);
  const filterBase = (() => {
    const q = new URLSearchParams(query({}, {}));
    q.delete("open");
    q.delete("sub");
    return q.toString();
  })();
  const pnlColor = a.totals.totalPnL >= 0 ? "text-[var(--green)]" : "text-[var(--red)]";

  const currentConfig = {
    groupBy,
    sort,
    dir,
    synced: includeSynced ? "on" : "off",
    status,
    ...(thenBy === null ? {} : { then: thenBy }),
    ...(filtered ? { filters } : {}),
  };
  const savedViewList = await listAnalysisViews();
  // Same builder as the chips use, so "already saved" compares like with like.
  const currentQuery = serialiseView(currentConfig);
  const suggested = suggestName(currentConfig, {
    groupBy: Object.fromEntries(GROUP_BY_OPTIONS.map((o) => [o.value, o.label])),
    sort: Object.fromEntries(SORT_COLUMNS.map((c) => [c.key, c.label])),
  });

  /**
   * The empty state used to hide the whole page.
   *
   * `a.holdings` is what the risk analysis can group and rank — and it is empty
   * for someone whose money is entirely synced or entirely rebuilt from a
   * statement. Everything below it, including the statement breakdown and the
   * gain attribution, needs none of that and was being hidden along with it.
   *
   * So the empty state stays for the part that is genuinely empty, and the rest
   * of the page renders regardless.
   */
  if (a.holdings.length === 0 && grouped.length === 0 && status === "both" && !filtered) {
    return (
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <h1 className="text-lg font-semibold">{uiText("Portfolio analysis")}</h1>
          {/* The toggle must stay reachable here, or switching it off with no
              manual positions would leave no way to switch it back on. */}
          <FilterLink href={qs({ synced: includeSynced ? "off" : "on" })} className="btn whitespace-nowrap">
            {includeSynced ? uiText("Cash & stablecoins: ON") : uiText("Cash & stablecoins: OFF")}
          </FilterLink>
        </div>
        <CashExplanation />
        <div className="card p-8 text-center text-sm text-[var(--muted)]">
          {includeSynced ? (
            <>{uiText("Nothing to analyse yet —")}{" "}
              <Link href="/investments" className="text-[var(--accent-text)]">{uiText("add a position")}</Link>{" "}{uiText("first.")}</>
          ) : (
            <>{uiText("No positions match this view. Turn cash and stablecoins back on above to include them.")}</>
          )}
        </div>

      {/* How much of the portfolio the breakdowns above actually describe.
          Every one of them files an unset axis under "unset", which reads as a
          category rather than as an admission — so this says it plainly, and
          says which positions to fix first. */}
      {a.tagging.positions > 0 && a.needsTags.length > 0 && (
        <section className="card p-4" style={{ borderLeft: "2px solid var(--amber)" }}>
          <div className="text-sm font-medium">
            {a.tagging.complete === 0
              ? uiText("None of these positions is fully classified")
              : uiText("{0} of {1} positions are not fully classified", { "0": a.needsTags.length, "1": a.tagging.positions })}
          </div>
          <p className="text-xs text-[var(--muted)] mt-1 max-w-3xl leading-relaxed">{uiText("The breakdowns above group anything unanswered under ")}<em>{uiText("unset")}</em>{uiText(", so where that slice is large they are mostly drawing the absence of an answer.")}{" "}
            <Money value={a.tagging.incompleteValue} currency={currency} />{uiText(" sits in positions missing at least one axis.")}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
            {a.coverage.map((c) => (
              <div key={c.axis}>
                <div className="text-xs text-[var(--muted)] uppercase tracking-wide">
                  {uiText(c.label ?? "")}
                </div>
                <div
                  className="text-lg font-semibold"
                  style={{
                    color:
                      c.coverage === null
                        ? "var(--muted)"
                        : c.coverage === 0
                          ? "var(--red)"
                          : c.coverage < 50
                            ? "var(--amber)"
                            : "var(--green)",
                  }}
                >
                  {/* Null, not 0%: a percentage of an empty portfolio is a
                      question with no answer. */}
                  {c.coverage === null ? "—" : `${c.coverage.toFixed(0)}%`}
                </div>
                <div className="text-xs text-[var(--muted)]">
                  {c.untagged === 0
                    ? uiText("every position answered")
                    : uiText("{0} unanswered · {1} {2}", { "0": c.untagged, "1": c.untaggedValue.toFixed(2), "2": currency })}
                </div>
              </div>
            ))}
          </div>

          {/* Ordered by money: classifying the largest holding moves every
              breakdown on the page, and classifying the smallest moves none. */}
          <div className="overflow-auto max-h-72 mt-4">
            <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap text-xs w-full">
              <thead>
                <tr>
                  <th>{uiText("Position")}</th>
                  <th className="text-right">{uiText("Value")}</th>
                  <th>{uiText("Still to answer")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {a.needsTags.map((g) => (
                  <tr key={g.symbol}>
                    <td className="max-w-64 truncate"><SymbolName symbol={g.symbol} short /></td>
                    <td className="text-right">
                      <Money value={g.value} currency={currency} />
                    </td>
                    <td className="text-[var(--amber)]">
                      {g.missing.map((m) => m.label).join(", ")}
                    </td>
                    <td className="text-right">
                      <Link href="/positions" className="text-[var(--accent-text)]">{uiText("tag →")}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable></div>
          </div>
        </section>
      )}

        {/* Independent of the risk analysis above: these read the imported
            statement and the account history, not the tagged positions. */}
        <GainAttribution />
        <ContributionBreakdown />

        {statement && (
          <div>
            <div className="text-sm font-medium mb-3">{uiText("From your imported statement")}</div>
            <StatementBreakdown data={statement} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold">{uiText("Portfolio analysis")}</h1>
          <p className="text-xs text-[var(--muted)] mt-1">{uiText("Exposure, P&L and yield across everything you hold — manual, imported and synced.")}{" "}
            {includeSynced
              ? uiText("Cash and stablecoins are included.")
              : uiText("Cash and stablecoins are excluded from the allocation and position breakdowns.")}
          </p>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          <FilterLink
            href={qs({ synced: includeSynced ? "off" : "on" })}
            className="btn-secondary whitespace-nowrap"
            aria-describedby="cash-stablecoins-help"
          >
            {includeSynced ? uiText("Cash & stablecoins: ON") : uiText("Cash & stablecoins: OFF")}
          </FilterLink>
        </div>
      </div>

      {/* ---- Headline numbers ---- */}
      <Section title="Portfolio overview" essential defaultOpen persistKey="analysis-overview">
      <div className="grid grid-cols-1 min-[390px]:grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat currency={currency} label={uiText("Portfolio Value")} value={a.totals.totalValue} />
        <Stat currency={currency} label={uiText("Cost Basis")} value={a.totals.totalCost} />
        <Stat currency={currency} label={uiText("Unrealized P&L")} value={a.totals.totalPnL} percent={a.totals.totalCost > 0 ? a.totals.totalPnLPercent : null} note="Return on known cost of open positions" className={pnlColor} />
        <Stat
          currency={currency}
          label={uiText("Realized P&L")}
          value={realised.total}
          percent={null}
          note={`${realisedNote({
            tradesKnown: !realised.tradesUnknown,
            tradesReported: realised.tradesReported,
            tradesDerived: realised.tradesDerived,
            manualSales: realised.manualSales,
            dividends: realised.dividends,
            interest: realised.interest,
            unconverted: realised.unconverted,
          }, uiText)}. ${uiText("The same figure as Investments; no percentage, since the cost of closed positions is not in this summary.")}`}
          className={realised.total >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}
        />
      </div>

      </Section>

      <Section title="Cash & stablecoins vs other assets" essential defaultOpen persistKey="analysis-asset-split">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="text-xs text-[var(--muted)] mb-1">{uiText("Cash & stablecoins")}</div>
            <div className="text-lg font-semibold text-[var(--green)]">
              <Money value={a.split.stable} currency={currency} />
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--muted)] mb-1">{uiText("Floating (market-exposed)")}</div>
            <div className="text-lg font-semibold text-[var(--amber)]">
              <Money value={a.split.floating} currency={currency} />
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--muted)] mb-1">{uiText("Market-exposed share")}</div>
            <div className="text-lg font-semibold">{a.split.floatingPercent.toFixed(1)}%</div>
          </div>
        </div>
        <div className="mt-3 h-2 w-full rounded-full overflow-hidden flex bg-[var(--surface-2)]">
          <div style={{ width: `${100 - a.split.floatingPercent}%`, background: "var(--green)" }} />
          <div style={{ width: `${a.split.floatingPercent}%`, background: "var(--amber)" }} />
        </div>
        <div className="mt-4"><CashExplanation /></div>
      </Section>

      {/* ---- Grouped performance: sortable by every variable ---- */}
      <Section title="Performance" essential defaultOpen persistKey="analysis-performance">
        {/* Nine groupings crossed with seven sort columns is a lot to rebuild by
            hand each visit; these are the two or three you actually use. */}
        <div className="mb-3 pb-3 border-b border-[var(--border)]">
          <SavedViews
            views={savedViewList}
            currentQuery={currentQuery}
            suggestedName={suggested}
            saveAction={saveAnalysisView}
            deleteAction={deleteSavedView}
          />
        </div>

        <PerformanceFilterBar base={filterBase} filters={filters} options={filterOptions} />

        <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
          <div>
            <div className="text-sm font-medium">{uiText("Performance by ")}{uiText(groupLabel.toLowerCase() ?? "")}
              {thenBy && uiText(", then by {0}", { 0: uiText(GROUP_BY_OPTIONS.find((o) => o.value === thenBy)!.label).toLowerCase() })}
            </div>
            {best && (
              <div className="text-xs text-[var(--muted)] mt-1">{uiText("Best: ")}<span className="text-[var(--green)]">{label(best.key)}</span>{uiText(" at")}{" "}
                {best.pnlPercent.toFixed(1)}%
              </div>
            )}
          </div>
          {/* Built with `qs`, so the grouping carries the rest of the view with
              it. The form this replaces listed `sort` and `dir` as hidden
              inputs and stopped there, so changing the grouping dropped
              `synced` — whose absence reads as on — and closed the open group. */}
          <div className="flex flex-wrap gap-2 text-xs">
            <FilterSelect label={uiText("Position status")} value={status}
              options={PERFORMANCE_STATUS_OPTIONS.map(o => ({ value: o.value, label: uiText(o.label), href: qs({ status: o.value }) }))} />
            <FilterSelect
              label={uiText("Group by")}
              value={groupBy}
              options={GROUP_BY_OPTIONS.map((o) => ({
                value: o.value,
                label: uiText("Group by: {0}", { 0: uiText(o.label) }),
                // Grouping by what was the second level leaves no second level.
                href: qs({ groupBy: o.value, ...(o.value === thenBy ? { then: "" } : {}) }),
              }))}
            />
            {/* Groups inside groups: each playlist split by risk, each account by
                asset type. Opening a group shows its own groups. */}
            <FilterSelect
              label={uiText("Then by")}
              value={thenBy ?? ""}
              options={[
                { value: "", label: uiText("Then by: nothing"), href: qs({ then: "", sub: "" }) },
                ...GROUP_BY_OPTIONS.filter((o) => o.value !== groupBy).map((o) => ({
                  value: o.value,
                  label: uiText("Then by: {0}", { 0: uiText(o.label) }),
                  href: qs({ then: o.value, sub: "" }),
                })),
              ]}
            />
          </div>
        </div>

        <p className="text-xs text-[var(--muted)] mt-2">{uiText("This filter applies to this performance breakdown and its details.")}</p>
        {(groupBy === "playlist" || thenBy === "playlist") && (
          <p className="text-xs text-[var(--muted)] mt-1">{uiText("A position in several playlists counts in full in each, so the playlists can add up to more than the whole.")}</p>
        )}
        {status !== "closed" && <DonutChart data={grouped.filter((g) => g.value > 0).map((g) => ({ name: label(g.key), value: g.value }))} currency={currency} />}

        <div className="overflow-x-auto mt-4">
          <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap">
            <thead>
              <tr>
                {SORT_COLUMNS.map((c) => (
                  <th key={c.key} className={c.numeric ? "text-right" : undefined}>
                    <FilterLink
                      href={qs({ sort: c.key, dir: sort === c.key && dir === "desc" ? "asc" : "desc" })}
                      className="hover:underline"
                    >
                      {uiText(c.label ?? "")}
                      {sort === c.key && (dir === "desc" ? " ↓" : " ↑")}
                    </FilterLink>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grouped.length === 0 && <tr><td colSpan={7}>{uiText("No ")}{status === "open" ? uiText("open positions") : status === "closed" ? uiText("closed trades") : uiText("positions or trades")}{uiText(" match this selection.")}</td></tr>}
              {grouped.map((g) => (
                <Fragment key={g.key}>
                <tr>
                  <td>
                    {/* Opening a group is a link, so the view survives a
                        refresh and can be sent to someone. */}
                    <FilterLink
                      href={qs({ open: openGroup === g.key ? "" : g.key, sub: "" })}
                      className="hover:underline"
                      style={groupBy === "riskLevel" ? { color: riskColor(g.key) } : undefined}
                    >
                      {openGroup === g.key ? "▾ " : "▸ "}
                      {label(g.key)}
                    </FilterLink>
                    {status !== "closed" && (
                      <div className="text-xs text-[var(--muted)]">
                        {g.percent.toFixed(1)}{uiText("% of ")}{filtered ? uiText("what the filters show") : uiText("portfolio")}
                      </div>
                    )}
                  </td>
                  <GroupCells g={g} status={status} currency={currency} />
                </tr>

                {/* What the group is made of. These are the very rows the
                    totals above were summed from, so the detail cannot
                    disagree with the line it sits under. With a second
                    grouping, it is made of groups first, each opening on its
                    own members. */}
                {openGroup === g.key && (
                  <>
                    {g.children
                      ? g.children.map((c) => (
                          <Fragment key={c.key}>
                            <tr style={{ background: "var(--surface-2)" }}>
                              <td className="pl-8">
                                <FilterLink
                                  href={qs({ sub: openSub === c.key ? "" : c.key })}
                                  className="hover:underline"
                                  style={thenBy === "riskLevel" ? { color: riskColor(c.key) } : undefined}
                                >
                                  {openSub === c.key ? "▾ " : "▸ "}
                                  {subLabel(c.key)}
                                </FilterLink>
                                {status !== "closed" && (
                                  <div className="text-xs text-[var(--muted)]">
                                    {c.percent.toFixed(1)}{uiText("% of ")}{label(g.key)}
                                  </div>
                                )}
                              </td>
                              <GroupCells g={c} status={status} currency={currency} />
                            </tr>
                            {openSub === c.key && <MemberRows members={c.members} currency={currency} indent="pl-14" />}
                          </Fragment>
                        ))
                      : <MemberRows members={g.members} currency={currency} indent="pl-8" />}

                    <tr style={{ background: "var(--surface-2)" }}>
                      <td colSpan={7}>
                        <p className="text-xs text-[var(--muted)] leading-relaxed whitespace-normal max-w-prose">{uiText("Open positions and individual realised trades are grouped by their own tags. Value and unrealized P&L come from open positions; realised P&L comes from closed trades, including assets no longer held. Missing tags appear under Unset.")}</p>
                      </td>
                    </tr>
                  </>
                )}
                </Fragment>
              ))}
            </tbody>
          </ResponsiveTable></div>
        </div>
      </Section>

      <Section title="Portfolio allocation" persistKey="analysis-allocation">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BreakdownCard currency={currency} title={uiText("By account / wallet")} rows={a.byAccount} donut />
        <BreakdownCard currency={currency} title={uiText("By asset type")} rows={a.byAssetType} axis="assetType" translate donut />
      </div>
      </Section>

      <Section title="Sectors, countries and regions" persistKey="analysis-exposure">
        <ExposureCards
          view={exposure}
          logos={logos.images}
          logosDue={logos.due}
          showAllHref={allCompanies ? null : qs({ companies: "all" })}
          showFewerHref={allCompanies ? qs({ companies: "top" }) : null}
        />
      </Section>

      <Section title="What investing costs" persistKey="analysis-costs">
        <InvestmentCosts costs={exposure.costs} fees={fees.years} unconvertible={fees.unconvertible} currency={fees.currency} />
      </Section>

      {windowPreferences["portfolio-returns"] !== "hidden" && <Section title="Investment returns" essential defaultOpen={windowPreferences["portfolio-returns"] === "visible"} preferenceVersion={windowPreferenceVersion}>
      <PortfolioReturns
        timeWeighted={returns.timeWeighted}
        moneyWeighted={returns.moneyWeighted}
        withheld={returns.withheld}
        coverage={returns.coverage}
        netContributed={returns.netContributed}
        currentValue={returns.currentValue}
        currency={returns.baseCurrency}
      />
      </Section>}

      {windowPreferences["gain-attribution"] !== "hidden" && <Section title="Where the gains came from" defaultOpen={windowPreferences["gain-attribution"] === "visible"} preferenceVersion={windowPreferenceVersion}><GainAttribution /></Section>}
      {windowPreferences.contributions !== "hidden" && <Section title="Money added versus money made" defaultOpen={windowPreferences.contributions === "visible"} preferenceVersion={windowPreferenceVersion}><ContributionBreakdown /></Section>}

      {/* ---- Staking / yield ---- */}
      {(a.staking.stakedValue > 0 || a.staking.rewardsEarned > 0) && (
        <Section title="Yield & staking">
          <div className="grid grid-cols-1 min-[390px]:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">{uiText("Earning yield")}</div>
              <div className="text-lg font-semibold">
                <Money value={a.staking.stakedValue} currency={currency} />
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">{uiText("Weighted APR")}</div>
              <div className="text-lg font-semibold">{a.staking.weightedApr.toFixed(2)}%</div>
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">{uiText("Projected / year")}</div>
              <div className="text-lg font-semibold text-[var(--accent-text)]">
                <Money value={a.staking.projectedAnnual} currency={currency} />
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1">{uiText("Rewards received")}</div>
              <div className="text-lg font-semibold text-[var(--green)]">
                <Money value={a.staking.rewardsEarned} currency={currency} />
              </div>
            </div>
          </div>
          <p className="text-xs text-[var(--muted)] mt-3">{uiText("\"Projected / year\" is an estimate (APR × current value), not realised income.")}</p>
        </Section>
      )}

      {/* ---- Warnings ---- */}
      {(a.concentration.length > 0 || a.mismatches.length > 0) && (
        <Section title="Things worth a look">
          {a.concentration.map((c) => (
            <div key={c.key} className="text-sm text-[var(--muted)]">
              ⚠️ <span className="text-[var(--foreground)]">{c.key}</span>{uiText(" is ")}{c.percent.toFixed(1)}{uiText("% of the portfolio — a single position carrying most of the risk.")}</div>
          ))}
          {a.mismatches.map((m) => (
            <div key={m.id} className="text-sm text-[var(--muted)]">
              🕒 <span className="text-[var(--foreground)]"><SymbolName symbol={m.symbol} short /></span>{uiText(" is tagged short term but")}{" "}
              {uiText(tagLabel(m.riskLevel, "risk")?.toLowerCase() ?? "")}{uiText(" — money you may need soon sitting in a volatile position.")}</div>
          ))}
        </Section>
      )}

      {/* ---- Breakdowns ---- */}
      <Section title="Risk and time horizon">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BreakdownCard currency={currency} title={uiText("By risk level")} rows={a.byRisk} axis="risk" translate colorByRisk />
        <BreakdownCard currency={currency} title={uiText("By time horizon")} rows={a.byTimeHorizon} axis="timeHorizon" translate />
      </div>
      </Section>

      {statement && (
        <Section title="From your imported statement">
          <StatementBreakdown data={statement} />
        </Section>
      )}

      {/* ---- Winners & losers ---- */}
      <Section title="Biggest gains and losses">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card p-4">
          <div className="text-sm font-medium">{uiText("Biggest gains")}</div>
          <div className="text-xs text-[var(--muted)] mb-3">{uiText("On paper — nothing here has been sold.")}</div>
          <MoversTable currency={currency} rows={a.movers.winners} positive />
        </div>
        <div className="card p-4">
          <div className="text-sm font-medium">{uiText("Biggest losses")}</div>
          <div className="text-xs text-[var(--muted)] mb-3">{uiText("On paper — a price move can take these back.")}</div>
          <MoversTable currency={currency} rows={a.movers.losers} />
        </div>
      </div>

      {/* ---- Full position table ---- */}
      </Section>

      <Section title="All positions">
        <div className="overflow-x-auto">
        <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap">
          <thead>
            <tr>
              <th>{uiText("Symbol")}</th>
              <th>{uiText("Account")}</th>
              <th>{uiText("Type")}</th>
              <th>{uiText("Risk")}</th>
              <th>{uiText("Horizon")}</th>
              <th>{uiText("Value")}</th>
              <th>APR</th>
            </tr>
          </thead>
          <tbody>
            {a.holdings.map((h) => (
              <tr key={h.id}>
                <td>
                  <Link href={`/investments/${h.id}`} className="hover:underline font-medium">
                    <SymbolName symbol={h.symbol} short />
                  </Link>
                </td>
                <td><span translate="no">{h.accountName ?? "—"}</span></td>
                <td>{uiText(tagLabel(h.assetType, "assetType") ?? "—")}</td>
                <td style={{ color: riskColor(h.riskLevel) }}>{uiText(tagLabel(h.riskLevel, "risk") ?? "—")}</td>
                <td>{uiText(tagLabel(h.timeHorizon, "timeHorizon") ?? "—")}</td>
                <td>
                  <Money value={h.quantity * h.currentPrice} currency={currency} />
                </td>
                <td>{h.apr ? `${h.apr.toFixed(2)}%` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable></div>
        </div>
      </Section>
    </div>
  );
}

async function CashExplanation() {
  const uiText = await textForRequest();
  return (
    <details className="card p-4" id="cash-stablecoins-help">
      <summary className="cursor-pointer text-sm font-medium">{uiText("What are cash & stablecoins?")}</summary>
      <div className="mt-3 space-y-2 text-xs text-[var(--muted)] leading-relaxed">
        <p><strong className="text-[var(--foreground)]">{uiText("Cash")}</strong>{uiText(" means currency balances included in this portfolio, such as EUR or USD.")}</p>
        <p><strong className="text-[var(--foreground)]">{uiText("Stablecoins")}</strong>{uiText(" are cryptoassets such as USDC and USDT designed to track a currency, usually the US dollar. They can lose that peg, and their value in euros can change with exchange rates.")}</p>
        <p>{uiText("ON includes these balances in allocation charts and position breakdowns; OFF hides them from those views. It does not move money or change your holdings. Investment returns, gain attribution and imported statement figures keep their own scope.")}</p>
      </div>
    </details>
  );
}

async function Stat({ label, value, percent, note, className = "", currency }: { label: string; value: number; percent?: number | null; note?: string; className?: string; currency: string }) {
  const uiText = await textForRequest();
  return (
    <div className="min-w-0">
      <div className="text-xs text-[var(--muted)] mb-1">{uiText(label ?? "")}</div>
      <div className={`text-xl font-semibold truncate ${className}`}>
        <Money value={value} currency={currency} />
      </div>
      {percent !== undefined && <div className={`text-sm mt-1 ${className}`}>{percent === null ? uiText("Percentage unavailable") : `${percent.toFixed(2)}%`}</div>}
      {note && <p className="text-xs text-[var(--muted)] mt-1">{uiText(note)}</p>}
    </div>
  );
}

async function BreakdownCard({
  title,
  rows,
  translate = false,
  axis,
  donut = false,
  colorByRisk = false,
  currency,
}: {
  title: string;
  currency: string;
  rows: Breakdown[];
  translate?: boolean;
  /** Which vocabulary the keys come from, so a shared value is labelled right. */
  axis?: TagAxis;
  donut?: boolean;
  colorByRisk?: boolean;
}) {
  const uiText = await textForRequest();
  const label = (key: string) => key === "unset" ? uiText(key) : (translate ? tagLabel(key, axis) ?? key : key);

  return (
    <div className="card p-4">
      <div className="text-sm font-medium mb-3">{title}</div>
      {donut && <DonutChart data={rows.map((r) => ({ name: label(r.key), value: r.value }))} currency={currency} />}
      <div className="space-y-2 mt-2">
        {rows.map((r) => (
          <div key={r.key}>
            <div className="flex justify-between text-sm mb-1">
              <span style={colorByRisk ? { color: riskColor(r.key) } : undefined}>{label(r.key)}</span>
              <span className="text-[var(--muted)]">
                <Money value={r.value} currency={currency} /> · {r.percent.toFixed(1)}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
              <div
                style={{
                  width: `${r.percent}%`,
                  background: colorByRisk ? riskColor(r.key) : "var(--accent)",
                }}
                className="h-full"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

async function MoversTable({
  rows,
  positive = false,
  currency,
}: {
  currency: string;
  rows: { id: string; symbol: string; pnl: number; value: number }[];
  positive?: boolean;
}) {
  const uiText = await textForRequest();
  if (rows.length === 0) {
    return <div className="text-sm text-[var(--muted)] py-4 text-center">{uiText("None yet")}</div>;
  }
  return (
    <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table">
      <thead>
        <tr>
          <th>{uiText("Symbol")}</th>
          <th>{uiText("Value")}</th>
          {/* On paper. "Biggest gains" already reads like money made; without
              the qualifier the column beside it reads like money banked. */}
          <th>{uiText("Unrealized P&L")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              <Link href={`/investments/${r.id}`} className="hover:underline">
                <SymbolName symbol={r.symbol} short />
              </Link>
            </td>
            <td>
              <Money value={r.value} currency={currency} />
            </td>
            <td className={positive ? "text-[var(--green)]" : "text-[var(--red)]"}>
              <Money value={r.pnl} currency={currency} />
            </td>
          </tr>
        ))}
      </tbody>
    </ResponsiveTable></div>
  );
}

/** A group's figures, the same for a group and for a group inside it. */
async function GroupCells({ g, status, currency }: { g: GroupPerformance; status: PerformanceStatus; currency: string }) {
  const uiText = await textForRequest();
  return (
    <>
      <td className="text-right">{g.openCount ?? g.count}{uiText(" open / ")}{g.closedCount ?? 0}{uiText(" closed")}</td>
      <td className="text-right">
        {status === "closed" ? "N/A" : <Money value={g.value} currency={currency} />}
      </td>
      <td className="text-right">
        {status === "closed" ? "N/A" : <Money value={g.cost} currency={currency} />}
      </td>
      <td className={`text-right ${g.pnl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
        {status === "closed" ? "N/A" : <Money value={g.pnl} currency={currency} />}
      </td>
      <td className={`text-right ${g.pnl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
        {status === "closed" ? "N/A" : `${g.pnlPercent.toFixed(1)}%`}
      </td>
      <td className={`text-right ${g.realized >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
        {status === "open" ? "N/A" : <Money value={g.realized} currency={currency} />}
      </td>
    </>
  );
}

/**
 * The positions and trades a group is made of.
 *
 * Rows of the same table, not a table of their own. A nested <ResponsiveTable>
 * sizes its columns from its own content, so the detail's Value could never
 * line up under the Value it belongs to — "Weight in group" sat across two of
 * the headings above it, and reading a member against its group meant
 * measuring by eye. Sharing the table makes the alignment structural rather
 * than something to maintain.
 */
async function MemberRows({ members, currency, indent }: { members: GroupMember[]; currency: string; indent: string }) {
  const uiText = await textForRequest();
  return (
    <>
      <tr style={{ background: "var(--surface-2)" }}>
        <th className={`text-xs uppercase tracking-wide ${indent}`}>{uiText("Position")}</th>
        {/*
          Wraps rather than widening the column. The heading is longer than any
          figure beneath it, and on one line it stretched the "Positions"
          column of every row in the table to fit a label only the open group
          shows.
        */}
        <th className="text-xs uppercase tracking-wide text-right whitespace-normal">{uiText("Weight in group")}</th>
        <th className="text-xs uppercase tracking-wide text-right">{uiText("Value")}</th>
        <th className="text-xs uppercase tracking-wide text-right">{uiText("Cost")}</th>
        <th className="text-xs uppercase tracking-wide text-right">{uiText("Unrealized")}</th>
        <th className="text-xs uppercase tracking-wide text-right">{uiText("Unrealized %")}</th>
        <th className="text-xs uppercase tracking-wide text-right">{uiText("Realized")}</th>
      </tr>

      {members.map((m) => (
        <tr key={m.id ?? m.symbol} style={{ background: "var(--surface-2)" }}>
          {/* Indented, so a member is visibly subordinate to the group above
              it now that both are in one table. */}
          <td className={`max-w-64 truncate ${indent}`}><SymbolName symbol={m.symbol} short /><div className="text-xs text-[var(--muted)]"><span translate="no">{m.accountName}</span> · {m.status}{m.date ? ` · ${m.date}` : ""}</div></td>
          <td className="text-right">{m.shareOfGroup.toFixed(1)}%</td>
          <td className="text-right">
            {m.status === "closed" ? "N/A" : <Money value={m.value} currency={currency} />}
          </td>
          <td className="text-right">
            {m.status === "closed" || m.pnlKnown === false ? "N/A" : <Money value={m.cost} currency={currency} />}
          </td>
          <td className={`text-right ${m.pnl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
            {m.pnlKnown === false ? "N/A" : <Money value={m.pnl} currency={currency} />}
          </td>
          <td className={`text-right ${m.pnl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
            {m.pnlKnown === false ? "N/A" : `${m.pnlPercent.toFixed(1)}%`}
          </td>
          <td className={`text-right ${m.realized >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
            {m.status === "open" ? "N/A" : <Money value={m.realized} currency={currency} />}
          </td>
        </tr>
      ))}
    </>
  );
}
