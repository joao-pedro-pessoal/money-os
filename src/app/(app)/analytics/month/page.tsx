import Link from "next/link";
import { currentLanguage } from "@/actions/language";
import { textForRequest } from "@/actions/pageLanguage";
import { loadMonthClose } from "@/actions/reports";
import { currentUserId } from "@/actions/session";
import MonthSeenButton from "@/components/MonthSeenButton";
import PhoneIcon from "@/components/PhoneIcon";
import { Money } from "@/components/PrivacyContext";
import { localMonth } from "@/lib/calendar/localDay";
import { isMonth, shiftMonth } from "@/lib/calendar/monthGrid";
import { localeOf } from "@/lib/i18n/languages";
import { categoryIcon } from "@/lib/ui/phoneIcons";

const SHOWN = 5;

/** A finished month in one screen: what stayed, what changed, and nothing to decide. */
export default async function MonthClosePage({ searchParams }: { searchParams: Promise<{ at?: string }> }) {
  const [{ at }, uiText, language, userId] = await Promise.all([searchParams, textForRequest(), currentLanguage(), currentUserId()]);
  const last = shiftMonth(localMonth(), -1);
  // Only a month that is over: one still going has its own report.
  const key = isMonth(at) && at < last ? at : last;
  const { month, previous, changes, spentChange, currency, unconverted } = await loadMonthClose(key);
  const name = (of: string, withYear = false) => new Date(`${of}-15T12:00:00Z`).toLocaleDateString(localeOf(language), { month: "long", timeZone: "UTC", ...(withYear ? { year: "numeric" } : {}) });
  const { totals } = month;
  const before = name(previous.key);

  return (
    <div className="ph-route month-close">
      <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="report" /></span><span className="inline-block first-letter:uppercase">{uiText("{0}, closed", { "0": name(key, key.slice(0, 4) !== last.slice(0, 4)) })}</span></h1>
      {totals.transactions === 0 ? <p className="ph-card ph-sub">{uiText("Nothing was recorded in this month.")}</p> : <>
        <section className="ph-hero" aria-labelledby="kept">
          <h2 id="kept">{uiText(totals.net >= 0 ? "Stayed with you" : "More went out than came in")}</h2>
          <p className="ph-hero-total"><Money value={Math.abs(totals.net)} currency={currency} /></p>
          <p>{uiText("Came in")}: <Money value={totals.income} currency={currency} /> · {uiText("Went out")}: <Money value={totals.spent} currency={currency} /></p>
        </section>
        {spentChange === null ? <p className="ph-card ph-sub">{uiText("There is no month before this one to compare with.")}</p> : <>
          {changes.length > 0 && <section className="ph-card" aria-labelledby="changed">
            <h2 id="changed" className="ph-h2">{uiText("What changed since {0}", { "0": before })}</h2>
            <ul className="ph-rows ph-rows-divided">
              {changes.slice(0, SHOWN).map(line => <li key={line.name} className="ph-row">
                <span className="ph-icon-box"><PhoneIcon name={categoryIcon(line.name)} size={18} /></span>
                <span className="ph-row-text">
                  <span className="ph-row-title" translate="no">{line.name === "Uncategorised" ? uiText("No category") : line.name}</span>
                  <span className="ph-row-sub"><Money value={line.now} currency={currency} />, {uiText("before")} <Money value={line.before} currency={currency} /></span>
                </span>
                <span className={`ph-amount ${line.change > 0 ? "ph-over-text" : "ph-in"}`}>{line.change > 0 ? "+" : "−"}<Money value={Math.abs(line.change)} currency={currency} /></span>
              </li>)}
            </ul>
          </section>}
          <p className="ph-card month-close-total">
            {spentChange === 0 ? uiText("In all, you spent the same as in {0}.", { "0": before })
              // One sentence for the translators, with the amount put where they left its place.
              : uiText(spentChange < 0 ? "In all, you spent {1} less than in {0}." : "In all, you spent {1} more than in {0}.", { "0": before, "1": "|" }).split("|")
                .map((part, i) => <span key={i}>{i > 0 && <strong><Money value={Math.abs(spentChange)} currency={currency} /></strong>}{part}</span>)}
          </p>
        </>}
      </>}
      {unconverted.length > 0 && <p className="text-xs text-[var(--amber)]">{uiText("Left out, no exchange rate: {0}.", { "0": unconverted.join(", ") })}</p>}
      <MonthSeenButton userId={userId ?? ""} month={key} />
      <Link href={`/analytics/report?period=month&at=${key}`} className="ph-link justify-center">{uiText("See the full report")}</Link>
    </div>
  );
}
