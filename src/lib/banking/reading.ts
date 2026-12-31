/**
 * Checks what a bank answered before anything is shown. Pure: no I/O of its own.
 *
 * The rules, each one a way a statement goes quietly wrong:
 *  - A figure that is missing stays missing. It never becomes zero.
 *  - The sign comes from the direction the bank states, never the description.
 *  - Two equal purchases are two purchases. Only a repeat across two pages with
 *    the same reference and the same content is the same movement seen twice.
 *  - What cannot be read, or contradicts itself, is set aside where it can be
 *    seen, and the reading says it is incomplete.
 */
import { centsText } from "@/lib/csv/validation";
import { BankingProviderError, type BankingFailure, type Period, type RawBalance, type RawMovement, type RawPage } from "./types";

export const READING_LIMITS = { pages: 20, movements: 2_000, textChars: 300 } as const;

/** Exact cents from decimal text, or null. Never through a float. */
export function decimalCents(value: unknown): bigint | null {
  if (typeof value !== "string") return null;
  const match = /^(-?)(\d{1,12})(?:\.(\d{1,2})0*)?$/.exec(value);
  if (!match) return null;
  const cents = BigInt(match[2] + (match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
}

/** A real calendar day written YYYY-MM-DD, kept as the bank wrote it. */
export function calendarDay(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

const currencyCode = (value: unknown): string | null => (typeof value === "string" && /^[A-Z]{3}$/.test(value) ? value : null);

function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, READING_LIMITS.textChars);
}

export type ReviewReason = "unknown_status" | "other_currency" | "no_date" | "conflicting_reference" | "possible_repeat";

export interface Movement {
  /** Position in this reading. Not the bank's reference, which stays on the server. */
  id: string;
  day: string | null;
  valueDay: string | null;
  /** Signed decimal text: negative is money out. */
  amount: string;
  currency: string;
  description: string;
}
export interface ReviewMovement extends Movement { reason: ReviewReason }

export interface Balance { amount: string; currency: string; day: string | null }

export interface Totals { count: number; debits: string; credits: string; net: string }

export type IncompleteReason = "page_failed" | "repeated_page" | "too_many" | "unreadable";

export interface Reading {
  currency: string;
  booked: Movement[];
  pending: Movement[];
  review: ReviewMovement[];
  totals: Totals;
  /** Null when the bank did not say. */
  bookedBalance: Balance | null;
  availableBalance: Balance | null;
  openingBalance: Balance | null;
  /** Booked balance less (opening + movements): "0.00" when they agree, null when it cannot be checked. */
  unexplained: string | null;
  incomplete: IncompleteReason[];
}

export interface CollectedPages {
  pages: RawPage[];
  incomplete: IncompleteReason[];
}

/** Follows the pages to the end, or says why it did not get there. */
export async function collectPages(fetchPage: (cursor: string | null) => Promise<RawPage>): Promise<CollectedPages> {
  const pages: RawPage[] = [];
  const visited = new Set<string>();
  let cursor: string | null = null;
  let rows = 0;
  for (;;) {
    let page: RawPage;
    try {
      page = await fetchPage(cursor);
    } catch (error) {
      // With nothing read yet there is nothing to show; an ended consent is
      // about the whole connection, not about one page.
      const reason: BankingFailure | null = error instanceof BankingProviderError ? error.reason : null;
      if (pages.length === 0 || reason !== "unavailable") throw error;
      return { pages, incomplete: ["page_failed"] };
    }
    if (!page || !Array.isArray(page.movements)) return { pages, incomplete: ["unreadable"] };
    rows += page.movements.length;
    if (rows > READING_LIMITS.movements) return { pages, incomplete: ["too_many"] };
    pages.push(page);
    if (page.next === null) return { pages, incomplete: [] };
    if (typeof page.next !== "string" || page.next === "") return { pages, incomplete: ["unreadable"] };
    if (visited.has(page.next)) return { pages, incomplete: ["repeated_page"] };
    if (pages.length >= READING_LIMITS.pages) return { pages, incomplete: ["too_many"] };
    visited.add(page.next);
    cursor = page.next;
  }
}

interface Checked {
  page: number;
  reference: string | null;
  content: string;
  status: string;
  movement: Omit<Movement, "id">;
}

function check(raw: RawMovement, page: number): Checked | null {
  if (!raw || typeof raw !== "object") return null;
  const cents = decimalCents(raw.amount);
  const currency = currencyCode(raw.currency);
  if (cents === null || cents < BigInt(0) || currency === null) return null;
  if (raw.direction !== "debit" && raw.direction !== "credit") return null;
  const day = calendarDay(raw.bookingDate);
  const valueDay = calendarDay(raw.valueDate);
  // A date that is absent can be reviewed; one that is nonsense is unreadable.
  if ((raw.bookingDate !== null && !day) || (raw.valueDate !== null && !valueDay)) return null;
  const movement = {
    day,
    valueDay,
    amount: centsText(raw.direction === "debit" ? -cents : cents),
    currency,
    description: plainText(raw.description),
  };
  const ids = [raw.transactionId, raw.entryReference];
  if (ids.some(id => id !== null && typeof id !== "string")) return null;
  return {
    page,
    reference: ids.some(Boolean) ? JSON.stringify(ids) : null,
    content: JSON.stringify([raw.status, movement]),
    status: raw.status,
    movement,
  };
}

/** Exact sums of movements in one currency, both sides positive. */
export function totalsOf(movements: Pick<Movement, "amount">[]): Omit<Totals, "count"> {
  let debits = BigInt(0), credits = BigInt(0);
  for (const { amount } of movements) {
    const cents = decimalCents(amount)!;
    if (cents < BigInt(0)) debits -= cents; else credits += cents;
  }
  return { debits: centsText(debits), credits: centsText(credits), net: centsText(credits - debits) };
}

/** Newest first; a movement without a day goes last. */
const byDay = (a: Movement, b: Movement) => (b.day ?? "").localeCompare(a.day ?? "");

function balanceOf(raw: RawBalance[], type: string, currency: string): { balance: Balance | null; unreadable: boolean } {
  const found = raw.filter(b => b?.type === type && b.currency === currency);
  if (found.length === 0) return { balance: null, unreadable: false };
  const cents = decimalCents(found[0].amount);
  const day = found[0].referenceDate === null ? null : calendarDay(found[0].referenceDate);
  // Two different figures under one name: neither is the balance.
  const contradicts = found.some(b => decimalCents(b.amount) !== cents);
  if (cents === null || contradicts || (found[0].referenceDate !== null && !day)) return { balance: null, unreadable: true };
  return { balance: { amount: centsText(cents), currency, day }, unreadable: false };
}

export function buildReading(currency: string, balances: RawBalance[], collected: CollectedPages): Reading {
  return buildStatement(currency, balances, collected).reading;
}

/**
 * The reading, and what tells each booked movement apart from one day to the
 * next. The keys come from the bank's references, so they stay on the server.
 *
 * A repeated key gets a number: two equal purchases without a reference, or two
 * lines the bank gave one reference, are two movements and have to stay two.
 */
export function buildStatement(currency: string, balances: RawBalance[], collected: CollectedPages): { reading: Reading; keys: Record<string, string> } {
  const incomplete = new Set(collected.incomplete);
  const rows: { row: Checked; reason: ReviewReason | null }[] = [];

  for (const [pageIndex, page] of collected.pages.entries()) {
    for (const raw of page.movements) {
      const row = check(raw, pageIndex);
      if (!row) { incomplete.add("unreadable"); continue; }
      // A card check: nothing moved, so there is nothing to record.
      if (decimalCents(row.movement.amount) === BigInt(0)) continue;
      // Overlapping pages: the same reference with the same content, already
      // seen on an earlier page. Within one page it is the bank listing two.
      if (row.reference !== null && rows.some(r => r.row.page < pageIndex && r.row.reference === row.reference && r.row.content === row.content)) continue;
      rows.push({ row, reason: null });
    }
  }

  for (const entry of rows) {
    const { row } = entry;
    if (row.reference !== null && rows.some(r => r.row.reference === row.reference && r.row.content !== row.content)) entry.reason = "conflicting_reference";
    else if (row.reference === null && rows.some(r => r.row.page < row.page && r.row.reference === null && r.row.content === row.content)) entry.reason = "possible_repeat";
    else if (row.status !== "booked" && row.status !== "pending") entry.reason = "unknown_status";
    else if (row.movement.currency !== currency) entry.reason = "other_currency";
    else if (row.status === "booked" && row.movement.day === null) entry.reason = "no_date";
  }

  const keys: Record<string, string> = {}, seen = new Map<string, number>();
  const booked: Movement[] = [], pending: Movement[] = [], review: ReviewMovement[] = [];
  rows.forEach(({ row, reason }, index) => {
    const movement = { id: `m${index + 1}`, ...row.movement };
    if (reason) review.push({ ...movement, reason });
    else (row.status === "booked" ? booked : pending).push(movement);
    if (reason || row.status !== "booked") return;
    const same = row.reference ?? `content:${row.content}`;
    seen.set(same, (seen.get(same) ?? 0) + 1);
    keys[movement.id] = JSON.stringify([same, seen.get(same)]);
  });


  const read = (type: string) => {
    const { balance, unreadable } = balanceOf(Array.isArray(balances) ? balances : [], type, currency);
    if (unreadable) incomplete.add("unreadable");
    return balance;
  };
  const bookedBalance = read("booked"), availableBalance = read("available"), openingBalance = read("opening");
  const { debits, credits, net } = totalsOf(booked);
  const checkable = bookedBalance && openingBalance && incomplete.size === 0 && review.length === 0;

  return { keys, reading: {
    currency,
    booked: booked.sort(byDay),
    pending: pending.sort(byDay),
    review: review.sort(byDay),
    totals: { count: booked.length, debits, credits, net },
    bookedBalance,
    availableBalance,
    openingBalance,
    unexplained: checkable
      ? centsText(decimalCents(bookedBalance.amount)! - decimalCents(openingBalance.amount)! - decimalCents(net)!)
      : null,
    incomplete: [...incomplete],
  } };
}

/** The window asked for: inclusive calendar days ending on `today`. */
export function periodEnding(today: string, days: number): Period {
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - (days - 1));
  return { from: end.toISOString().slice(0, 10), to: today };
}
