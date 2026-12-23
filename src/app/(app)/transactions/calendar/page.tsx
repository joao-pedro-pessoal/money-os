import Link from "next/link";
import { currentLanguage } from "@/actions/language";
import { getMonthCalendar } from "@/actions/monthCalendar";
import { textForRequest } from "@/actions/pageLanguage";
import DayAmount from "@/components/DayAmount";
import FilterLink from "@/components/FilterLink";
import PhoneIcon from "@/components/PhoneIcon";
import PhoneTransactionRow from "@/components/PhoneTransactionRow";
import { Money } from "@/components/PrivacyContext";
import { localMonth } from "@/lib/calendar/localDay";
import { isMonth, monthGrid, shiftMonth } from "@/lib/calendar/monthGrid";
import { localeOf } from "@/lib/i18n/languages";

/** What went out on each day of a month, and what is due to. */
export default async function TransactionCalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; day?: string }> }) {
  const [asked, uiText, language] = await Promise.all([searchParams, textForRequest(), currentLanguage()]);
  const month = isMonth(asked.month) ? asked.month : localMonth();
  const { days, planned, today, currency, unconverted } = await getMonthCalendar(month);
  const weeks = monthGrid(month);
  const inMonth = weeks.flat().filter(day => day !== null);
  const chosen = inMonth.find(day => day === asked.day) ?? inMonth.find(day => day === today)
    // Another month opens on its last day with something on it.
    ?? inMonth.filter(day => days.has(day)).at(-1) ?? inMonth[0];
  const locale = localeOf(language);
  const write = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { ...options, timeZone: "UTC" });
  const href = (to: { month?: string; day?: string }) => `/transactions/calendar?${new URLSearchParams({ month: to.month ?? month, ...(to.day ? { day: to.day } : {}) })}`;
  const shown = days.get(chosen);
  const due = planned.filter(payment => payment.day === chosen);

  return (
    <div className="ph-route calendar-page">
      <div className="calendar-head">
        <h1 className="text-lg font-semibold ph-route-title"><span className="inline-block first-letter:uppercase">{write(`${month}-15`, { month: "long", year: "numeric" })}</span></h1>
        <nav aria-label={uiText("Month")}>
          <FilterLink href={href({ month: shiftMonth(month, -1) })} className="ph-quiet-button" aria-label={uiText("Previous month")}><span className="calendar-back"><PhoneIcon name="chevron" size={18} /></span></FilterLink>
          <FilterLink href={href({ month: shiftMonth(month, 1) })} className="ph-quiet-button" aria-label={uiText("Following month")}><span className="calendar-next"><PhoneIcon name="chevron" size={18} /></span></FilterLink>
        </nav>
      </div>
      <div className="calendar-columns">
        <div className="ph-card calendar-card">
          <table className="calendar-grid">
            <caption className="sr-only">{uiText("What went out each day, in {0}", { "0": currency })}</caption>
            <thead><tr>
              {/* Any week that starts on a Monday names the days. */}
              {[1, 2, 3, 4, 5, 6, 7].map(n => <th key={n} scope="col"><abbr title={write(`2024-01-0${n}`, { weekday: "long" })}>{write(`2024-01-0${n}`, { weekday: "narrow" })}</abbr></th>)}
            </tr></thead>
            <tbody>
              {weeks.map((week, i) => <tr key={i}>{week.map((day, j) => {
                if (!day) return <td key={j} />;
                const spent = days.get(day)?.spent ?? 0;
                const upcoming = planned.some(payment => payment.day === day);
                return <td key={j}>
                  <FilterLink href={href({ day })} className="calendar-day" aria-current={day === chosen ? "date" : undefined} data-today={day === today || undefined}>
                    <span aria-hidden="true">{Number(day.slice(8))}</span>
                    <span className="sr-only">{write(day, { day: "numeric", month: "long" })}</span>
                    <small>{spent > 0 && <DayAmount value={spent} />}{upcoming && <i><span className="sr-only">{uiText("Planned payment")}</span></i>}</small>
                  </FilterLink>
                </td>;
              })}</tr>)}
            </tbody>
          </table>
        </div>
        <div className="calendar-side">
          <section className="ph-card" aria-labelledby="calendar-chosen">
            <div className="ph-section-head">
              <h2 id="calendar-chosen" className="ph-h2 inline-block first-letter:uppercase">{write(chosen, { weekday: "long", day: "numeric" })}</h2>
              {shown && shown.spent > 0 && <strong className="ph-amount">−<Money value={shown.spent} currency={currency} /></strong>}
            </div>
            {!shown && due.length === 0 && <p className="ph-sub">{uiText("Nothing on this day.")}</p>}
            <ul className="ph-rows">
              {shown?.rows.map(row => <PhoneTransactionRow key={row.id} row={{ ...row, currency }} uiText={uiText} currency={currency} />)}
              {due.map(payment => <li key={payment.id}><Link href="/subscriptions" className="ph-row">
                <span className="ph-icon-box"><PhoneIcon name="repeat" size={18} /></span>
                <span className="ph-row-text"><span className="ph-row-title" translate="no">{payment.name}</span><span className="ph-row-sub">{uiText("Planned payment")}</span></span>
                <span className="ph-amount ph-muted">−<Money value={payment.amount} currency={payment.currency} /></span>
              </Link></li>)}
            </ul>
          </section>
          <p className="ph-sub calendar-legend"><span>{uiText("What went out each day, in {0}", { "0": currency })}</span><span><i aria-hidden="true" /> {uiText("Planned payment")}</span></p>
          {unconverted.length > 0 && <p className="text-xs text-[var(--amber)]">{uiText("Left out, no exchange rate: {0}.", { "0": unconverted.join(", ") })}</p>}
        </div>
      </div>
      <Link href="/transactions" className="ph-link">{uiText("See as a list")}</Link>
    </div>
  );
}
