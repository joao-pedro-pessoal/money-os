import { currentInvestments } from "@/actions/releaseEdition";
import { textForRequest } from "@/actions/pageLanguage";
import { getSpendingAnalysis } from "@/actions/spending";
import PageTabs from "@/components/PageTabs";
import { analyticsTabs } from "@/lib/navigation";
import SpendingAnalysis from "@/components/SpendingAnalysis";
import PhoneSpendingAnalysis from "@/components/PhoneSpendingAnalysis";
import MobileFold from "@/components/MobileFold";
import { listBudgets } from "@/actions/budgets";
import { localMonth } from "@/lib/calendar/localDay";

/**
 * Where the money goes.
 *
 * The counterpart to the investment analysis: same idea, other half of the app.
 * Everything is computed from recorded transactions and nothing is estimated —
 * which is why the empty state points at the importer rather than showing a
 * demo.
 */
export default async function SpendingPage() {
  const [investmentsEnabled, uiText, data, budgets] = await Promise.all([
    currentInvestments(), textForRequest(), getSpendingAnalysis(), listBudgets(),
  ]);
  const today = new Date();
  const currentMonth = localMonth(today);
  const previousMonth = localMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const monthlyBudgets = budgets.items
    .filter(budget => budget.period === "monthly" && budget.unconverted === 0)
    .map(({ id, name, categoryIds, spent, available, percent }) => ({ id, name, categoryIds, spent, available, percent }));

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">{uiText("Analytics")}</h1>
      <PageTabs tabs={analyticsTabs(investmentsEnabled)} />
      <p className="desktop-only text-xs text-[var(--muted)]">{uiText("Every figure here comes from transactions you recorded. Transfers between your own accounts are never counted as spending — moving money is not losing it.")}</p>

      <div className="phone-only">
        <PhoneSpendingAnalysis rows={data.rows} currency={data.baseCurrency}
          currentMonth={currentMonth} previousMonth={previousMonth} budgets={monthlyBudgets}
          approximate={data.approximate} unconverted={data.unconverted} />
      </div>

      <MobileFold title="Details" persistKey="spending-analysis-details">
      <SpendingAnalysis
        rows={data.rows}
        options={data.options}
        currency={data.baseCurrency}
        unconverted={data.unconverted}
        approximate={data.approximate}
      />
      </MobileFold>
    </div>
  );
}
