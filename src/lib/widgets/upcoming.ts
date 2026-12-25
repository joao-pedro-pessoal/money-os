import { chargesUntil } from "../accounting/monthAhead";
import type { Cadence } from "../accounting/subscriptions";
import { dayKey } from "../ui/phoneSummary";

/** One thing about to leave, as the "To pay" widget lists it, in its own currency. */
export interface UpcomingPayment {
  name: string;
  /** The day it is due, as YYYY-MM-DD. */
  on: string;
  amount: number;
  currency: string;
}

export interface UpcomingBill {
  name: string;
  dueOn: string;
  remaining: number;
  currency: string;
}

export interface UpcomingSubscription {
  id: string;
  name: string;
  amount: number;
  currency: string;
  cadence: Cadence;
  active: boolean;
  nextChargeAt: Date | null;
}

/**
 * What is due from today to `days` ahead, soonest first: every bill with
 * something still to pay, late ones included, and the next charge of each
 * active subscription.
 *
 * `answered` holds `subscriptionId|day` for charges already recorded, matched
 * or skipped, so today's gym fee leaves the list once it is confirmed. A
 * subscription charge from an earlier day is not here: it probably left the
 * account already, and Alerts asks about it.
 *
 * A forecast. Nothing here is added to a total, so nothing is converted.
 */
export function upcomingPayments(
  bills: readonly UpcomingBill[],
  subscriptions: readonly UpcomingSubscription[],
  answered: ReadonlySet<string>,
  today: Date,
  days = 31
): UpcomingPayment[] {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 23, 59, 59, 999);
  const last = dayKey(end);
  const due: UpcomingPayment[] = bills
    .filter((b) => b.remaining > 0 && b.dueOn <= last)
    .map((b) => ({ name: b.name, on: b.dueOn, amount: b.remaining, currency: b.currency }));
  for (const s of subscriptions) {
    const next = chargesUntil(s, today, end).map(dayKey).find((day) => !answered.has(`${s.id}|${day}`));
    if (next) due.push({ name: s.name, on: next, amount: s.amount, currency: s.currency });
  }
  return due.sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name));
}
