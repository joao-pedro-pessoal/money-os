import Fill from "./Fill";
import { Money } from "./PrivacyContext";
import { budgetTone } from "./ProgressBars";
import type { TextTranslator } from "@/lib/i18n/text";

export type PacedBudget = { period: string; status: string; pacingOver: boolean; spent: number; available: number; remaining: number; percent: number; progress: number };

/** One sentence on how a budget is going. The colour repeats it; it never says it alone. */
export default function BudgetPace({ budget, offset = 0, currency, t }: { budget: PacedBudget; offset?: number; currency: string; t: TextTranslator }) {
  const tone = budgetTone(budget);
  const gone = Math.round(budget.progress * 100);
  return <span className={tone === "over" ? "text-[var(--red)]" : tone === "close" ? "text-[var(--amber)]" : "text-[var(--muted)]"}>
    {tone === "over" ? <Fill text={t("Over the limit by {0}")} values={[<Money key="over" value={Math.abs(budget.remaining)} currency={currency} />]} />
      : budget.pacingOver ? t(budget.period === "monthly" ? "Faster than the month: {0}% spent and the month is at {1}%" : "Faster than the period: {0}% spent and the period is at {1}%", { 0: budget.percent, 1: gone })
      : tone === "close" ? t("Close to the limit: {0}% spent", { 0: budget.percent })
      : offset > 0 ? t("Not started yet")
      : t(offset === 0 ? "On pace" : "Within the limit")}
  </span>;
}
