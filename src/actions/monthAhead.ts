"use server";
import { requireServerSession } from "./requestSession";

import { db } from "@/db/client";
import { subscriptionCharges, subscriptions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { sumInBase } from "@/lib/fx";
import { chargesUntil, daysLeftInMonth, endOfMonth, monthAhead, type MonthAhead } from "@/lib/accounting/monthAhead";
import { isCadence } from "@/lib/accounting/subscriptions";
import { dayKey, sameCharge } from "@/lib/accounting/subscriptionCharges";
import { listBillOccurrences } from "./bills";
import { getBudgetsLeft } from "./budgets";
import { listExpected } from "./expected";
import { getRates } from "./fx";
import { getBaseCurrency } from "./settings";

/**
 * What is due to leave and to arrive between today and the end of the month,
 * in the base currency: subscriptions by the charges that fall in it, bills by
 * what is still to pay of those due in it or late, budgets by what they have left, and money coming in by what is dated
 * inside it — or overdue, since it has not arrived yet either.
 */
export async function getMonthAhead(): Promise<MonthAhead> {
  await requireServerSession();
  const today = new Date();
  const end = endOfMonth(today);
  const [rows, answered, bills, budgets, expected, rates, base] = await Promise.all([
    db.select().from(subscriptions).where(eq(subscriptions.isBill, false)),
    db.select({ id: subscriptionCharges.subscriptionId, dueOn: subscriptionCharges.dueOn }).from(subscriptionCharges),
    listBillOccurrences(),
    getBudgetsLeft(),
    listExpected(),
    getRates(),
    getBaseCurrency(),
  ]);

  // A charge already answered has left, or is not coming: today's would be
  // counted once as an expense and again as still to pay.
  const charges = rows.flatMap((r) => {
    const cadence = isCadence(r.cadence) ? r.cadence : "monthly";
    return chargesUntil({ cadence, nextChargeAt: r.nextChargeAt, active: r.active }, today, end)
      .filter((day) => !answered.some((c) => c.id === r.id && sameCharge(c.dueOn, dayKey(day), cadence)))
      .map(() => ({ amount: Number(r.amount), currency: r.currency }));
  });
  const out = sumInBase(charges, rates, base);

  // The next instalment is listed even when it falls after this month.
  const due = bills.filter((b) => b.remaining > 0 && b.dueOn <= dayKey(end));
  const toPay = sumInBase(due.map((b) => ({ amount: b.remaining, currency: b.currency })), rates, base);

  const days = daysLeftInMonth(today);
  const arriving = expected.rows.filter((r) => r.inDays !== null && r.inDays <= days);
  const coming = sumInBase(
    arriving.map((r) => ({ amount: r.remaining, currency: r.currency })),
    rates,
    base
  );

  return monthAhead({
    end,
    subscriptions: { total: out.total, count: charges.length },
    bills: { total: toPay.total, count: due.length },
    budgets: budgets,
    comingIn: { total: coming.total, count: arriving.length },
    unconverted: out.unconverted.length + toPay.unconverted.length + coming.unconverted.length + budgets.unconverted,
  });
}
