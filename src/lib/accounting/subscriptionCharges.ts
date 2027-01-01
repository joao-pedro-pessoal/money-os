/**
 * What happens to a subscription's charge on the day it falls due.
 *
 * The owner asked for it to be recorded by itself (1 January 2027). The same
 * charge usually reaches the ledger a second way too — a bank, a statement, a
 * quick entry — so `decideCharge` records only what nothing else will bring:
 * an expense already there answers the charge, an account read from a bank
 * waits for the bank's own movement, and whatever is in doubt is still asked.
 * `duplicateOf` covers the other order, a statement that arrives afterwards.
 *
 * Dates are calendar days in the server's local time, the same reading
 * `nextCharge` uses, so "due today" here and on the subscriptions page agree.
 */
import type { Cadence } from "./subscriptions";
import { localDay } from "../calendar/localDay";

/** How far back an unanswered charge is still proposed. */
export const LOOKBACK_DAYS = 31;

/** A day as YYYY-MM-DD in local time. */
export function dayKey(date: Date): string {
  return localDay(date);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Every charge day from the anchor onwards that lands between `from` and `to`,
 * both inclusive.
 *
 * Month steps clamp to the month's last day but keep the anchor's day, so a
 * charge on the 31st is on 28 February and back on 31 March — the rule
 * `nextCharge` settled on.
 */
export function chargeDays(
  anchor: Date,
  cadence: Cadence | "once",
  from: Date,
  to: Date,
  { occurrences, endsOn }: ChargeScheduleEnd = {}
): string[] {
  const first = startOfDay(from);
  const last = startOfDay(to);
  const anchorDay = anchor.getDate();
  const days: string[] = [];
  let current = startOfDay(anchor);
  let step = 0;

  const maxOccurrences = cadence === "once" ? 1 : occurrences ?? 5000;
  for (; current <= last && step < maxOccurrences; ) {
    if (endsOn && dayKey(current) > endsOn) break;
    if (current >= first) days.push(dayKey(current));
    step++;
    if (step === maxOccurrences) break;
    if (cadence === "weekly") {
      current = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 7 * step);
    } else {
      const months = (cadence === "monthly" ? 1 : cadence === "quarterly" ? 3 : 12) * step;
      const y = anchor.getFullYear();
      const m = anchor.getMonth() + months;
      const lastDay = new Date(y, m + 1, 0).getDate();
      current = new Date(y, m, Math.min(anchorDay, lastDay));
    }
  }
  return days;
}

/** Under half a period apart, two charge days are the same charge. */
export const NEAR_DAYS: Record<Cadence, number> = { weekly: 4, monthly: 15, quarterly: 45, yearly: 180 };

/** Whole days since the epoch for a YYYY-MM-DD, for comparing days apart. */
function dayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

interface ChargeScheduleEnd {
  /** Total instalments from the anchor, including the first day. */
  occurrences?: number | null;
  /** Inclusive calendar day in YYYY-MM-DD format. */
  endsOn?: string | null;
}

export interface ChargeSubscription extends ChargeScheduleEnd {
  id: string;
  name: string;
  amount: number;
  currency: string;
  cadence: Cadence | "once";
  active: boolean;
  /** The anchor date. Without one there is no day to propose on. */
  nextChargeAt: Date | null;
  createdAt: Date;
}

export interface PendingCharge {
  subscriptionId: string;
  dueOn: string;
}

/**
 * The charges waiting for an answer, oldest first.
 *
 * Only active commitments with a date and only days that have arrived.
 * Finite commitments keep unanswered instalments from their stated start.
 * Open-ended subscriptions keep their existing lookback and creation cutoff.
 * `handled` holds "subscriptionId|dueOn" for every charge already answered.
 */
export function pendingCharges(
  subs: readonly ChargeSubscription[],
  handled: ReadonlySet<string>,
  today: Date,
  lookbackDays: number = LOOKBACK_DAYS
): PendingCharge[] {
  const windowStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - lookbackDays);
  const answered = new Map<string, number[]>();
  for (const key of handled) {
    const [id, day] = key.split("|");
    if (!id || !day) continue;
    answered.set(id, [...(answered.get(id) ?? []), dayNumber(day)]);
  }
  const out: PendingCharge[] = [];
  for (const s of subs) {
    if (!s.active || !s.nextChargeAt || Number.isNaN(s.nextChargeAt.getTime())) continue;
    const created = startOfDay(s.createdAt);
    const finite = s.cadence === "once" || s.occurrences != null || s.endsOn != null;
    const from = finite ? s.nextChargeAt : created > windowStart ? created : windowStart;
    const answers = answered.get(s.id) ?? [];
    if (s.cadence === "once" && answers.length > 0) continue;
    const near = s.cadence === "once" ? 0 : NEAR_DAYS[s.cadence];
    for (const dueOn of chargeDays(s.nextChargeAt, s.cadence, from, today, s)) {
      // An answer a few days away is this same charge under an older date: the
      // subscription's day was edited after it was answered. Proposing it again
      // would let it be recorded twice.
      const day = dayNumber(dueOn);
      if (!answers.some((d) => Math.abs(d - day) < near)) {
        out.push({ subscriptionId: s.id, dueOn });
      }
    }
  }
  return out.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

