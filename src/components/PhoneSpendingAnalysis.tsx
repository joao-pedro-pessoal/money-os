"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { isIncome, isSpending, type SpendingRow } from "@/lib/spending/analyse";
import { transactionDescription } from "@/lib/i18n/systemText";
import { Money } from "./PrivacyContext";
import PhoneIcon from "./PhoneIcon";
import { useFormat } from "./useFormat";
import { useText } from "./useText";
import { spentBy } from "@/lib/money/refund";

type Entry = SpendingRow & { id: string; categoryId: string | null; description: string | null };
type Budget = { id: string; name: string; categoryIds: string[]; spent: number; available: number; percent: number };
type Group = { name: string | null; amount: number; entries: Entry[] };

export default function PhoneSpendingAnalysis({
  rows, currency, currentMonth, previousMonth, budgets, approximate, unconverted,
}: {
  rows: Entry[];
  currency: string;
  currentMonth: string;
  previousMonth: string;
  budgets: Budget[];
  approximate: boolean;
  unconverted: string[];
}) {
  const t = useText();
  const { locale } = useFormat();
  const [month, setMonth] = useState(currentMonth);
  const [income, setIncome] = useState(false);
  const [category, setCategory] = useState<{ id: string | null; name: string | null } | null>(null);
  const picker = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLElement>(null);
  const months = [...new Set([currentMonth, previousMonth, ...rows.map(row => row.date.slice(0, 7))])].sort().reverse();
  const monthFormat = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const monthName = (key: string) => {
    const name = monthFormat.format(new Date(key + "-01T00:00:00Z"));
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  };
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });

  const grouped = new Map<string | null, Group>();
  let total = 0;
  for (const row of rows) {
    if (!row.date.startsWith(month) || !(income ? isIncome(row) : isSpending(row))) continue;
    const amount = income ? Math.abs(row.amount) : spentBy(row.amount);
    const group = grouped.get(row.categoryId) ?? { name: row.categoryName, amount: 0, entries: [] };
    group.amount += amount;
    group.entries.push(row);
    grouped.set(row.categoryId, group);
    total += amount;
  }
  const groups = [...grouped.entries()].sort(([, a], [, b]) => b.amount - a.amount);
  // Of what was spent: a category that only got money back has no share.
  const spent = groups.reduce((sum, [, group]) => sum + Math.max(0, group.amount), 0);
  const shareOf = (amount: number) => (spent ? Math.max(0, amount) / spent : 0);
  const selected = category && grouped.get(category.id);
  const categoryId = category?.id;
  const relatedBudgets = categoryId && !income && month === currentMonth
    ? budgets.filter(budget => budget.categoryIds.includes(categoryId))
    : [];
  const links = income
    ? [{ href: "/expected", label: "Coming in" }]
    : [{ href: "/budgets", label: "Budgets" }, { href: "/buckets", label: "Buckets" }, { href: "/subscriptions#subscriptions", label: "Subscriptions" }];

  return (
    <section className="phone-analysis" ref={section} onBlur={event => {
      if (picker.current?.open && event.relatedTarget && !picker.current.contains(event.relatedTarget)) picker.current.open = false;
    }} onPointerDown={event => {
      if (picker.current?.open && !picker.current.contains(event.target as Node)) picker.current.open = false;
    }}>
      <div className="phone-analysis-period-label">{t("Period")}</div>
      <details className="phone-analysis-picker" ref={picker} onKeyDown={event => {
        if (event.key === "Escape" && picker.current?.open) {
          event.stopPropagation();
          picker.current.open = false;
          trigger.current?.focus();
        }
      }}>
        <summary ref={trigger} aria-label={`${t("Period")}: ${monthName(month)}`}>
          <PhoneIcon name="calendar" size={18} />
          <span>{monthName(month)}</span>
          <PhoneIcon name="chevron" size={16} />
        </summary>
        <ul aria-label={t("Period")}>
          {months.map(option => <li key={option}>
            <button type="button" aria-pressed={month === option} onClick={() => {
              setMonth(option);
              if (picker.current) picker.current.open = false;
              trigger.current?.focus();
            }}>
              {monthName(option)}
              {month === option && <PhoneIcon name="check" size={18} />}
            </button>
          </li>)}
        </ul>
      </details>

      {category ? (
        <>
          <button type="button" className="phone-analysis-link" onClick={() => {
            setCategory(null);
            requestAnimationFrame(() => {
              const buttons = section.current?.querySelectorAll<HTMLButtonElement>("[data-category]");
              Array.from(buttons ?? []).find(button => button.dataset.category === (category.id ?? ""))?.focus();
            });
          }}>← {t("Back")}</button>
          <h2 ref={heading} tabIndex={-1}>{category.name ?? t("No category")}</h2>
          {selected && <>
            <p className="phone-analysis-total"><Money value={selected.amount} currency={currency} /></p>
            <p className="text-sm text-[var(--muted)]">{percent.format(shareOf(selected.amount))} · {t(income ? "Income" : "Expenses")}</p>
            <h3>{t("Transactions")}</h3>
            <ul className="phone-analysis-list">
              {[...selected.entries].sort((a, b) => b.date.localeCompare(a.date)).map(row => (
                <li key={row.id}>
                  <Link href={`/transactions/${row.id}/edit`} className="phone-analysis-row">
                    <span className="phone-analysis-line">
                      <strong translate="no">{transactionDescription(row.description, t) || row.merchant || row.categoryName || t(income ? "Income" : "Expense")}</strong>
                      <span>{row.amount > 0 ? "+" : "−"}<Money value={Math.abs(row.amount)} currency={currency} /></span>
                    </span>
                    <small><span translate="no">{row.accountName}</span> · {date.format(new Date(row.date))}</small>
                  </Link>
                </li>
              ))}
            </ul>
          </>}
          {!selected && <p className="text-sm text-[var(--muted)]">{t("No matching transactions.")}</p>}
          {relatedBudgets.length > 0 && <div>
            <h3>{t("Budgets")}</h3>
            <ul className="phone-analysis-list">
              {relatedBudgets.map(budget => <li key={budget.id}>
                <Link href="/budgets" className="phone-analysis-row">
                  <span className="phone-analysis-line"><strong translate="no">{budget.name}</strong><PhoneIcon name="chevron" size={16} /></span>
                  <small><Money value={budget.spent} currency={currency} /> / <Money value={budget.available} currency={currency} />{budget.available > 0 && <> · {percent.format(budget.percent / 100)}</>}</small>
                </Link>
              </li>)}
            </ul>
          </div>}
        </>
      ) : (
        <>
          <div className="phone-analysis-tabs" role="group" aria-label={t("Analytics")}>
            <button type="button" aria-pressed={!income} onClick={() => setIncome(false)}>{t("Where I spent")}</button>
            <button type="button" aria-pressed={income} onClick={() => setIncome(true)}>{t("Where it came from")}</button>
          </div>
          <div className="text-sm text-[var(--muted)]">{t(income ? "Income" : "Expenses")} · {monthName(month)}</div>
          <p className="phone-analysis-total"><Money value={total} currency={currency} /></p>
          <h2>{t("By category")}</h2>
          {groups.length ? <ul className="phone-analysis-list">
            {groups.map(([id, group]) => {
              const share = shareOf(group.amount);
              return <li key={id ?? "no-category"}>
                <button type="button" className="phone-analysis-row"
                  data-category={id ?? ""} onClick={() => {
                    setCategory({ id, name: group.name });
                    requestAnimationFrame(() => heading.current?.focus());
                  }}>
                  <span className="phone-analysis-line">
                    <strong translate={group.name ? "no" : undefined}>{group.name ?? t("No category")}</strong>
                    <span><Money value={group.amount} currency={currency} /><PhoneIcon name="chevron" size={16} /></span>
                  </span>
                  <span className="phone-analysis-share">
                    <span className="phone-analysis-track" aria-hidden="true"><span style={{ width: `${share * 100}%` }} /></span>
                    <span>{percent.format(share)}</span>
                  </span>
                </button>
              </li>;
            })}
          </ul> : <p className="text-sm text-[var(--muted)]">{income ? t("No income in {0}", { 0: monthName(month) }) : t("No spending in this slice.")}</p>}
          <ul className="phone-analysis-list phone-analysis-related">
            {links.map(link => <li key={link.href}><Link className="phone-analysis-link" href={link.href}>{t(link.label)} <PhoneIcon name="chevron" size={16} /></Link></li>)}
          </ul>
        </>
      )}
      {approximate && <p className="text-xs text-[var(--muted)] mt-3">{t("Amounts in another currency were converted at today's rate, so figures from earlier months are approximate.")}</p>}
      {unconverted.length > 0 && <p role="status" className="text-xs text-[var(--amber)] mt-3">{t("No exchange rate for ")}{unconverted.join(", ")}{t(". Those transactions are left out of every figure here rather than counted as ")}{currency}.</p>}
    </section>
  );
}
