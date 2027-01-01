"use client";

import { isRefund } from "@/lib/money/refund";
import { transactionDescription, transactionTypeLabel } from "@/lib/i18n/systemText";
import { useLanguage } from "@/components/LanguageContext";
import { localeOf } from "@/lib/i18n/languages";
import { useText } from "@/components/useText";
import ResponsiveTable from "@/components/ResponsiveTable";


import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { filterTransactionHistory } from "@/actions/transactions";
import Link from "next/link";
import {
  hasActiveTransactionFilters,
  balanceWithout,
  directionOf,
  NO_TRANSACTION_FILTERS,
  parseTransactionFilters,
  wholeMonth,
  type TransactionFilters,
  totalsWithout,
  type TransactionRow,
} from "@/lib/money/transactionFilter";
import { Money } from "@/components/PrivacyContext";
import MultiSelect from "@/components/MultiSelect";
import SavedFilters from "@/components/SavedFilters";
import PhoneTransactionRow from "@/components/PhoneTransactionRow";
import PhoneIcon from "@/components/PhoneIcon";
import UndoToast from "@/components/UndoToast";
import { useUndoableDelete } from "@/components/useUndoableDelete";
import TransactionBatchEdit, { type BatchAccount, type BatchCategory } from "@/components/TransactionBatchEdit";
import { NONE } from "@/lib/filters/multi";
import { localDay } from "@/lib/calendar/localDay";
import { dayKey } from "@/lib/ui/phoneSummary";
import RowMenu from "@/components/RowMenu";
import TryQuickEntry from "@/components/TryQuickEntry";

/**
 * The transaction list, over whatever slice is chosen.
 *
 * The server narrows the **whole** history and adds up that same slice, so
 * there is never a figure describing the year sitting above a table describing
 * one month. The table draws the newest 200 of the slice and offers the rest;
 * the totals always cover all of it, and the line under them says how many.
 *
 * A phone and a computer read it differently, so each has its `layout` and the
 * page draws both: a list by day over everything, and a table that opens on
 * this month (`opening`). The filters, the totals and the actions are the same.
 *
 * The sign carries the direction; colour only underlines money coming in.
 */