export interface LedgerExpense {
  id: string;
  date: Date;
  /** Signed as stored: an expense is negative. */
  amount: number;
  currency: string;
  accountId: string;
  type: string;
  description: string | null;
  merchant: string | null;
}

/** How many days either side of the due day an existing expense may sit. */
export const MATCH_DAYS = 5;

/**
 * The expense already in the ledger that is most likely this charge, or null.
 *
 * Same currency, an amount within 10% (prices move, card fees round), within
 * five days of the due day, on the subscription's account when it names one,
 * and not already claimed by another charge. Among several, one whose text
 * mentions the subscription wins, then the nearest in time. It is a suggestion
 * shown beside the proposal, never a decision taken for the person.
 */
export function likelyMatch(
  charge: { name: string; amount: number; currency: string; accountId: string | null; dueOn: string },
  ledger: readonly LedgerExpense[],
  claimed: ReadonlySet<string>
): LedgerExpense | null {
  const [y, m, d] = charge.dueOn.split("-").map(Number);
  const due = new Date(y, m - 1, d).getTime();
  const tolerance = Math.max(0.01, charge.amount * 0.1);
  const name = charge.name.trim().toLowerCase();

  const candidates = ledger
    .filter((t) => t.type === "expense" && !claimed.has(t.id))
    .filter((t) => t.currency === charge.currency)
    .filter((t) => charge.accountId === null || t.accountId === charge.accountId)
    .filter((t) => Math.abs(Math.abs(t.amount) - charge.amount) <= tolerance)
    .map((t) => {
      const day = startOfDay(t.date).getTime();
      const distance = Math.round(Math.abs(day - due) / 86_400_000);
      const text = `${t.merchant ?? ""} ${t.description ?? ""}`.toLowerCase();
      return { t, distance, named: name.length > 0 && text.includes(name) };
    })
    .filter((c) => c.distance <= MATCH_DAYS)
    .sort((a, b) => Number(b.named) - Number(a.named) || a.distance - b.distance);

  return candidates[0]?.t ?? null;
}

/**
 * Where the movements of the account a charge goes to come from.
 *  - "hand": nothing else writes there, so the charge is ours to record.
 *  - "bank": a bank is read into it, and will bring the charge.
 *  - "other": no account, another currency, a platform, or a bank whose access
 *    ended and may yet bring everything at once. Only the person knows.
 */
export type ChargeSource = "hand" | "bank" | "other";

export type ChargeDecision = "record" | "match" | "wait" | "ask";

/** What to do about one charge that has fallen due and has no answer. */
export function decideCharge(charge: {
  dueOn: string;
  /** First day recorded without asking, or null while the person has it off. */
  since: string | null;
  today: string;
  source: ChargeSource;
  /** An expense like it is already there; "named" when it also says whose it is. */
  found: "named" | "alike" | null;
  /** It was answered once and the expense was then deleted: that was a decision. */
  reopened: boolean;
}): ChargeDecision {
  const { dueOn, since, today, source, found, reopened } = charge;
  if (since === null || dueOn < since || reopened) return "ask";
  if (found) return found === "named" ? "match" : "ask";
  if (source === "bank") return dayNumber(today) - dayNumber(dueOn) <= MATCH_DAYS ? "wait" : "ask";
  return source === "hand" ? "record" : "ask";
}

/** Whether an answer on `a` and a charge due on `b` are the same charge. */
export function sameCharge(a: string, b: string, cadence: Cadence): boolean {
  return Math.abs(dayNumber(a) - dayNumber(b)) < NEAR_DAYS[cadence];
}

/**
 * The movement a bank or a statement brought for a charge that had already been
 * recorded by itself, or null.
 *
 * One that names the subscription may be in any account and cost a little more
 * or less. One that does not ("NFLX.COM") has to be in the same account, for
 * the same cents: then the two expenses are one payment written twice.
 */
export function duplicateOf(
  recorded: LedgerExpense & { name: string },
  arrived: readonly (LedgerExpense & { named: boolean })[],
  claimed: ReadonlySet<string>
): LedgerExpense | null {
  const cents = (n: number) => Math.round(Math.abs(n) * 100);
  const charge = { name: recorded.name, amount: Math.abs(recorded.amount), currency: recorded.currency, accountId: null, dueOn: dayKey(recorded.date) };
  return likelyMatch(charge, arrived.filter((t) => t.named), claimed)
    ?? likelyMatch(charge, arrived.filter((t) => t.accountId === recorded.accountId && cents(t.amount) === cents(recorded.amount)), claimed);
}
