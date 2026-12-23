// Internal server helper, deliberately not a callable "use server" module.
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { subscriptions } from "@/db/schema";
import { chargesUntil } from "@/lib/accounting/monthAhead";
import { isCadence } from "@/lib/accounting/subscriptions";
import { localDay } from "@/lib/calendar/localDay";
import { spendingTotals } from "@/lib/spending/analyse";
import { listBillOccurrences } from "./bills";
import { requireServerSession } from "./requestSession";
import { getSpendingAnalysis } from "./spending";

export interface PlannedPayment { id: string; day: string; name: string; amount: number; currency: string }

/**
 * A month by day: what was recorded, what went out each day (the reports' own
 * sum), and the payments still to come. Planned ones start tomorrow; today's are
 * already asked about as charges to confirm, and none is ever added to a total.
 */
export async function getMonthCalendar(month: string, now = new Date()) {
  await requireServerSession();
  const today = localDay(now);
  const [year, number] = month.split("-").map(Number);
  const [{ rows, baseCurrency, unconverted }, plans, bills] = await Promise.all([
    getSpendingAnalysis(),
    db.select().from(subscriptions).where(and(eq(subscriptions.isBill, false), eq(subscriptions.active, true))),
    listBillOccurrences(),
  ]);

  const days = new Map<string, typeof rows>();
  for (const row of rows) {
    const day = row.date.slice(0, 10);
    if (day.startsWith(month)) days.set(day, [...(days.get(day) ?? []), row]);
  }

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const first = new Date(year, number - 1, 1);
  const from = first > tomorrow ? first : tomorrow;
  const end = new Date(year, number, 0, 23, 59, 59, 999);
  const planned: PlannedPayment[] = [
    ...(from > end ? [] : plans.flatMap(plan => chargesUntil({ cadence: isCadence(plan.cadence) ? plan.cadence : "monthly", nextChargeAt: plan.nextChargeAt, active: true }, from, end)
      .map(date => ({ id: `${plan.id}:${localDay(date)}`, day: localDay(date), name: plan.name, amount: Number(plan.amount), currency: plan.currency })))),
    ...bills.filter(bill => bill.remaining > 0 && bill.dueOn > today && bill.dueOn.startsWith(month))
      .map(bill => ({ id: `${bill.billId}:${bill.dueOn}`, day: bill.dueOn, name: bill.name, amount: bill.remaining, currency: bill.currency })),
  ].sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));

  return {
    today, currency: baseCurrency, unconverted, planned,
    days: new Map([...days].map(([day, list]) => [day, { rows: list.sort((a, b) => b.date.localeCompare(a.date)), spent: spendingTotals(list).spent }])),
  };
}
