import type { ReactNode } from "react";
import Fill from "./Fill";
import Meter from "./Meter";
import { Money } from "./PrivacyContext";
import type { monthBudgetLine } from "@/lib/ui/phoneSummary";
import type { TextTranslator } from "@/lib/i18n/text";

type Line = NonNullable<ReturnType<typeof monthBudgetLine>>;

/**
 * "You can still spend X": the month's budgets in one figure, the same on the
 * home screen and on Budgets. Everything comes from `monthBudgetLine`.
 */
export default function StillToSpend({ line, currency, t, wide = false, incomplete = false, others = false }: {
  line: Line; currency: string; t: TextTranslator;
  /** Room for the daily figure beside the total, and for what the mark means. */
  wide?: boolean;
  /** Some spending has no exchange rate, so the figure may be too high. */
  incomplete?: boolean;
  /** There are budgets on another period, which this figure leaves out. */
  others?: boolean;
}) {
  const money = (value: number) => <Money value={value} currency={currency} />;
  const daily: ReactNode = line.left <= 0 ? t("This month's budgets are used up.")
    : line.daysLeft === 1 ? t("until the end of today")
    : <Fill text={t(wide ? "about {0} a day, for {1} days" : "in the next {1} days, about {0} a day")} values={[money(line.perDay), line.daysLeft]} />;
  return (
    <div className="still-to-spend" data-wide={wide || undefined}>
      <div className="still-to-spend-head">
        <div>
          <p>{t("You can still spend")}</p>
          <strong>{money(line.left)}</strong>
        </div>
        <p>{daily}</p>
      </div>
      <Meter percent={line.percent} tone={line.over ? "over" : undefined} mark={line.pace} />
      <p className="still-to-spend-note">
        {wide
          ? <><Fill text={t("{0} spent of {1}.")} values={[money(line.spent), money(line.available)]} />{" "}{t("The mark shows where you would be spending the same every day.")}</>
          : <><span><Fill text={t("{0} of {1}")} values={[money(line.spent), money(line.available)]} /></span><span>{t("the mark is today")}</span></>}
      </p>
      {others && <p className="still-to-spend-note">{t("Only monthly budgets are in this figure.")}</p>}
      {incomplete && <p role="status" className="text-xs text-[var(--amber)] mt-2">{t("Incomplete total — missing exchange rates.")}</p>}
    </div>
  );
}
