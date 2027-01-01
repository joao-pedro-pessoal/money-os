/**
 * Narrowing the transaction list to a slice of itself.
 *
 * Same shape as `lib/trading/filter.ts` and `lib/spending/filter.ts`, and for
 * the same reason: the filters narrow one array and every figure recomputes
 * over what is left, so there is never a total about the year sitting beside a
 * table about March.
 *
 * The one thing this has that spending does not is direction. Spending is all
 * one way; a transaction list holds both, and telling them apart is most of
 * what makes the list readable.
 *
 * Pure — no DB, no React.
 */

import { cleanChoices, matchesAny } from "../filters/multi";
import { isRefund, spentBy } from "@/lib/money/refund";

export interface TransactionRow {
  id: string;
  /** ISO timestamp. */
  date: string;
  /** "income" | "expense" | "transfer" | "investment_contribution". */
  type: string;
  /** Signed and already in the base currency: negative is money leaving. */
  amount: number;
  /** What it was recorded in, before conversion. */
  currency: string;
  accountName: string | null;
  categoryName: string | null;
  description: string | null;
  merchant: string | null;
  tagNames?: string[];
  /** The account it sits in and the amount as recorded there, in `currency`. */
  accountId?: string;
  recorded?: number;
  /** The import that brought it in, and whether that was a bank read by the app. */
  importId?: string | null;
  fromBank?: boolean;
  /** The subscription this expense was a charge of. */
  subscriptionName?: string | null;
}

/** Which way the money went, from the sign rather than from the label. */
export type Direction = "in" | "out";

/**
 * Read off the amount, not the type.
 *
 * `investment_contribution` is money leaving to be invested, so its type says
 * one thing and its direction another — and the direction is the sign. Reading
 * the label would put it on the wrong side of a list whose whole job is showing
 * which way money went.
 */
export function directionOf(row: TransactionRow): Direction {
  return row.amount < 0 ? "out" : "in";
}

/** The side of the totals a movement counts on. A refund came in, and lowers what went out. */
function sideOf(row: TransactionRow): Direction {
  return isRefund(row) ? "out" : directionOf(row);
}

/**
 * Accounts, categories and types take several values (`lib/filters/multi.ts`):
 * alternatives within a field, every field applying. Empty filters nothing.
 */
export interface TransactionFilters {
  accounts: string[];
  /** Category names; NONE for movements with no category. */
  categories: string[];
  /** In, out, or both. */
  direction: Direction | null;
  /** The recorded types, which are narrower than direction. */
  types: string[];
  /** Matched against description and merchant, case-insensitively. */
  search: string;
  /** The size of the movement, whichever way it went: at least / at most. */
  minAmount: number | null;
  maxAmount: number | null;
  /** ISO day, inclusive. */
  from: string | null;
  to: string | null;
  /** Ids of the imports they came in with: "see only these", from a bank reading. */
  imports: string[];
}

export const NO_TRANSACTION_FILTERS: TransactionFilters = {
  accounts: [],
  categories: [],
  direction: null,
  types: [],
  search: "",
  minAmount: null,
  maxAmount: null,
  from: null,
  to: null,
  imports: [],
};

/**
 * The rows a set of filters lets through.
 *
 * Dates compare as ISO day strings, which sort correctly and carry no timezone.
 * Comparing `Date` objects would put an evening transaction on the wrong side
 * of a boundary for anyone not on UTC, and the error would be seasonal and so
 * invisible in testing.
 */
