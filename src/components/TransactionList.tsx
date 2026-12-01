"use client";

import { transactionDescription, transactionTypeLabel } from "@/lib/i18n/systemText";
import { useLanguage } from "@/components/LanguageContext";
import { localeOf } from "@/lib/i18n/languages";
import { useText } from "@/components/useText";
import ResponsiveTable from "@/components/ResponsiveTable";


import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { searchTransactionHistory } from "@/actions/transactions";
import Link from "next/link";
import {
  applyTransactionFilters,
  transactionFilterOptions,
  hasActiveTransactionFilters,
  transactionTotals,
  directionOf,
  NO_TRANSACTION_FILTERS,
  parseTransactionFilters,
  type TransactionFilters,
  type TransactionRow,
} from "@/lib/money/transactionFilter";
import { Money } from "@/components/PrivacyContext";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import MultiSelect from "@/components/MultiSelect";
import SavedFilters from "@/components/SavedFilters";
import PhoneTransactionRow from "@/components/PhoneTransactionRow";
import PhoneIcon from "@/components/PhoneIcon";
import TransactionBatchEdit, { type BatchAccount, type BatchCategory } from "@/components/TransactionBatchEdit";
import { NONE } from "@/lib/filters/multi";
import { localDay } from "@/lib/calendar/localDay";
import { dayKey } from "@/lib/ui/phoneSummary";

/**
 * The transaction list, over whatever slice is chosen.
 *
 * The filters narrow **one** array and the totals recompute from it, so there
 * is never a figure describing the year sitting above a table describing one
 * month. Same rule as `TradeHistory` and `SpendingAnalysis`.
 *
 * Colour carries the direction, and only the direction. It is `--green` and
 * `--red` from the theme, so the monochrome mode turns it off along with
 * everything else — which is why the sign stays on the number rather than
 * being replaced by the colour.
 */
