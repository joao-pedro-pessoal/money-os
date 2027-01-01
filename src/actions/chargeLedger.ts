// Internal: what answering a subscription's charge writes. Never a Server Action.
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { db } from "@/db/client";
import { accounts, auditLog, bankConnections, bankMovementLinks, billPayments, categories, subscriptionCharges, subscriptions, transactions } from "@/db/schema";
import { isCadence } from "@/lib/accounting/subscriptions";
import { sameCharge } from "@/lib/accounting/subscriptionCharges";
import { ENTRY_USES, type Store } from "./bankingImport";
import { movementsInBalance } from "./importBalance";

type Inside = Parameters<Parameters<typeof db.transaction>[0]>[0];

const ANSWERED = "This charge was already answered.";

async function lockSubscription(store: Store, subscriptionId: string) {
  const [sub] = await store.select().from(subscriptions).where(and(eq(subscriptions.id, subscriptionId), eq(subscriptions.isBill, false))).for("update");
  if (!sub) throw new Error("Subscription not found.");
  if (!sub.active) throw new Error("This subscription was cancelled. Reload before recording a charge.");
  return sub;
}

/** Nobody is looking, so an answer given meanwhile a few days away counts too. */
async function refuseNear(store: Store, sub: typeof subscriptions.$inferSelect, dueOn: string) {
  const answers = await store.select({ dueOn: subscriptionCharges.dueOn }).from(subscriptionCharges).where(eq(subscriptionCharges.subscriptionId, sub.id));
  const cadence = isCadence(sub.cadence) ? sub.cadence : "monthly";
  if (answers.some((c) => sameCharge(c.dueOn, dueOn, cadence))) throw new Error(ANSWERED);
}

/**
 * Records the charge as an expense, once.
 *
 * The charge row is written first, inside the same database transaction, and
 * its unique (subscription, day) pair is the guard: a double tap, a reload or a
 * second device finds it already there and creates nothing.
 */
export async function recordCharge(store: Store, { subscriptionId, dueOn, accountId, amount, date, automatic = false }: {
  subscriptionId: string; dueOn: string; accountId: string; amount: number; date: Date; automatic?: boolean;
}): Promise<string> {
  // The account first, the order a bank import takes them in.
  const [account] = await store.select().from(accounts).where(eq(accounts.id, accountId)).for("update");
  const sub = await lockSubscription(store, subscriptionId);
  if (!account?.active) throw new Error("Choose an active account.");
  if (automatic) await refuseNear(store, sub, dueOn);

  const [charge] = await store
    .insert(subscriptionCharges)
    .values({ subscriptionId, dueOn, status: automatic ? "automatic" : "recorded" })
    .onConflictDoNothing()
    .returning();
  if (!charge) throw new Error(ANSWERED);

  let categoryId = sub.categoryId;
  if (categoryId) {
    const [category] = await store.select().from(categories).where(eq(categories.id, categoryId));
    if (!category || category.kind !== "expense") categoryId = null;
  }

  const [inserted] = await store
    .insert(transactions)
    .values({
      accountId,
      type: "expense",
      // Typed in the account's currency, like every manual expense.
      amount: String(-Math.abs(amount)),
      currency: account.currency,
      date,
      categoryId,
      merchant: sub.name,
      description: `${sub.name} (subscription)`,
      isRecurring: true,
      source: "manual",
    })
    .returning();

  await store
    .update(accounts)
    .set({ balance: sql`${accounts.balance} + ${-Math.abs(amount)}`, updatedAt: new Date() })
    .where(eq(accounts.id, accountId));
  await store.update(subscriptionCharges).set({ transactionId: inserted.id }).where(eq(subscriptionCharges.id, charge.id));
  await store.insert(auditLog).values({
    entityType: "subscription",
    entityId: subscriptionId,
    action: "subscription_charge_recorded",
    details: JSON.stringify({ dueOn, amount, currency: account.currency, transactionId: inserted.id, ...(automatic ? { automatic } : {}) }),
  });
  return inserted.id;
}

/** Says that an expense already in the ledger is this charge. */
export async function matchCharge(store: Store, { subscriptionId, dueOn, transactionId, automatic = false }: {
  subscriptionId: string; dueOn: string; transactionId: string; automatic?: boolean;
}): Promise<void> {
  const sub = await lockSubscription(store, subscriptionId);
  if (automatic) await refuseNear(store, sub, dueOn);
  // The expense may have been deleted since the page was drawn.
  const [expense] = await store
    .select({ id: transactions.id, categoryId: transactions.categoryId })
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.type, "expense"), lt(transactions.amount, "0"))).for("update");
  if (!expense) throw new Error("That expense is no longer there. Reload and choose again.");
  const [claimed] = await store.select({ id: subscriptionCharges.id }).from(subscriptionCharges).where(eq(subscriptionCharges.transactionId, expense.id));
  const [billLink] = await store.select({ id: billPayments.transactionId }).from(billPayments).where(eq(billPayments.transactionId, expense.id));
  if (claimed || billLink) throw new Error("That expense already answers another subscription charge. Reload and choose again.");
  await store.update(transactions).set({ isRecurring: true, categoryId: expense.categoryId ?? sub.categoryId }).where(eq(transactions.id, expense.id));
  await answerCharge(store, { subscriptionId, dueOn, status: "matched", transactionId, automatic });
}