export default function TransactionList({
  history: initialHistory,
  deleteAction,
  layout,
  opening: openingFilters,
  batchAccounts = [],
  batchCategories = [],
  notice,
}: {
  /** What still waits for the person, said above the list. */
  notice?: ReactNode;
  /** The slice for the filters the screen opens with. */
  history: TransactionHistory;
  deleteAction: (formData: FormData) => Promise<void>;
  layout: "phone" | "computer";
  /** The filters `history` was read with: what the screen opens on. */
  opening: TransactionFilters;
  /** `balance` is null where a platform reports it instead of the records here. */
  batchAccounts?: (BatchAccount & { balance: number | null })[];
  batchCategories?: BatchCategory[];
}) {
  const uiText = useText();
  const { language } = useLanguage();
  const [filters, setFilters] = useState<TransactionFilters>(openingFilters);
  const [opening] = useState(filters);
  /** A period the screen chose, not the person: it steps aside for a search. */
  const [ownPeriod, setOwnPeriod] = useState(false);
  const history = useTransactionHistory(filters, opening, initialHistory);
  const { unconverted, approximate, baseCurrency: currency, options } = history.page;
  const removal = useUndoableDelete<TransactionRow>(async row => {
    const form = new FormData();
    form.set("id", row.id);
    await deleteAction(form);
    history.refresh();
  });
  // Off the list from the tap; the entry itself goes when Undo is no longer offered.
  const taken = history.page.rows.filter(row => removal.hidden.has(row.id));
  const rows = useMemo(() => history.page.rows.filter(row => !removal.hidden.has(row.id)), [history.page.rows, removal.hidden]);
  const totals = taken.reduce(totalsWithout, history.page.totals);

  const [openFilter, setOpenFilter] = useState<"period" | "accounts" | "categories" | "types" | "amount" | "more" | null>(null);
  const [draft, setDraft] = useState(filters);
  const filterId = useId();
  const filterBar = useRef<HTMLDivElement>(null);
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

  // A computer has blank page to click on, and that click moves no focus.
  useEffect(() => {
    if (layout !== "computer" || openFilter === null) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !filterBar.current?.contains(event.target)) setOpenFilter(null);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [layout, openFilter]);

  const now = new Date();
  const periods = [
    { label: "All time", from: null, to: null },
    { label: "This month", from: localDay(new Date(now.getFullYear(), now.getMonth(), 1)), to: localDay(new Date(now.getFullYear(), now.getMonth() + 1, 0)) },
    { label: "Last month", from: localDay(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: localDay(new Date(now.getFullYear(), now.getMonth(), 0)) },
  ];
  const periodLabel = periods.find(period => period.from === filters.from && period.to === filters.to)?.label;

  /** What the choice being made would show, asked only while a filter panel is open. */
  const preview = useTransactionHistory(openFilter && openFilter !== "more" ? draft : opening, opening, initialHistory);
  const draftCount = preview.ready ? preview.page.totals.count : null;

  const selected = selection ? rows.filter(row => selection.has(row.id)) : [];

  /** The phone lists by day (F30), newest first, each day with what it came to. */
  const days = useMemo(() => {
    const locale = localeOf(language);
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const groups: { key: string; label: string; net: number; rows: TransactionRow[] }[] = [];
    for (const row of rows) {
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
  }, [rows, language, uiText]);

  const active = hasActiveTransactionFilters(filters);
  const rowName = (row: TransactionRow) => transactionDescription(row.description, uiText) || row.merchant || row.categoryName || transactionTypeLabel(row.type, uiText);
  const balanceAfter = removal.pending ? balanceWithout(removal.pending, batchAccounts.find(account => account.id === removal.pending?.accountId)) : null;

  const set = <K extends keyof TransactionFilters>(key: K, value: TransactionFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  /** Opened on this month, a search still looks everywhere, as its field says. */
  const search = (value: string) =>
    setFilters((f) => ({ ...f, search: value, ...(ownPeriod || opening.from === null ? {}
      : value.trim() ? { from: null, to: null } : { from: opening.from, to: opening.to }) }));
  const choosePeriod = (from: string | null, to: string | null) => {
    setOwnPeriod(true);
    setFilters((f) => ({ ...f, from, to }));
  };
  const clearFilters = () => {
    setOwnPeriod(true);
    setFilters(NO_TRANSACTION_FILTERS);
  };

  /** "" is the empty option and means no filter, not a value of "". */
  const pick = (value: string) => (value === "" ? null : value);
  /** A size typed in: blank or not a number is no bound. */
  const amountOf = (value: string) => {
    const n = Number(value.replace(",", "."));
    return value.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n;
  };

  const selectButton = (rows.length > 0 || selection) && (
    <button type="button" className="btn-secondary" aria-pressed={selection !== null} onClick={() => {
      setBatchSaved(false);
      setSelection(selection ? null : new Set());
    }}>{uiText(selection ? "Cancel selection" : "Select movements")}</button>
  );
  const batchFeedback = batchSaved && <p role="status" className="movement-batch-feedback text-sm text-[var(--green)] mb-3">{uiText("Record saved.")}</p>;
  const countLine = history.failed ? "" : !history.ready ? uiText("Searching…")
    : uiText(totals.count === 1 ? "{0} movement in your whole history, added up." : "{0} movements in your whole history, all added up.", { 0: totals.count });
  const transferLine = history.ready && totals.transfers > 0 && uiText("Transfers between your own accounts count as neither in nor out ({0} here).", { 0: totals.transfers });

  const amountFields = (value: TransactionFilters, change: (next: TransactionFilters) => void) => ([
    ["minAmount", "Amount from", "Smallest amount"], ["maxAmount", "Amount to", "Largest amount"],
  ] as const).map(([key, label, name]) => (
    <label key={key} className="text-xs text-[var(--muted)]"><span className="block text-xs mb-1">{uiText(label)}</span>
      <input type="number" min="0" step="0.01" inputMode="decimal" aria-label={uiText(name)} className="input input-narrow text-xs py-1 w-full"
        value={value[key] ?? ""} onChange={(e) => change({ ...value, [key]: amountOf(e.target.value) })} />
    </label>
  ));
  const directions = (value: "in" | "out" | null, change: (next: "in" | "out" | null) => void) => (
    <div className="cash-flow-directions" role="group" aria-label={uiText("Money direction")}>
      {([[null, "All activity"], ["in", "Money in"], ["out", "Money out"]] as const).map(([direction, label]) => (
        <button type="button" key={label} aria-pressed={value === direction} onClick={() => change(direction)}>{uiText(label)}</button>
      ))}
    </div>
  );

  const phone = layout === "phone";
  const named = (values: string[], name: (value: string) => string = value => value) =>
    values.length > 2 ? uiText("{0} chosen", { 0: values.length }) : values.map(name).join(", ");
  const typeName = (type: string) => transactionTypeLabel(type, uiText);
  const categoryName = (value: string) => value === NONE ? uiText("No category") : value;
  const shortDay = (day: string | null) => day === null ? "…" : new Date(`${day}T00:00:00Z`).toLocaleDateString(localeOf(language), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const chosenAmount = [filters.minAmount, filters.maxAmount].map(value => value === null ? "…" : value.toLocaleString(localeOf(language))).join(" – ");
  /** One button per question. A phone keeps the less asked ones behind the last. */
  const chips = [
    { key: "period", label: "Period", selected: !!(filters.from || filters.to), clear: () => choosePeriod(null, null),
      value: periodLabel || phone ? uiText(periodLabel ?? "Period") : `${shortDay(filters.from)} – ${shortDay(filters.to)}` },
    { key: "accounts", label: "Account", selected: filters.accounts.length > 0, clear: () => set("accounts", []),
      value: phone ? filters.accounts.join(", ") : named(filters.accounts) },
    { key: "categories", label: "Category", selected: filters.categories.length > 0, clear: () => set("categories", []),
      value: phone ? filters.categories.map(categoryName).join(", ") : named(filters.categories, categoryName) },
    ...(phone ? [
      { key: "more", label: "Filters", selected: filters.types.length > 0 || filters.minAmount !== null || filters.maxAmount !== null || filters.direction !== null, clear: undefined, value: "" },
    ] as const : [
      { key: "types", label: "Type", selected: filters.types.length > 0 || filters.direction !== null, clear: () => setFilters(current => ({ ...current, types: [], direction: null })),
        value: [filters.direction && uiText(filters.direction === "in" ? "Money in" : "Money out"), named(filters.types, typeName)].filter(Boolean).join(", ") },
      { key: "amount", label: "Amount", selected: filters.minAmount !== null || filters.maxAmount !== null, clear: () => setFilters(current => ({ ...current, minAmount: null, maxAmount: null })),
        value: chosenAmount },
    ] as const),
  ] as const;
  const choices = (key: "accounts" | "categories" | "types", name: (value: string) => string) => (
    <div className="phone-filter-choices">
      {[...options[key], ...(key === "categories" ? [NONE] : [])].map(value => (
        <label key={value} className="phone-filter-choice">
          <span>{name(value)}</span>
          <input type="checkbox" checked={draft[key].includes(value)} onChange={event => setDraft({
            ...draft, [key]: event.target.checked ? [...draft[key], value] : draft[key].filter(item => item !== value),
          })} />
        </label>
      ))}
    </div>
  );
  const applyDraft = () => {
    if (draft.from !== filters.from || draft.to !== filters.to) setOwnPeriod(true);
    setFilters(draft);
    closeFilter(true);
  };
  const filterChips = (
    <div ref={filterBar} className="phone-movement-filters" onKeyDown={(event) => {
      if (event.key === "Escape" && openFilter) {
        event.stopPropagation();
        closeFilter(true);
      }
    }} onBlur={(event) => {
      if (openFilter !== "more" && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeFilter();
    }}>
      {/* Only from a link that says "see only these", so it can be taken off and not chosen. */}
      {filters.imports.length > 0 && <div className="phone-filter-chip" data-selected="true">
        <button type="button" className="gap-1.5" aria-label={`${uiText("Clear")}: ${uiText("What came in from the bank")}`} onClick={() => set("imports", [])}><span>{uiText("What came in from the bank")}</span><span aria-hidden>×</span></button>
      </div>}
      {chips.map(({ key, label, selected, value, clear }) => (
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
            {!phone && !selected && <span aria-hidden="true" className="filter-caret">▾</span>}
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
              </> : key === "types" ? <>
                {directions(draft.direction, direction => setDraft({ ...draft, direction }))}
                {choices("types", typeName)}
              </> : key === "amount" ? <div className="phone-filter-dates">{amountFields(draft, setDraft)}</div>
                : choices(key, categoryName)}
              <button type="button" className="btn phone-filter-apply" onClick={applyDraft}>
                {draftCount === null ? uiText("Searching…") : uiText(draftCount === 1 ? "Show {0} movement" : "Show {0} movements", { 0: draftCount })}
              </button>
            </section>
          )}
        </div>
      ))}
    </div>
  );
  const savedFilters = (
    <SavedFilters
      scope="transactions"
      current={JSON.stringify(filters)}
      active={active && JSON.stringify(filters) !== JSON.stringify(opening)}
      onApply={(config) => { setOwnPeriod(true); setFilters(parseTransactionFilters(config, options)); }}
    />
  );
  const conversionNote = (approximate || unconverted.length > 0) && (
    <div className="text-xs text-[var(--muted)] mb-3 max-w-prose leading-relaxed">
      {approximate &&
        uiText("Amounts recorded in another currency are converted at today's rate, so figures before today are approximate.")+" "}
      {unconverted.length > 0 && (
        <span className="text-[var(--amber)]">
          {unconverted.length}{uiText(" row")}{unconverted.length === 1 ? uiText(" is") : uiText("s are")}{uiText(" missing entirely — ")}{[...new Set(unconverted.map((u) => u.currency))].join(", ")}{uiText(" has no rate, so it is left out and said rather than counted as nothing.")}</span>
      )}
    </div>
  );

  /** What follows the rows, the same on both. */
  const ending = <>
    {removal.pending && <UndoToast title={uiText("Transaction deleted")} onUndo={removal.undo} onHold={removal.hold} onRelease={removal.release}>
      <span translate="no">{rowName(removal.pending)}</span>, <Money value={Math.abs(removal.pending.recorded ?? removal.pending.amount)} currency={removal.pending.recorded === undefined ? currency : removal.pending.currency} />.{" "}
      {balanceAfter !== null && <>{uiText("Balance")}: <Money value={balanceAfter} currency={removal.pending.currency} /></>}
    </UndoToast>}
    {removal.failed && <p role="alert" className="text-sm text-[var(--red)] my-3">{uiText("Could not delete the transaction. It is still in the list.")}</p>}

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

    {history.failed && (
      <button type="button" className="btn min-h-11 mt-3" onClick={history.refresh}>{uiText("Try again")}</button>
    )}
    {!history.failed && rows.length < totals.count && (
      <div className="flex flex-wrap gap-2 items-center mt-3">
        <button type="button" className="btn-secondary" disabled={!history.ready} onClick={history.more}>{uiText(history.ready ? "Show more" : "Loading…")}</button>
        <span className="text-xs text-[var(--muted)]">{uiText("The list shows the latest {0}. The totals cover all {1}.", { 0: rows.length, 1: totals.count })}</span>
      </div>
    )}
    {history.ready && rows.length === 0 && (
      <div className="text-xs text-[var(--muted)] py-8 text-center" role="status">
        {history.page.recorded === 0
          ? uiText("No transactions yet. Add your first transaction above or import a statement.")
          : uiText("No matching transactions. Try another search or clear the filters.")}
        {active && history.page.recorded > 0 && <div className="mt-3"><button type="button" className={phone ? "ph-quiet-button" : "btn-secondary"} onClick={clearFilters}>{uiText("Clear filters")}</button></div>}
      </div>
    )}
  </>;

  if (!phone) {
    const month = wholeMonth(filters.from, filters.to);
    const today = dayKey(new Date());
    const before = new Date();
    before.setDate(before.getDate() - 1);
    const dayName = (iso: string) => {
      const date = new Date(iso);
      const key = dayKey(date);
      return key === today ? uiText("Today") : key === dayKey(before) ? uiText("Yesterday")
        : date.toLocaleDateString(localeOf(language), { day: "numeric", month: "long", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
    };
    return (
      <div className="space-y-4 movements">
        <div className="page-head">
          <div>
            <h1 className="text-lg font-semibold">{uiText("Cash Flow")}</h1>
            <p className="page-head-sub">{month
              ? month.toLocaleDateString(localeOf(language), { month: "long", year: "numeric", timeZone: "UTC" })
              : filters.from || filters.to ? `${shortDay(filters.from)} – ${shortDay(filters.to)}` : uiText("All time")}</p>
          </div>
          <div className="page-head-actions">
            <Link href="/transactions/calendar" className="btn-secondary">{uiText("Calendar")}</Link>
            <Link href="/import" className="btn-secondary">{uiText("Import statement")}</Link>
            {batchAccounts.length > 1 && <TryQuickEntry kind="transfer" label="Send money" className="btn-secondary" />}
            <TryQuickEntry kind="expense" label="Add entry" className="btn btn-plus" />
          </div>
        </div>

        <div className="movement-controls">
          <input type="search" aria-label={uiText("Search transactions")} className="input" placeholder={uiText("Search your whole history")} maxLength={200} value={filters.search} onChange={(event) => search(event.target.value)} />
          {filterChips}
          {active && JSON.stringify(filters) !== JSON.stringify(opening) && (
            <button type="button" onClick={() => { setOwnPeriod(false); setFilters(opening); }} className="text-xs text-[var(--accent-text)] min-h-9 px-1">{uiText("Clear filters")}</button>
          )}
        </div>
        {savedFilters}

        {/*
          In and out kept apart, never netted into one figure. A month with
          3 000 in and 2 900 out is not the same as one with 100 in and nothing
          out, and a single number renders them identically.
        */}
        {!history.failed && <div className="card movement-totals">
          <dl aria-busy={!history.ready} className={history.ready ? "" : "opacity-50"}>
            <div><dt>{uiText("Came in")}</dt><dd className="text-[var(--green)]"><Money value={totals.inflow} currency={currency} /></dd></div>
            <div><dt>{uiText("Went out")}</dt><dd><Money value={totals.outflow} currency={currency} /></dd></div>
            <div><dt>{uiText("Left over")}</dt><dd><bdi dir="ltr">{totals.net < 0 && "−"}<Money value={Math.abs(totals.net)} currency={currency} /></bdi></dd></div>
          </dl>
          <p role="status">{history.ready ? uiText(totals.count === 1 ? "{0} movement, added up" : "{0} movements, all added up", { 0: totals.count }) : countLine}
            {transferLine && <span className="block">{transferLine}</span>}</p>
        </div>}
        {conversionNote}
        {notice}

        <div className="card p-4">
          {batchFeedback}
          <div className={history.ready ? "" : "opacity-50"}>
            {rows.length > 0 && <div className="table-scroll" role="region" aria-label={uiText("Transactions")} tabIndex={0}><ResponsiveTable className="data-table movement-table">
              <thead>
                <tr>
                  {selection && <th><span className="sr-only">{uiText("Select movements")}</span></th>}
                  <th>{uiText("Date")}</th>
                  <th>{uiText("Description")}</th>
                  <th>{uiText("Category")}</th>
                  <th className="movement-account">{uiText("Account")}</th>
                  <th className="text-right">{uiText("Amount")}</th>
                  <th><span className="sr-only">{uiText("Actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const out = directionOf(t) === "out";
                  const name = rowName(t);
                  return (
                    <tr key={t.id}>
                      {selection && <td><input type="checkbox" className="size-4" checked={selection.has(t.id)} onChange={() => toggleSelection(t.id)} aria-label={uiText("Select movement: {0}", { "0": name })} /></td>}
                      <td className="whitespace-nowrap text-[var(--muted)]">{dayName(t.date)}</td>
                      <td className="movement-name"><span translate="no">{name}</span>{t.fromBank && <span className="ms-2 text-xs font-normal text-[var(--muted)]">{uiText("Bank")}</span>}
                        {t.accountName && <div className="movement-account-below" translate="no">{t.accountName}</div>}
                        {isRefund(t) && <div className="text-xs font-normal text-[var(--muted)]"><span aria-hidden="true">↩ </span>{uiText("Refund")}</div>}
                        {t.subscriptionName && <div className="text-xs font-normal text-[var(--muted)]"><span aria-hidden="true">↻ </span>{uiText("Subscription")} <span translate="no">{t.subscriptionName}</span></div>}
                        {!!t.tagNames?.length && <div className="text-xs font-normal text-[var(--muted)] truncate" translate="no">{t.tagNames.join(" · ")}</div>}
                      </td>
                      <td className="text-[var(--muted)]">
                        {/* The type says more than the direction for these: money
                            leaving to be invested, or for another account, is not spending. */}
                        {t.categoryName ? <span translate="no">{t.categoryName}</span> : t.type === "transfer" || t.type === "investment_contribution" ? null : "—"}
                        {t.type === "investment_contribution" && <div className="text-xs">{uiText("to investments")}</div>}
                        {t.type === "transfer" && <div className="text-xs">{uiText("internal transfer")}</div>}
                      </td>
                      <td className="movement-account text-[var(--muted)]"><span translate="no">{t.accountName ?? "—"}</span></td>
                      <td className={`text-right font-semibold whitespace-nowrap ${out || t.type === "transfer" ? "" : "text-[var(--green)]"}`}>
                        <bdi dir="ltr">{out ? "−" : "+"}<Money value={Math.abs(t.amount)} currency={currency} /></bdi>
                        {/* What it was actually recorded in, when that is not
                            what the column is showing. A converted figure with
                            no note reads as the original. */}
                        {t.currency !== currency && <div className="text-xs text-[var(--muted)] font-normal">{uiText("recorded in ")}{t.currency}</div>}
                      </td>
                      <td className="movement-menu">
                        <RowMenu label={uiText("Actions for {0}", { 0: name })}>
                          {t.type !== "transfer" && <Link href={`/transactions/${t.id}/edit`} className="row-menu-item">{uiText("Edit")}</Link>}
                          <button type="button" data-changes className="row-menu-item text-[var(--red)]" onClick={() => removal.remove(t)}>{uiText("Delete")}</button>
                        </RowMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </ResponsiveTable></div>}
          </div>
          {ending}
          {(rows.length > 0 || selection) && <div className="mt-4">{selectButton}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice}
      <div className="cash-flow-list card p-4">
        <div className="cash-flow-list-heading flex items-baseline justify-between gap-3 flex-wrap mb-3">
          <div>
            <h2 className="text-sm font-medium">{uiText(filters.search.trim() ? "Search results" : "Recent activity")}</h2>
          </div>
          {selectButton}
          {active && (
            <button
              onClick={clearFilters}
              className="text-xs text-[var(--accent-text)]"
            >
              {uiText("Clear filters")}
            </button>
          )}
        </div>
        {batchFeedback}
        <p className="sr-only" role="status">{countLine}{transferLine && ` ${transferLine}`}</p>

        <div className="phone-movement-controls">
          <input type="search" aria-label={uiText("Search transactions")} className="input" placeholder={uiText("Search description or merchant…")} maxLength={200} value={filters.search} onChange={(event) => search(event.target.value)} />
          {filterChips}
        </div>
        <div id={openFilter === "more" ? filterId : undefined} className="cash-flow-advanced" data-open={openFilter === "more"}>
          {directions(filters.direction, direction => set("direction", direction))}
          <div className="cash-flow-filter-fields grid grid-cols-1 gap-2 mb-3">
            {/* Several accounts, categories or types at once; every field applies. */}
            <MultiSelect label={uiText("Account")} options={options.accounts} selected={filters.accounts} onChange={(v) => set("accounts", v)} />
            <MultiSelect label={uiText("Category")} options={options.categories} selected={filters.categories} onChange={(v) => set("categories", v)} noneLabel="No category" />
            <MultiSelect label={uiText("Type")} options={options.types} render={typeName} selected={filters.types} onChange={(v) => set("types", v)} />
            {amountFields(filters, setFilters)}
            {(["from", "to"] as const).map(bound => (
              <label key={bound} className="text-xs text-[var(--muted)]"><span className="block">{uiText(bound === "from" ? "From date" : "To date")}</span>
                <input type="date" aria-label={uiText(bound === "from" ? "From date" : "To date")} className="input input-narrow text-xs py-1" value={filters[bound] ?? ""} onChange={(e) => set(bound, pick(e.target.value))} />
              </label>
            ))}
          </div>
          <div className="mb-3">{savedFilters}</div>
        </div>

        {conversionNote}

        <ul className={`ph-days ${history.ready ? "" : "opacity-50"}`} aria-label={uiText("Transactions")}>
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
              {isRefund(selectedRow) && <div><dt>{uiText("Type")}</dt><dd>{uiText("Refund")}</dd></div>}
              {selectedRow.fromBank && <div><dt>{uiText("Came from")}</dt><dd>{uiText("Bank")}</dd></div>}
              {selectedRow.subscriptionName && <div><dt>{uiText("Subscription")}</dt><dd translate="no">{selectedRow.subscriptionName}</dd></div>}
              {!!selectedRow.tagNames?.length && <div><dt>{uiText("Tags")}</dt><dd translate="no">{selectedRow.tagNames.join(" · ")}</dd></div>}
            </dl>
            {selectedRow.type !== "transfer" && <Link href={`/transactions/${selectedRow.id}/edit`} className="btn phone-filter-apply">{uiText("Edit transaction")}</Link>}
            <button type="button" data-changes className="min-h-11 px-2 text-xs text-[var(--red)]" onClick={() => {
              removal.remove(selectedRow);
              detailsDialog.current?.close();
            }}>{uiText("Delete")}</button>
          </div>}
        </dialog>

        {ending}
      </div>
    </div>
  );
}

type TransactionHistory = Awaited<ReturnType<typeof filterTransactionHistory>>;
const PAGE = 200;

/**
 * The slice for a set of filters, read from the server over the whole history.
 *
 * While a new answer is on its way the previous one stays on screen with
 * `ready` false, and the list says it is searching: the totals of the old
 * filters must never pass for those of the new. A failure empties the slice
 * for the same reason.
 */
function useTransactionHistory(filters: TransactionFilters, opening: TransactionFilters, initial: TransactionHistory) {
  const slice = JSON.stringify({ ...filters, search: filters.search.trim() });
  const [grown, setGrown] = useState({ slice: "", limit: PAGE });
  const limit = grown.slice === slice ? grown.limit : PAGE;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; initial: TransactionHistory; page: TransactionHistory | null } | null>(null);
  const key = `${slice}|${limit}|${attempt}`;
  // The page already brought this one.
  const opened = attempt === 0 && limit === PAGE && slice === JSON.stringify(opening);

  useEffect(() => {
    if (opened) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      let page: TransactionHistory | null = null;
      try {
        page = await filterTransactionHistory(JSON.parse(slice), limit);
      } catch { /* `page` stays null: said on screen, with a way to try again. */ }
      if (!cancelled) setResult({ key, initial, page });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [opened, slice, limit, key, initial]);

  const answered = opened || (result?.key === key && result.initial === initial);
  const failed = !opened && answered && result?.page === null;
  const page = opened ? initial
    : failed ? { ...initial, rows: [], unconverted: [], totals: { inflow: 0, outflow: 0, net: 0, count: 0, transfers: 0 } }
    : result?.page ?? initial;
  return {
    page, failed, ready: answered && !failed,
    more: () => setGrown({ slice, limit: limit + PAGE }),
    refresh: () => setAttempt(value => value + 1),
  };
}