export default function TransactionList({
  rows: recentRows,
  currency: recentCurrency,
  approximate: recentApproximate,
  unconverted: recentUnconverted,
  deleteAction,
  initialDirection,
  batchAccounts = [],
  batchCategories = [],
}: {
  rows: TransactionRow[];
  /** What the converted amounts are in. */
  currency: string;
  approximate: boolean;
  unconverted: { amount: number; currency: string }[];
  deleteAction: (formData: FormData) => Promise<void>;
  /** Arriving from a figure that is only one direction, such as the dashboard's income. */
  initialDirection?: "in" | "out" | null;
  batchAccounts?: BatchAccount[];
  batchCategories?: BatchCategory[];
}) {
  const uiText = useText();
  const { language } = useLanguage();
  const [filters, setFilters] = useState<TransactionFilters>({ ...NO_TRANSACTION_FILTERS, direction: initialDirection ?? null });
  const query = filters.search.trim().slice(0, 200);
  const history = useTransactionHistory(query, recentRows);
  const rows = query ? history.page?.rows ?? EMPTY_ROWS : recentRows;
  const currency = history.page?.baseCurrency ?? recentCurrency;
  const approximate = query ? history.page?.approximate ?? false : recentApproximate;
  const unconverted = query ? history.page?.unconverted ?? [] : recentUnconverted;
  const appliedFilters = useMemo(() => query ? { ...filters, search: "" } : filters, [query, filters]);

  const [openFilter, setOpenFilter] = useState<"period" | "accounts" | "categories" | "more" | null>(null);
  const [draft, setDraft] = useState(filters);
  const filterId = useId();
  const detailsId = useId();
  const detailsDialog = useRef<HTMLDialogElement>(null);
  const [selectedRow, setSelectedRow] = useState<TransactionRow | null>(null);
  const filterTrigger = useRef<HTMLButtonElement | null>(null);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSaved, setBatchSaved] = useState(false);

  function toggleSelection(id: string) {
    setSelection(previous => {
      if (!previous) return previous;
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function closeFilter(restoreFocus = false) {
    setOpenFilter(null);
    if (restoreFocus) filterTrigger.current?.focus();
  }

  const now = new Date();
  const periods = [
    { label: "All time", from: null, to: null },
    { label: "This month", from: localDay(new Date(now.getFullYear(), now.getMonth(), 1)), to: localDay(new Date(now.getFullYear(), now.getMonth() + 1, 0)) },
    { label: "Last month", from: localDay(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: localDay(new Date(now.getFullYear(), now.getMonth(), 0)) },
  ];
  const periodLabel = periods.find(period => period.from === filters.from && period.to === filters.to)?.label;
  const draftCount = openFilter ? applyTransactionFilters(rows, query ? { ...draft, search: "" } : draft).length : 0;

  const filtered = useMemo(() => applyTransactionFilters(rows, appliedFilters), [rows, appliedFilters]);
  const totals = useMemo(() => transactionTotals(filtered), [filtered]);
  const selected = selection ? filtered.filter(row => selection.has(row.id)) : [];
  const options = useMemo(() => transactionFilterOptions(rows === recentRows ? rows : [...recentRows, ...rows]), [recentRows, rows]);

  /** The phone lists by day (F30), newest first, each day with what it came to. */
  const days = useMemo(() => {
    const locale = localeOf(language);
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const groups: { key: string; label: string; net: number; rows: TransactionRow[] }[] = [];
    for (const row of filtered) {
      const date = new Date(row.date);
      const key = dayKey(date);
      let group = groups.find(g => g.key === key);
      if (!group) {
        const label = key === dayKey(today) ? uiText("Today") : key === dayKey(yesterday) ? uiText("Yesterday")
          : date.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "short", ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
        group = { key, label, net: 0, rows: [] };
        groups.push(group);
      }
      group.rows.push(row);
      if (row.type !== "transfer") group.net = Math.round((group.net + row.amount) * 100) / 100;
    }
    return groups;
  }, [filtered, language, uiText]);

  const active = hasActiveTransactionFilters(filters);
  const hidden = rows.length - filtered.length;

  const set = <K extends keyof TransactionFilters>(key: K, value: TransactionFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  /** "" is the empty option and means no filter, not a value of "". */
  const pick = (value: string) => (value === "" ? null : value);
  /** A size typed in: blank or not a number is no bound. */
  const amountOf = (value: string) => {
    const n = Number(value.replace(",", "."));
    return value.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n;
  };

  return (
    <div className="space-y-4">
      <div className="cash-flow-list card p-4">
        <div className="cash-flow-list-heading flex items-baseline justify-between gap-3 flex-wrap mb-3">
          <div>
            <h2 className="text-sm font-medium"><span className="cash-flow-phone-only">{uiText(query ? "Search results" : "Recent activity")}</span><span className="cash-flow-desktop-only">{uiText("Transactions")}</span></h2>
            <p className="cash-flow-phone-only text-xs text-[var(--muted)] mt-1" role="status">{uiText("Showing ")}{filtered.length}{uiText(" of ")}{rows.length}{uiText(" loaded transactions")}</p>
          </div>
          {(filtered.length > 0 || selection) && (
            <button type="button" className="btn min-h-11" aria-pressed={selection !== null} onClick={() => {
              setBatchSaved(false);
              setSelection(selection ? null : new Set());
            }}>{uiText(selection ? "Cancel selection" : "Select movements")}</button>
          )}
          {active && (
            <button
              onClick={() => setFilters(NO_TRANSACTION_FILTERS)}
              className="text-xs text-[var(--accent)]"
            >
              <span className="cash-flow-phone-only">{uiText("Clear filters")}</span>
              <span className="cash-flow-desktop-only">{query ? uiText("Clear filters") : <>{uiText("Clear (")}{uiText(hidden === 1 ? "{count} row" : "{count} rows", { count: hidden })}{uiText(" hidden)")}</>}</span>
            </button>
          )}
        </div>
        {batchSaved && <p role="status" className="movement-batch-feedback text-sm text-[var(--green)] mb-3">{uiText("Record saved.")}</p>}

        {/*
          In and out kept apart, never netted into one figure. A month with
          3 000 in and 2 900 out is not the same as one with 100 in and nothing
          out, and a single number renders them identically.
        */}
        <div className="transaction-totals grid grid-cols-1 sm:grid-cols-3 gap-3 my-3">
          <div>
            <div className="text-[10px] text-[var(--muted)]"><span className="cash-flow-phone-only">{uiText("Money in")}</span><span className="cash-flow-desktop-only">{uiText("In")}</span></div>
            <div className="text-sm font-semibold text-[var(--green)]">
              <Money value={totals.inflow} currency={currency} />
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--muted)]"><span className="cash-flow-phone-only">{uiText("Money out")}</span><span className="cash-flow-desktop-only">{uiText("Out")}</span></div>
            <div className="text-sm font-semibold text-[var(--red)]">
              <Money value={totals.outflow} currency={currency} />
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--muted)]">
              <span className="cash-flow-phone-only">{uiText("Net change")}</span><span className="cash-flow-desktop-only">{uiText("Net")}{active && uiText(" — over what is shown")}</span>
            </div>
            <div
              className={`text-sm font-semibold ${
                totals.net >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"
              }`}
            >
              <Money value={totals.net} currency={currency} />
            </div>
          </div>
        </div>
        <p className="cash-flow-phone-only text-xs text-[var(--muted)] mb-3">{uiText("Totals for the transactions shown. Up to 200 recent transactions are loaded.")}</p>

        <div className="cash-flow-phone-only phone-movement-controls">
          <input type="search" aria-label={uiText("Search transactions")} className="input" placeholder={uiText("Search description or merchant…")} maxLength={200} value={filters.search} onChange={(event) => set("search", event.target.value)} />
          <div className="phone-movement-filters" onKeyDown={(event) => {
            if (event.key === "Escape" && openFilter) {
              event.stopPropagation();
              closeFilter(true);
            }
          }} onBlur={(event) => {
            if (openFilter !== "more" && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeFilter();
          }}>
            {([
              { key: "period", label: "Period", selected: !!(filters.from || filters.to), value: uiText(periodLabel ?? "Period"), clear: () => setFilters(current => ({ ...current, from: null, to: null })) },
              { key: "accounts", label: "Account", selected: filters.accounts.length > 0, value: filters.accounts.join(", "), clear: () => set("accounts", []) },
              { key: "categories", label: "Category", selected: filters.categories.length > 0, value: filters.categories.map(value => value === NONE ? uiText("No category") : value).join(", "), clear: () => set("categories", []) },
              { key: "more", label: "Filters", selected: filters.types.length > 0 || filters.minAmount !== null || filters.maxAmount !== null || filters.direction !== null, value: "", clear: undefined },
            ] as const).map(({ key, label, selected, value, clear }) => (
              <div key={key} className="phone-filter-chip" data-selected={selected}>
                <button type="button" aria-label={key === "more" ? uiText(label) : undefined}
                  aria-expanded={openFilter === key} aria-controls={openFilter === key ? filterId : undefined}
                  onClick={(event) => {
                    if (openFilter === key) {
                      closeFilter();
                      return;
                    }
                    filterTrigger.current = event.currentTarget;
                    setDraft(filters);
                    setOpenFilter(key);
                  }}>
                  {key === "more" ? <PhoneIcon name="sliders" /> : <span>{selected ? value : uiText(label)}</span>}
                </button>
                {selected && clear && <button type="button" onClick={() => { clear(); closeFilter(); }} aria-label={`${uiText("Clear")}: ${uiText(label)}`}>×</button>}
                {openFilter === key && key !== "more" && (
                  <section id={filterId} className="phone-filter-panel" aria-label={uiText(label)}>
                    <h2>{uiText(label)}</h2>
                    {key === "period" ? <>
                      {periods.map(period => (
                        <button type="button" className="phone-filter-choice" key={period.label}
                          aria-pressed={draft.from === period.from && draft.to === period.to}
                          onClick={() => setDraft({ ...draft, from: period.from, to: period.to })}>{uiText(period.label)}</button>
                      ))}
                      <div className="phone-filter-dates">
                        {(["from", "to"] as const).map(bound => (
                          <label key={bound}>{uiText(bound === "from" ? "From date" : "To date")}
                            <input className="input" type="date" value={draft[bound] ?? ""} onChange={event => setDraft({ ...draft, [bound]: event.target.value || null })} />
                          </label>
                        ))}
                      </div>
                    </> : (
                      <div className="phone-filter-choices">
                        {[...options[key], ...(key === "categories" ? [NONE] : [])].map(value => (
                          <label key={value} className="phone-filter-choice">
                            <span>{value === NONE ? uiText("No category") : value}</span>
                            <input type="checkbox" checked={draft[key].includes(value)} onChange={event => setDraft({
                              ...draft, [key]: event.target.checked ? [...draft[key], value] : draft[key].filter(item => item !== value),
                            })} />
                          </label>
                        ))}
                      </div>
                    )}
                    <button type="button" className="btn phone-filter-apply" onClick={() => { setFilters(draft); closeFilter(true); }}>
                      {uiText(draftCount === 1 ? "Show {0} movement" : "Show {0} movements", { 0: draftCount })}
                    </button>
                  </section>
                )}
              </div>
            ))}
          </div>
        </div>
        <div id={openFilter === "more" ? filterId : undefined} className="cash-flow-advanced" data-open={openFilter === "more"}>
          <div className="cash-flow-phone-only cash-flow-directions" role="group" aria-label={uiText("Money direction")}>
            {([[null, "All activity"], ["in", "Money in"], ["out", "Money out"]] as const).map(([direction, label]) => (
              <button type="button" key={label} aria-pressed={filters.direction === direction} onClick={() => set("direction", direction)}>{uiText(label)}</button>
            ))}
          </div>
        <div className="cash-flow-filter-fields grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 mb-3">
          <select aria-label={uiText("Money direction")} className="cash-flow-desktop-only input input-narrow text-xs py-1" value={filters.direction ?? ""} onChange={(e) => set("direction", pick(e.target.value) as "in" | "out" | null)}>
            <option value="">{uiText("In and out")}</option><option value="in">{uiText("Money in")}</option><option value="out">{uiText("Money out")}</option>
          </select>
          {/* Several accounts, categories or types at once; every field applies. */}
          <MultiSelect label={uiText("Account")} options={options.accounts} selected={filters.accounts} onChange={(v) => set("accounts", v)} />
          <MultiSelect label={uiText("Category")} options={options.categories} selected={filters.categories} onChange={(v) => set("categories", v)} noneLabel="No category" />
          <MultiSelect label={uiText("Type")} options={options.types} render={type=>transactionTypeLabel(type,uiText)} selected={filters.types} onChange={(v) => set("types", v)} />
          <label className="text-xs text-[var(--muted)]"><span className="block text-[10px] mb-1">{uiText("Amount from")}</span>
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            aria-label={uiText("Smallest amount")}
            className="input input-narrow text-xs py-1 w-full"
            value={filters.minAmount ?? ""}
            onChange={(e) => set("minAmount", amountOf(e.target.value))}
          />
          </label>
          <label className="text-xs text-[var(--muted)]"><span className="block text-[10px] mb-1">{uiText("Amount to")}</span>
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            aria-label={uiText("Largest amount")}
            className="input input-narrow text-xs py-1 w-full"
            value={filters.maxAmount ?? ""}
            onChange={(e) => set("maxAmount", amountOf(e.target.value))}
          />
          </label>
          <label className="text-xs text-[var(--muted)]"><span className="cash-flow-phone-only">{uiText("From date")}</span>
          <input
            type="date"
            aria-label={uiText("From date")}
            className="input input-narrow text-xs py-1"
            value={filters.from ?? ""}
            onChange={(e) => set("from", pick(e.target.value))}
          />
          </label>
          <label className="text-xs text-[var(--muted)]"><span className="cash-flow-phone-only">{uiText("To date")}</span>
          <input
            type="date"
            aria-label={uiText("To date")}
            className="input input-narrow text-xs py-1"
            value={filters.to ?? ""}
            onChange={(e) => set("to", pick(e.target.value))}
          />
          </label>
          <input aria-label={uiText("Search transactions")} className="cash-flow-desktop-only input input-narrow text-xs py-1" placeholder={uiText("Search")} maxLength={200} value={filters.search} onChange={(e) => set("search", e.target.value)} />
        </div>
        <div className="mb-3">
          <SavedFilters
            scope="transactions"
            current={JSON.stringify(filters)}
            active={active}
            onApply={(config) => setFilters(parseTransactionFilters(config, options))}
          />
        </div>
        </div>

        {(approximate || unconverted.length > 0) && (
          <div className="text-[10px] text-[var(--muted)] mb-3 max-w-prose leading-relaxed">
            {approximate &&
              uiText("Amounts recorded in another currency are converted at today's rate, so figures before today are approximate.")+" "}
            {unconverted.length > 0 && (
              <span className="text-[var(--amber)]">
                {unconverted.length}{uiText(" row")}{unconverted.length === 1 ? uiText(" is") : uiText("s are")}{uiText(" missing entirely — ")}{[...new Set(unconverted.map((u) => u.currency))].join(", ")}{uiText(" has no rate, so it is left out and said rather than counted as nothing.")}</span>
            )}
          </div>
        )}

        <ul className="cash-flow-phone-only ph-days" aria-label={uiText("Transactions")}>
          {days.map(day => (
            <li key={day.key}>
              <div className="ph-day-head"><span>{day.label}</span>{day.net !== 0 && <span>{day.net < 0 ? "−" : "+"}<Money value={Math.abs(day.net)} currency={currency} /></span>}</div>
              <ul className="ph-rows">
                {day.rows.map(t => (
                  <PhoneTransactionRow key={t.id} row={t} uiText={uiText} currency={currency}
                    selection={selection ? { checked: selection.has(t.id), toggle: () => toggleSelection(t.id) } : undefined}
                    onOpen={() => {
                    setSelectedRow(t);
                    detailsDialog.current?.showModal();
                  }} />
                ))}
              </ul>
            </li>
          ))}
        </ul>

        {!query && rows.length >= 200 && <p className="cash-flow-phone-only text-xs text-[var(--muted)] mt-3">{uiText("Totals for the transactions shown. Up to 200 recent transactions are loaded.")}</p>}

        <dialog ref={detailsDialog} className="phone-movement-detail" aria-labelledby={detailsId}
          onClose={() => setSelectedRow(null)} onClick={event => {
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}>
          {selectedRow && <div className="phone-movement-detail-body">
            <div className="flex justify-between gap-3 items-center">
              <h2 id={detailsId} translate="no">{transactionDescription(selectedRow.description, uiText) || selectedRow.merchant || selectedRow.categoryName || transactionTypeLabel(selectedRow.type, uiText)}</h2>
              <button type="button" className="ph-quiet-button" onClick={() => detailsDialog.current?.close()} aria-label={uiText("Close")}>×</button>
            </div>
            <p className="phone-movement-detail-amount">{selectedRow.amount < 0 ? "−" : "+"}<Money value={Math.abs(selectedRow.amount)} currency={currency} /></p>
            <dl>
              <div><dt>{uiText("Category")}</dt><dd translate="no">{selectedRow.categoryName ?? uiText("No category")}</dd></div>
              <div><dt>{uiText("Account")}</dt><dd translate="no">{selectedRow.accountName ?? uiText("No account")}</dd></div>
              <div><dt>{uiText("Date")}</dt><dd>{new Date(selectedRow.date).toLocaleDateString(localeOf(language), { dateStyle: "medium", timeZone: "UTC" })}</dd></div>
              {!!selectedRow.tagNames?.length && <div><dt>{uiText("Tags")}</dt><dd translate="no">{selectedRow.tagNames.join(" · ")}</dd></div>}
            </dl>
            {selectedRow.type !== "transfer" && <Link href={`/transactions/${selectedRow.id}/edit`} className="btn phone-filter-apply">{uiText("Edit transaction")}</Link>}
            <form action={async formData => {
              await deleteAction(formData);
              detailsDialog.current?.close();
            }}>
              <input type="hidden" name="id" value={selectedRow.id} />
              <ConfirmSubmitButton label={uiText("Delete")} confirmMessage="Remove this transaction? The account balance goes back to what it was." />
            </form>
          </div>}
        </dialog>

        <div className="overflow-x-auto cash-flow-desktop-only">
          <div className="table-scroll mobile-records cash-flow-records" role="region" aria-label={uiText("Transactions")} tabIndex={0}><ResponsiveTable className="data-table" role="table">
            <thead>
              <tr>
                {selection && <th className="sr-only">{uiText("Select movements")}</th>}
                <th>{uiText("Date")}</th>
                <th>{uiText("Account")}</th>
                <th>{uiText("Category")}</th>
                <th>{uiText("Description")}</th>
                <th className="text-right">{uiText("Amount")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const out = directionOf(t) === "out";
                return (
                  <tr key={t.id} role="row">
                    {selection && <td><input type="checkbox" className="size-4" checked={selection.has(t.id)} onChange={() => toggleSelection(t.id)}
                      aria-label={uiText("Select movement: {0}", { "0": transactionDescription(t.description, uiText) || t.merchant || transactionTypeLabel(t.type, uiText) })} /></td>}
                    <td role="cell" data-label={uiText("Date")}><span className="cash-flow-phone-only">{new Date(t.date).toLocaleDateString(localeOf(language), { day: "numeric", month: "short", year: "numeric" })}</span><span className="cash-flow-desktop-only">{new Date(t.date).toLocaleDateString(localeOf(language))}</span></td>
                    <td role="cell" data-label={uiText("Account")}><span translate="no">{t.accountName ?? "—"}</span></td>
                    <td role="cell" data-label={uiText("Category")}>
                      <span translate="no">{t.categoryName ?? "—"}</span>
                      {/* The type says more than the direction for this one:
                          money leaving to be invested is not spending. */}
                      {t.type === "investment_contribution" && (
                        <div className="text-[10px] text-[var(--muted)]">{uiText("to investments")}</div>
                      )}
                      {t.type === "transfer" && (
                        <div className="text-[10px] text-[var(--muted)]">{uiText("internal transfer")}</div>
                      )}
                    </td>
                    <td role="cell" data-label={uiText("Description")} className="record-description max-w-64 truncate"><span className="cash-flow-phone-only"><span translate="no">{transactionDescription(t.description,uiText) || t.merchant || t.categoryName || (t.type === "transfer" ? uiText("Internal transfer") : t.type === "investment_contribution" ? uiText("Investment contribution") : out ? uiText("Expense") : uiText("Income"))}</span></span><span className="cash-flow-desktop-only"><span translate="no">{transactionDescription(t.description,uiText) || t.merchant || t.categoryName || "—"}</span></span>
                      {!!t.tagNames?.length && <div className="text-[10px] text-[var(--muted)] truncate" translate="no">{t.tagNames.join(" · ")}</div>}
                    </td>
                    <td
                      role="cell" data-label={uiText("Amount")}
                      className={`text-right font-medium ${
                        out ? "text-[var(--red)]" : "text-[var(--green)]"
                      }`}
                    >
                      <Money value={t.amount} currency={currency} />
                      {/* What it was actually recorded in, when that is not
                          what the column is showing. A converted figure with
                          no note reads as the original. */}
                      {t.currency !== currency && (
                        <div className="text-[10px] text-[var(--muted)] font-normal">{uiText("recorded in ")}{t.currency}
                        </div>
                      )}
                    </td>
                    <td role="cell" data-label={uiText("Actions")} className="record-actions text-right whitespace-nowrap">
                      <Link href={`/transactions/${t.id}/edit`} className="text-xs mr-3">{uiText("Edit")}</Link>
                      <form action={deleteAction} className="inline">
                        <input type="hidden" name="id" value={t.id} />
                        <ConfirmSubmitButton
                          label={uiText("Delete")}
                          confirmMessage="Remove this transaction? The account balance goes back to what it was."
                        />
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ResponsiveTable></div>
        </div>

        {selected.length > 0 && (
          <div className="movement-selection-bar card p-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm" aria-live="polite">{uiText("Selected movements: {0}", { "0": selected.length })}</p>
            <button type="button" className="btn min-h-11" onClick={() => setBatchOpen(true)}>{uiText("Edit selection")}</button>
          </div>
        )}
        {batchOpen && <TransactionBatchEdit rows={selected} accounts={batchAccounts} categories={batchCategories}
          tagNames={[...new Set(rows.flatMap(row => row.tagNames ?? []))].sort()}
          onClose={() => setBatchOpen(false)} onSaved={() => {
            setBatchOpen(false);
            setSelection(null);
            setBatchSaved(true);
            history.refresh();
          }} />}

        {query && !history.page && !history.failed && <p role="status" className="text-sm text-[var(--muted)] py-3">{uiText("Searching…")}</p>}
        {query && history.failed && (
          <button type="button" className="btn min-h-11 mt-3" onClick={history.retry}>{uiText("Try again")}</button>
        )}
        {query && history.page?.next && !history.failed && (
          <div className="flex flex-wrap gap-2 items-center mt-3">
            <button type="button" className="btn min-h-11" disabled={history.pending}
              onClick={history.more}>{uiText(history.pending ? "Loading…" : "Show more")}</button>
            <span className="text-xs text-[var(--muted)]">{uiText("Totals for the transactions shown.")}</span>
          </div>
        )}
        {filtered.length === 0 && (!query || (history.page && !history.page.next)) && (
          <div className="text-xs text-[var(--muted)] py-8 text-center" role="status">
            {!query && recentRows.length === 0 && recentUnconverted.length === 0
              ? uiText("No transactions yet. Add your first transaction above or import a statement.")
              : uiText("No matching transactions. Try another search or clear the filters.")}
            {active && <div className="cash-flow-phone-only mt-3"><button type="button" className="ph-quiet-button" onClick={() => setFilters(NO_TRANSACTION_FILTERS)}>{uiText("Clear filters")}</button></div>}
          </div>
        )}
      </div>
    </div>
  );
}

const EMPTY_ROWS: TransactionRow[] = [];
type HistoryPage = Awaited<ReturnType<typeof searchTransactionHistory>>;

function useTransactionHistory(query: string, recent: TransactionRow[]) {
  const [result, setResult] = useState<{ query: string; page: HistoryPage | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, startTransition] = useTransition();
  const current = query && result?.query === query ? result : null;

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const page = await searchTransactionHistory(query);
        if (!cancelled) setResult({ query, page, failed: false });
      } catch {
        if (!cancelled) setResult({ query, page: null, failed: true });
      }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, recent, attempt]);

  function more() {
    if (!current?.page?.next || pending) return;
    const first = current.page;
    const cursor = current.page.next;
    startTransition(async () => {
      try {
        const next = await searchTransactionHistory(query, cursor);
        if (next.baseCurrency !== first.baseCurrency) {
          const refreshed = await searchTransactionHistory(query);
          setResult(saved => saved === current ? { query, failed: false, page: refreshed } : saved);
          return;
        }
        setResult(saved => saved === current ? { query, failed: false, page: {
          ...next, rows: Array.from(new Map([...first.rows, ...next.rows].map(row => [row.id, row])).values()),
          unconverted: [...first.unconverted, ...next.unconverted],
          approximate: first.approximate || next.approximate,
        }} : saved);
      } catch {
        setResult(saved => saved === current ? { ...current, failed: true } : saved);
      }
    });
  }

  function retry() {
    if (current?.page) {
      more();
    } else {
      setResult(null);
      setAttempt(value => value + 1);
    }
  }

  return { page: current?.page, failed: current?.failed, pending, more, retry, refresh: () => setAttempt(value => value + 1) };
}