/** Says that this charge did not happen. */
export async function skipCharge(store: Store, subscriptionId: string, dueOn: string): Promise<void> {
  await lockSubscription(store, subscriptionId);
  await answerCharge(store, { subscriptionId, dueOn, status: "skipped", transactionId: null });
}

async function answerCharge(store: Store, { automatic, ...charge }: { subscriptionId: string; dueOn: string; status: "matched" | "skipped"; transactionId: string | null; automatic?: boolean }) {
  const [row] = await store.insert(subscriptionCharges).values(charge).onConflictDoNothing().returning();
  if (!row) throw new Error(ANSWERED);
  await store.insert(auditLog).values({
    entityType: "subscription",
    entityId: charge.subscriptionId,
    action: charge.status === "matched" ? "subscription_charge_matched" : "subscription_charge_skipped",
    details: JSON.stringify({ dueOn: charge.dueOn, transactionId: charge.transactionId, ...(automatic ? { automatic } : {}) }),
  });
}

/**
 * Puts the movement a bank or a statement brought in the place of the expense
 * recorded by itself for the same charge, so that it counts once.
 *
 * False, with nothing changed, when that expense was put to another use (a tag,
 * a refund, tied to a bank movement): the person has worked with it since.
 */
export async function replaceAutomatic(store: Store, chargeId: string, arrivedId: string): Promise<boolean> {
  const [charge] = await store.select().from(subscriptionCharges).where(and(eq(subscriptionCharges.id, chargeId), eq(subscriptionCharges.status, "automatic"))).for("update");
  if (!charge?.transactionId || charge.transactionId === arrivedId) return false;
  const rows = await store.select().from(transactions).where(inArray(transactions.id, [charge.transactionId, arrivedId])).orderBy(transactions.id).for("update");
  const old = rows.find((r) => r.id === charge.transactionId), arrived = rows.find((r) => r.id === arrivedId);
  if (!old || !arrived || [old, arrived].some((r) => r.type !== "expense" || Number(r.amount) >= 0) || old.currency !== arrived.currency) return false;

  for (const column of [...ENTRY_USES, bankMovementLinks.transactionId]) {
    const uses = await store.select({ id: column }).from(column.table).where(eq(column, old.id));
    if (uses.length > (column === subscriptionCharges.transactionId ? 1 : 0)) return false;
  }
  const [claimed] = await store.select({ id: subscriptionCharges.id }).from(subscriptionCharges).where(eq(subscriptionCharges.transactionId, arrivedId));
  if (claimed) return false;

  // The account paid once. It gets the recorded amount back; where the arrived
  // movement is not itself part of the balance, it is charged that one instead.
  // A balance that follows the bank already is what the bank says.
  const [followed] = await store.select({ id: bankConnections.id }).from(bankConnections).where(and(eq(bankConnections.accountId, old.accountId), eq(bankConnections.keepBalance, true)));
  if (!followed) {
    const instead = old.accountId === arrived.accountId && (await movementsInBalance(store as Inside, [arrived])).length === 0;
    await store.update(accounts).set({ balance: sql`${accounts.balance} - ${old.amount}::numeric + ${instead ? arrived.amount : "0"}::numeric`, updatedAt: new Date() }).where(eq(accounts.id, old.accountId));
  }
  await store.delete(subscriptionCharges).where(eq(subscriptionCharges.id, charge.id));
  await store.delete(transactions).where(eq(transactions.id, old.id));
  await store.insert(subscriptionCharges).values({ subscriptionId: charge.subscriptionId, dueOn: charge.dueOn, status: "matched", transactionId: arrivedId });
  // Only when it changes something: an import tells by this whether anyone touched its entry.
  if (!arrived.isRecurring || (arrived.categoryId === null && old.categoryId !== null))
    await store.update(transactions).set({ isRecurring: true, categoryId: arrived.categoryId ?? old.categoryId }).where(eq(transactions.id, arrivedId));
  await store.insert(auditLog).values({
    entityType: "subscription", entityId: charge.subscriptionId, action: "subscription_charge_replaced",
    details: JSON.stringify({ dueOn: charge.dueOn, transactionId: arrivedId, recorded: Number(old.amount), arrived: Number(arrived.amount), currency: old.currency }),
  });
  return true;
}
