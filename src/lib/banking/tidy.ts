/**
 * Sorting what came from a bank: one answer for each name. Pure.
 *
 * It proposes and never decides. An answer is about one name in one direction,
 * and later movements repeat the person's last answer about that same name.
 * Nothing here looks a shop up in a list.
 */
import { chargeDays } from "@/lib/accounting/subscriptionCharges";
import type { Cadence } from "@/lib/accounting/subscriptions";
import { sameWords } from "./categories";
import { dayDistance } from "./reconcile";

export interface TidyEntry { id: string; day: string; amount: number; currency: string; accountId: string; description: string }
export interface TidySubscription { id: string; name: string; amount: number; currency: string; cadence: Cadence; anchor: string | null }

export type Question =
  | { ask: "subscription"; id: string; name: string }
  /** Comes back at a steady pace for about the same amount, and is not a subscription yet. */
  | { ask: "create"; cadence: "weekly" | "monthly" }
  /** Money back from a purchase. `day` and what follows are of that purchase; null when only the name says so. */
  | { ask: "refund"; day: string | null; categoryId: string | null; subscription: string | null }
  /** The name reads like money moving between places. Only decides what is asked first. */
  | { ask: "own" }
  | { ask: "category" };

export interface TidyGroup {
  description: string;
  kind: "income" | "expense";
  currency: string;
  /** Newest first. */
  entries: TidyEntry[];
  total: number;
  cadence: "weekly" | "monthly" | null;
  question: Question;
}

/** The tolerance `likelyMatch` uses: prices move, card fees round. */
export const fitsPrice = (amount: number, price: number) => Math.abs(Math.abs(amount) - price) <= Math.max(0.01, price * 0.1);

export const directionKind = (amount: number) => (amount < 0 ? "expense" as const : "income" as const);
export const nameKey = (entry: Pick<TidyEntry, "amount" | "description">) => {
  const words = sameWords(entry.description);
  return words && `${directionKind(entry.amount)}|${words}`;
};

/** A weekly or monthly pace, or null. One missed month is already not a pace. */
export function paceOf(days: readonly string[]): "weekly" | "monthly" | null {
  const sorted = [...new Set(days)].sort();
  if (sorted.length !== days.length || sorted.length < 2) return null;
  const gaps = sorted.slice(1).map((day, i) => dayDistance(sorted[i], day));
  if (gaps.every(gap => gap >= 26 && gap <= 35)) return "monthly";
  // Two shopping trips a week apart are not a subscription; four in a row may be.
  return gaps.length >= 3 && gaps.every(gap => gap >= 6 && gap <= 8) ? "weekly" : null;
}

const letters = (text: string) => text.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");
/** "ChatGPT" is in "CHAT GPT *PLUS". Two letters are in almost anything. */
export function namesEachOther(name: string, description: string): boolean {
  const [a, b] = [letters(name), letters(description)];
  return Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a));
}

function onSchedule(entries: readonly TidyEntry[], subscription: TidySubscription): boolean {
  if (!subscription.anchor) return false;
  const at = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };
  return entries.every(entry => {
    // The schedule only runs forward from its anchor, which may be in the future.
    const anchor = at(subscription.anchor!), end = at(entry.day);
    const years = Math.max(0, anchor.getFullYear() - end.getFullYear() + 1);
    // Whole weeks, so a weekly charge keeps its weekday.
    if (subscription.cadence === "weekly") anchor.setDate(anchor.getDate() - 371 * years);
    else anchor.setFullYear(anchor.getFullYear() - years);
    end.setDate(end.getDate() + 5);
    return chargeDays(anchor, subscription.cadence, anchor, end).some(day => dayDistance(day, entry.day) <= 5);
  });
}

const MOVING = /^(from|to|de|para)\s|\b(transfer|transfer[eê]ncia|top.?up|vault|pocket|savings|poupan[cç]a|cofre|fundos?|funds?)\b/iu;

const REFUND = /\b(refund\p{L}*|reversal|chargeback|reembols\p{L}*|devolu[cç]\p{L}*|estorno\p{L}*|rembours\p{L}*|r[uü]ckerstattung|erstattung|gutschrift|rimborso|terugbetaling|zwrot)(?!\p{L})/giu;

/** An expense already recorded, whatever its source. */
export interface TidyPurchase { day: string; amount: number; currency: string; description: string; categoryId: string | null; subscription: string | null }

/**
 * The purchase each of these may be money back from: the newest one with the
 * same name, on or before that day, of at least that much. A part of it can
 * come back, never more than it cost. The newest entry's is the one shown.
 */