export function applyTransactionFilters<T extends TransactionRow>(
  rows: readonly T[],
  filters: TransactionFilters
): T[] {
  const needle = filters.search.trim().toLowerCase();

  return rows.filter((row) => {
    if (!matchesAny(row.accountName, filters.accounts)) return false;
    if (!matchesAny(row.categoryName, filters.categories)) return false;
    if (filters.direction !== null && sideOf(row) !== filters.direction) return false;
    if (!matchesAny(row.type, filters.types)) return false;
    if (!matchesAny(row.importId, filters.imports)) return false;
    const size = Math.abs(row.amount);
    if (filters.minAmount !== null && size < filters.minAmount) return false;
    if (filters.maxAmount !== null && size > filters.maxAmount) return false;

    const day = row.date.slice(0, 10);
    if (filters.from !== null && day < filters.from) return false;
    if (filters.to !== null && day > filters.to) return false;

    if (needle !== "") {
      const haystack = `${row.description ?? ""} ${row.merchant ?? ""}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }

    return true;
  });
}

/** The calendar month a period covers exactly, as its first day in UTC; null for any other period. */
export function wholeMonth(from: string | null, to: string | null): Date | null {
  if (!from || !to || !from.endsWith("-01")) return null;
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  return end.toISOString().slice(0, 10) === to ? start : null;
}

export interface TransactionFilterOptions {
  accounts: string[];
  categories: string[];
  types: string[];
}

/**
 * What the controls can offer, taken from the rows themselves.
 *
 * Only values that actually occur: a category nothing was ever filed under is
 * a control that always returns nothing, which reads as the filter being
 * broken rather than as the category being unused.
 */
export function transactionFilterOptions(
  rows: readonly TransactionRow[]
): TransactionFilterOptions {
  const accounts = new Set<string>();
  const categories = new Set<string>();
  const types = new Set<string>();

  for (const row of rows) {
    if (row.accountName) accounts.add(row.accountName);
    if (row.categoryName) categories.add(row.categoryName);
    if (row.type) types.add(row.type);
  }

  const sorted = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b));
  return { accounts: sorted(accounts), categories: sorted(categories), types: sorted(types) };
}

export function hasActiveTransactionFilters(filters: TransactionFilters): boolean {
  return (
    filters.accounts.length > 0 ||
    filters.categories.length > 0 ||
    filters.direction !== null ||
    filters.types.length > 0 ||
    filters.search.trim() !== "" ||
    filters.minAmount !== null ||
    filters.maxAmount !== null ||
    filters.from !== null ||
    filters.to !== null ||
    filters.imports.length > 0
  );
}

/**
 * Saved movement filters, read back: only accounts, categories and types that
 * still occur, so a saved set opens on what is left rather than on nothing.
 */
export function parseTransactionFilters(raw: string, options: TransactionFilterOptions): TransactionFilters {
  try {
    return cleanTransactionFilters(JSON.parse(raw), options);
  } catch {
    return NO_TRANSACTION_FILTERS;
  }
}

/**
 * Filters from outside this code, reduced to ones it can apply. Without
 * `options` a name nothing is filed under is kept and matches nothing, which
 * is what the screen asked; dropping it would answer with everything instead.
 */
export function cleanTransactionFilters(raw: unknown, options?: TransactionFilterOptions): TransactionFilters {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  return {
    accounts: cleanChoices(value.accounts, options?.accounts),
    categories: cleanChoices(value.categories, options?.categories),
    direction: value.direction === "in" || value.direction === "out" ? value.direction : null,
    types: cleanChoices(value.types, options?.types),
    search: typeof value.search === "string" ? value.search.slice(0, 200) : "",
    minAmount: amount(value.minAmount),
    maxAmount: amount(value.maxAmount),
    from: day(value.from),
    to: day(value.to),
    imports: cleanChoices(value.imports),
  };
}

export interface TransactionTotals {
  /** Money that came in, as a positive number. */
  inflow: number;
  /** Money that went out, also positive — the sign is in the label. */
  outflow: number;
  /** What is left: inflow − outflow. */
  net: number;
  /** Every row in the slice, transfers included: it is how many the list holds. */
  count: number;
  /** Rows that only moved money between own accounts, in neither side above. */
  transfers: number;
}

/**
 * What the visible slice adds up to.
 *
 * In and out are kept apart rather than netted into one figure. A month with
 * 3 000 in and 2 900 out is not the same as one with 100 in and nothing out,
 * and a single "net" would render them identically — which is the whole reason
 * this list is worth totalling at all.
 *
 * Outflow is reported positive: the sign lives in the word above the number,
 * not in the number, so the two can be compared by eye without reading a minus.
 *
 * A transfer between own accounts is neither. Its two rows cancel in `net`, so
 * counting them went unnoticed there while 500 moved to savings read as 500
 * earned and 500 spent; Analytics and the phone's day totals never did. They
 * are counted apart, so the screen can say what the sums leave out.
 */
export function transactionTotals(rows: readonly TransactionRow[]): TransactionTotals {
  let inflow = 0;
  let outflow = 0;
  let transfers = 0;

  for (const row of rows) {
    if (row.type === "transfer") {
      transfers++;
      continue;
    }
    if (sideOf(row) === "out") outflow += spentBy(row.amount);
    else inflow += row.amount;
  }

  return {
    inflow: round2(inflow),
    outflow: round2(outflow),
    net: round2(inflow - outflow),
    count: rows.length,
    transfers,
  };
}

/**
 * The same totals with one movement taken out, for the seconds in which it is
 * off the list but can still be put back. `transactionTotals` over the rest
 * would give the same figures; the browser does not have the rest.
 */
export function totalsWithout(totals: TransactionTotals, row: TransactionRow): TransactionTotals {
  const count = totals.count - 1;
  if (row.type === "transfer") return { ...totals, count, transfers: totals.transfers - 1 };
  const out = sideOf(row) === "out";
  const inflow = round2(totals.inflow - (out ? 0 : row.amount));
  const outflow = round2(totals.outflow - (out ? spentBy(row.amount) : 0));
  return { ...totals, count, inflow, outflow, net: round2(inflow - outflow) };
}

/**
 * What an account will hold once a movement is gone, or null where that cannot
 * be said: a transfer moves two accounts, and a connected account's balance is
 * what the platform reports, not what is recorded here.
 */
export function balanceWithout(row: TransactionRow, account: { balance: number | null; currency: string } | undefined): number | null {
  if (!account || account.balance === null || row.recorded === undefined || row.type === "transfer") return null;
  return account.currency === row.currency ? round2(account.balance - row.recorded) : null;
}

/** A movement whose currency has no rate: `amount` is still in that currency. */
export type UnpricedTransaction = TransactionRow;

export interface TransactionSlice {
  /** The newest of the matching rows, at most as many as were asked for. */
  rows: TransactionRow[];
  /** Over every matching row, not only the ones in `rows`. `count` says how many. */
  totals: TransactionTotals;
  /** Matching rows left out of the totals for want of a rate. */
  unconverted: { amount: number; currency: string }[];
}

/**
 * One slice of the whole history, with the totals of all of it.
 *
 * The list used to filter and add up only the 200 rows it had loaded, so
 * filtering to last January answered "0,00" about a month with fifty
 * movements in it. How many rows are drawn is a limit on the screen; it must
 * never become a limit on the figures above it.
 *
 * `rows` and `unpriced` are the complete history, newest first. The size of an
 * unpriced row is not known in the base currency, so amount bounds cannot rule
 * it out: it stays among what was left out, where the screen says so.
 */
export function sliceTransactions(
  rows: readonly TransactionRow[],
  unpriced: readonly UnpricedTransaction[],
  filters: TransactionFilters,
  limit: number
): TransactionSlice {
  const matching = applyTransactionFilters(rows, filters);
  return {
    rows: matching.slice(0, limit),
    totals: transactionTotals(matching),
    unconverted: applyTransactionFilters(unpriced, { ...filters, minAmount: null, maxAmount: null })
      .map(({ amount, currency }) => ({ amount, currency })),
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
