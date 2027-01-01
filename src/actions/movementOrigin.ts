// Internal database helper; no "use server" directive, so this is not a callable endpoint.
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, expectedArrivals, expectedMoney, subscriptionCharges, transactions } from "@/db/schema";

type Store = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Arrival = typeof expectedArrivals.$inferSelect;

/** On the audit log: a charge whose expense was deleted. */
export const CHARGE_REOPENED = "subscription_charge_reopened";

/**
 * What a movement answered is a question again once the movement is gone.
 *
 * A subscription charge whose expense was deleted stayed answered, pointing at
 * nothing, and was never asked about again. A skipped charge points at no
 * movement and a bill counts its own payments, so neither is touched.
 *
 * The trace left behind is what stops it from being recorded by itself again:
 * somebody took that expense out.
 */
export async function reopenCharges(store: Store, transactionIds: readonly string[]) {
  if (!transactionIds.length) return;
  const reopened = await store.delete(subscriptionCharges).where(and(
    inArray(subscriptionCharges.transactionId, [...transactionIds]), inArray(subscriptionCharges.status, ["recorded", "automatic", "matched"])
  )).returning({ subscriptionId: subscriptionCharges.subscriptionId, dueOn: subscriptionCharges.dueOn });
  if (reopened.length) await store.insert(auditLog).values(reopened.map(({ subscriptionId, dueOn }) => ({
    entityType: "subscription", entityId: subscriptionId, action: CHARGE_REOPENED, details: JSON.stringify({ dueOn }),
  })));
}

/** An income that is not the arrival of something expected. Says nothing about the money expected. */
export const settlesNothingExpected = sql`not exists (select 1 from ${expectedArrivals} where ${expectedArrivals.transactionId} = ${transactions.id})`;

/** Expected money as it stood before this arrival, which is then forgotten. The caller holds the row's lock. */
export async function forgetArrival(store: Store, arrival: Arrival) {
  const [row] = await store.select().from(expectedMoney).where(eq(expectedMoney.id, arrival.expectedId));
  const before = arrival.closed ? (JSON.parse(arrival.closed) as { received: string; extra: string; nextAt: string | null; occurrencesRemaining?: number | null }) : null;
  await store.update(expectedMoney).set(before
    ? { received: before.received, extra: before.extra, nextAt: before.nextAt ? new Date(before.nextAt) : null, occurrencesRemaining: before.occurrencesRemaining, settledAt: null, updatedAt: new Date() }
    : { received: (Number(row.received) - Number(arrival.amount)).toFixed(2), updatedAt: new Date() }
  ).where(eq(expectedMoney.id, arrival.expectedId));
  await store.delete(expectedArrivals).where(eq(expectedArrivals.id, arrival.id));
}

/** The latest arrival of something, which is the only one that can be taken back: each was worked out from the one before. */
export async function latestArrival(store: Store, expectedId: string): Promise<Arrival | undefined> {
  const [latest] = await store.select().from(expectedArrivals).where(eq(expectedArrivals.expectedId, expectedId))
    .orderBy(desc(expectedArrivals.createdAt), desc(expectedArrivals.id)).limit(1);
  return latest;
}

/**
 * Expects again what these incomes had settled, latest first.
 *
 * Called before the incomes are locked, because recording and undoing an
 * arrival lock the expected money first. An income with a later arrival after
 * it that stays is left as it was: that later one was counted on top of it.
 */
export async function expectAgain(store: Store, transactionIds: readonly string[]) {
  if (!transactionIds.length) return;
  const linked = await store.selectDistinct({ id: expectedArrivals.expectedId }).from(expectedArrivals)
    .where(inArray(expectedArrivals.transactionId, [...transactionIds]));
  if (!linked.length) return;
  const locked = await store.select({ id: expectedMoney.id }).from(expectedMoney)
    .where(inArray(expectedMoney.id, linked.map(row => row.id))).orderBy(asc(expectedMoney.id)).for("update");
  const going = new Set(transactionIds);
  for (const { id } of locked) {
    let latest = await latestArrival(store, id);
    while (latest?.transactionId && going.has(latest.transactionId)) {
      await forgetArrival(store, latest);
      latest = await latestArrival(store, id);
    }
  }
}