function refundOf(entries: readonly TidyEntry[], purchases: readonly TidyPurchase[]): Question | null {
  const [{ description }] = entries;
  const words = sameWords(description), bare = sameWords(description.replace(REFUND, " "));
  const said = bare !== words;
  const same = words === "" ? [] : purchases.filter(p => p.amount < 0 && (sameWords(p.description) === words || (said && bare !== "" && namesEachOther(p.description, bare))));
  const found = entries.map(e => same.filter(p => p.currency === e.currency && p.day <= e.day && -p.amount >= e.amount - 0.005).sort((a, b) => b.day.localeCompare(a.day))[0]);
  if (found.every(Boolean)) return { ask: "refund", day: found[0].day, categoryId: found[0].categoryId, subscription: found[0].subscription };
  return said ? { ask: "refund", day: null, categoryId: null, subscription: null } : null;
}

/** What still has no answer, by name, the ones with something to propose first. */
export function tidyGroups(entries: readonly TidyEntry[], subscriptions: readonly TidySubscription[], purchases: readonly TidyPurchase[] = []): TidyGroup[] {
  const byName = new Map<string, TidyEntry[]>();
  for (const entry of entries) {
    if (entry.amount === 0) continue;
    // A movement the bank did not name says nothing about another one.
    const key = `${nameKey(entry) || entry.id}|${entry.currency}`;
    byName.set(key, [...(byName.get(key) ?? []), entry]);
  }

  const groups: TidyGroup[] = [];
  const add = (found: TidyEntry[], question?: Question) => {
    if (found.length === 0) return;
    const sorted = [...found].sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id));
    const [{ amount, description, currency }] = sorted;
    const kind = directionKind(amount), pace = paceOf(sorted.map(e => e.day));
    groups.push({
      description, kind, currency, entries: sorted, cadence: pace,
      total: sorted.reduce((cents, e) => cents + Math.round(e.amount * 100), 0) / 100,
      question: question
        ?? (MOVING.test(description) ? { ask: "own" }
        : kind === "expense" && pace && sorted.every(e => fitsPrice(e.amount, Math.abs(amount))) ? { ask: "create", cadence: pace }
        : (kind === "income" && refundOf(sorted, purchases)) || { ask: "category" }),
    });
  };

  for (const found of byName.values()) {
    let rest = found;
    // One shop can charge for several subscriptions, each at its own price.
    if (found[0].amount < 0 && sameWords(found[0].description)) for (const s of subscriptions) {
      const priced = rest.filter(e => e.currency === s.currency && fitsPrice(e.amount, s.amount));
      if (priced.length === 0 || !(namesEachOther(s.name, found[0].description) || (paceOf(priced.map(e => e.day)) !== null && onSchedule(priced, s)))) continue;
      add(priced, { ask: "subscription", id: s.id, name: s.name });
      rest = rest.filter(e => !priced.includes(e));
    }
    add(rest);
  }
  const order = { subscription: 0, create: 1, refund: 2, own: 3, category: 4 };
  return groups.sort((a, b) => order[a.question.ask] - order[b.question.ask] || b.entries.length - a.entries.length || b.entries[0].day.localeCompare(a.entries[0].day) || a.description.localeCompare(b.description));
}

/** How an earlier entry was answered. `subscription` only while it is active. */
export interface EarlierAnswer { amount: number; description: string; own: boolean; /** Said to be a refund, and of which category. */ refund?: { categoryId: string | null } | null; subscription: { id: string; amount: number; currency: string; categoryId: string | null } | null }
export interface UsualAnswer { own: boolean; refund: { categoryId: string | null } | null; subscription: { id: string; categoryId: string | null } | null }

/**
 * What the person said last about each name, for new movements with that name.
 * `earlier` is newest first. A subscription is only repeated at its own price:
 * the same shop may be charging for something else.
 */
export function usualAnswer(movement: { amount: number; description: string; currency: string }, earlier: readonly EarlierAnswer[]): UsualAnswer {
  const key = nameKey(movement);
  const same = key ? earlier.filter(e => nameKey(e) === key) : [];
  const found = same.find(e => e.subscription && e.subscription.currency === movement.currency && fitsPrice(movement.amount, e.subscription.amount))?.subscription;
  if (same[0]?.own) return { own: true, refund: null, subscription: null };
  if (same[0]?.refund) return { own: false, refund: same[0].refund, subscription: null };
  return { own: false, refund: null, subscription: found ? { id: found.id, categoryId: found.categoryId } : null };
}
