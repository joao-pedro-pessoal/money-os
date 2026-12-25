import Link from "next/link";
import type { ReactNode } from "react";
import BudgetPace, { type PacedBudget } from "./BudgetPace";
import DayGreeting from "./DayGreeting";
import Fill from "./Fill";
import Meter from "./Meter";
import { Money } from "./PrivacyContext";
import { budgetTone } from "./ProgressBars";
import StillToSpend from "./StillToSpend";
import TryQuickEntry from "./TryQuickEntry";
import { dayKey, monthBudgetLine, sparkPath, type BudgetLike } from "@/lib/ui/phoneSummary";
import { transactionDescription, transactionTypeLabel } from "@/lib/i18n/systemText";
import type { TextTranslator } from "@/lib/i18n/text";
import type { PhoneTransaction } from "./PhoneTransactionRow";

/**
 * The home screen on a computer, for both editions (docs/DESIGN.md): what you
 * have and what was last recorded on the left; what you can still spend, what
 * needs a look and what you are saving for on the right.
 *
 * Like `PhoneHome`, it adds nothing up: every figure arrives from the page,
 * already in `currency`, and the budgets' line comes from `monthBudgetLine`.
 */
export default function ComputerHome({ t, locale, currency, worth, monthNet, series, figures, worthNote, recent, recentCurrency, recentNote, budgets, incomplete, goals, nextCharge, late, canSend, hasAccounts, headExtra, notices, aside, children }: {
  t: TextTranslator;
  locale: string;
  currency: string;
  worth: number;
  /** Income minus expenses this month; null when nothing moved. */
  monthNet: number | null;
  series: { netWorth: number }[];
  figures: { id: string; label: string; value: number; href: string }[];
  /** What the total leaves out or cannot promise. */
  worthNote?: ReactNode;
  recent: PhoneTransaction[];
  recentCurrency: string;
  recentNote?: ReactNode;
  budgets: (PacedBudget & BudgetLike & { id: string; name: string })[];
  /** Budget spending with no exchange rate, so its figures are too low. */
  incomplete: boolean;
  goals: { id: string; name: string; total: number; target: number | null }[];
  nextCharge: { name: string; on: Date; amount: number; currency: string } | null;
  /** Money expected that is past its day. */
  late: { id: string; name: string; remaining: number; currency: string; next: Date | null }[];
  canSend: boolean;
  hasAccounts: boolean;
  headExtra?: ReactNode;
  notices?: ReactNode;
  /** One more card for the right column. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const day = (date: Date) => date.toLocaleDateString(locale, { day: "numeric", month: "long" });
  const when = (date: Date) => dayKey(date) === dayKey(today) ? t("Today") : dayKey(date) === dayKey(yesterday) ? t("Yesterday") : day(date);
  const money = (value: number, unit = currency) => <Money value={value} currency={unit} />;
  const line = monthBudgetLine(budgets, today);
  const spark = sparkPath(series.slice(-24).map(point => point.netWorth), 240, 64);
  // Past its limit first, then by how full.
  const pressing = budgets.filter(budget => budgetTone(budget) !== "good").sort((a, b) => b.percent - a.percent).slice(0, 3);
  const goalBars = goals.slice(0, 4);

  return (
    <div className="computer-home">
      <div className="page-head">
        <DayGreeting />
        <div className="page-head-actions">
          {headExtra}
          <Link href="/import" className="btn-secondary">{t("Import statement")}</Link>
          {canSend && <TryQuickEntry kind="transfer" label="Send money" className="btn-secondary" />}
          <TryQuickEntry kind="expense" label="Add entry" className="btn btn-plus" />
        </div>
      </div>
      {notices}

      <div className="home-columns">
        <div>
          <section className="ph-hero home-hero" aria-labelledby="home-worth">
            <div className="ph-hero-top">
              <h2 id="home-worth">{t("Net worth")}</h2>
              <Link href="/accounts">{t("See accounts")}</Link>
            </div>
            <div className="ph-hero-main">
              <div className="ph-hero-figures">
                <span className="ph-hero-total">{money(worth)}</span>
                {monthNet !== null && <span className="home-hero-month"><bdi dir="ltr">{monthNet >= 0 ? "+" : "−"}{money(Math.abs(monthNet))}</bdi>{t(" this month")}</span>}
              </div>
              {spark && <svg aria-hidden="true" className="ph-hero-spark" viewBox="0 0 240 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={spark} /></svg>}
            </div>
            {figures.length > 0 && <div className="home-hero-split">
              {figures.map(figure => <Link key={figure.id} href={figure.href}><small>{t(figure.label)}</small><strong>{money(figure.value)}</strong></Link>)}
            </div>}
            {worthNote && <div className="home-hero-note">{worthNote}</div>}
          </section>

          <section className="card home-card" aria-labelledby="home-recent">
            <div className="home-card-head">
              <h2 id="home-recent">{t("Latest entries")}</h2>
              <Link href="/transactions">{t("See all")}</Link>
            </div>
            {recentNote}
            {recent.length === 0
              ? <p className="home-empty">{t(hasAccounts ? "Nothing recorded yet. The + button records your first one." : "Add an account first, then record what comes in and goes out.")}</p>
              : <ul className="home-rows">{recent.map(row => {
                const where = [row.categoryName, row.accountName].filter(Boolean).join(" · ");
                return <li key={row.id}>
                  <Link href={row.type === "transfer" ? "/transactions" : `/transactions/${row.id}/edit`}>
                    <span className="home-row-text">
                      <span translate="no">{transactionDescription(row.description, t) || row.merchant || row.categoryName || transactionTypeLabel(row.type, t)}</span>
                      <small><span translate="no">{where}</span>{where && " · "}{when(new Date(row.date))}</small>
                    </span>
                    <strong className={row.type !== "transfer" && row.amount >= 0 ? "text-[var(--green)]" : undefined}><bdi dir="ltr">{row.amount < 0 ? "−" : "+"}{money(Math.abs(row.amount), recentCurrency)}</bdi></strong>
                  </Link>
                </li>;
              })}</ul>}
          </section>
        </div>

        <div>
          <section className="card home-card" aria-labelledby="home-month">
            <div className="home-card-head">
              <h2 id="home-month">{t("Until the end of the month")}</h2>
              <Link href="/budgets">{t("Budgets")}</Link>
            </div>
            {line ? <StillToSpend line={line} currency={currency} t={t} incomplete={incomplete} />
              : <p className="home-empty">{t("Set a monthly budget to see how much you can still spend.")} <Link href="/budgets?form=budget" className="text-[var(--accent-text)]">{t("New budget")}</Link></p>}
          </section>

          {aside}

          <section className="card home-card" aria-labelledby="home-attention">
            <div className="home-card-head"><h2 id="home-attention">{t("Worth a look")}</h2></div>
            {pressing.length + late.length === 0 && !nextCharge ? <p className="home-empty">{t("Nothing needs you right now.")}</p> : <ul className="home-rows">
              {pressing.map(budget => <li key={budget.id}><Link href="/budgets">
                <span className="home-row-text"><span translate="no">{budget.name}</span><small><BudgetPace budget={budget} currency={currency} t={t} /></small></span>
                {budget.remaining >= 0 && <strong><Fill text={t("{0} left")} values={[money(budget.remaining)]} /></strong>}
              </Link></li>)}
              {late.map(row => <li key={row.id}><Link href="/expected">
                <span className="home-row-text"><span translate="no">{row.name}</span>{row.next && <small className="text-[var(--amber)]">{t("Late since {0}", { 0: day(row.next) })}</small>}</span>
                <strong>{money(row.remaining, row.currency)}</strong>
              </Link></li>)}
              {nextCharge && <li><Link href="/subscriptions">
                <span className="home-row-text"><span translate="no">{nextCharge.name}</span><small>{t("next charge, {0}", { 0: day(nextCharge.on) })}</small></span>
                <strong>{money(nextCharge.amount, nextCharge.currency)}</strong>
              </Link></li>}
            </ul>}
          </section>

          <section className="card home-card" aria-labelledby="home-goals">
            <div className="home-card-head">
              <h2 id="home-goals">{t("Buckets")}</h2>
              <Link href="/buckets">{t("See all")}</Link>
            </div>
            {goalBars.length === 0 ? <p className="home-empty"><Link href="/buckets" className="text-[var(--accent-text)]">{t("Create bucket")}</Link></p>
              : <ul className="home-goals">{goalBars.map(goal => {
                const left = goal.target === null ? null : Math.round((goal.target - goal.total) * 100) / 100;
                return <li key={goal.id}><Link href={`/buckets/${goal.id}`}>
                  <span><span translate="no">{goal.name}</span><small>{left === null ? money(goal.total) : left <= 0 ? t("Goal reached") : <Fill text={t("{0} to go")} values={[money(left)]} />}</small></span>
                  {goal.target !== null && goal.target > 0 && <Meter thin percent={(goal.total / goal.target) * 100} tone={left !== null && left <= 0 ? "good" : undefined} />}
                </Link></li>;
              })}</ul>}
          </section>
        </div>
      </div>

      {children}
    </div>
  );
}
