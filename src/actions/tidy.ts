"use server";
import { cache } from "react";
import { requireServerSession } from "./requestSession";
import { db } from "@/db/client";
import { auditLog, billPayments, categories, subscriptionCharges, subscriptions, transactions, transfers } from "@/db/schema";
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { DEFAULT_EXPENSE_CATEGORIES } from "@/db/defaultCategories";
import { localDay } from "@/lib/calendar/localDay";
import { isCadence } from "@/lib/accounting/subscriptions";
import { nameKey, paceOf, tidyGroups, type TidyEntry, type TidyGroup, type TidyPurchase } from "@/lib/banking/tidy";
import { manualDate, ManualEntryError } from "@/lib/money/manualEntry";
import type { ManualEntryResult } from "@/lib/money/manualRequest";
import { manualEntryResult } from "./manualRequest";
import { settlesNothingExpected } from "./movementOrigin";
import { claimCharges, type Store } from "./bankingImport";

const GONE = "Something here changed. Reload the page and try again.";

/**
 * What came from a bank and has no answer yet: no category, not a charge of a
 * subscription, not the person's own money moving, and not settling something.
 */
const UNSORTED = and(
  eq(transactions.source, "bank"), inArray(transactions.type, ["income", "expense"]), isNull(transactions.categoryId),
  eq(transactions.isRecurring, false), isNull(transactions.cashbackForId), ne(transactions.amount, "0"),
  sql`not exists (select 1 from ${subscriptionCharges} where ${subscriptionCharges.transactionId} = ${transactions.id})`,
  sql`not exists (select 1 from ${billPayments} where ${billPayments.transactionId} = ${transactions.id})`,
  settlesNothingExpected,
);
/** Marked as the person's own money. A recorded transfer has two sides and is not this. */
const OWN = and(
  eq(transactions.source, "bank"), eq(transactions.type, "transfer"),
  sql`not exists (select 1 from ${transfers} where ${transactions.id} in (${transfers.fromTransactionId}, ${transfers.toTransactionId}))`,
);

const COLUMNS = { id: transactions.id, date: transactions.date, amount: transactions.amount, currency: transactions.currency, accountId: transactions.accountId, description: transactions.description };
const toEntry = (row: { id: string; date: Date; amount: string; currency: string; accountId: string; description: string | null }): TidyEntry =>
  ({ ...row, day: row.date.toISOString().slice(0, 10), amount: Number(row.amount), description: row.description ?? "" });

/** Once for each page drawn: Cash Flow asks for its phone and its computer layout. */
const unsorted = cache(async (): Promise<TidyGroup[]> => {
  const [rows, subs] = await Promise.all([
    db.select(COLUMNS).from(transactions).where(UNSORTED).orderBy(desc(transactions.date), desc(transactions.id)),
    db.select().from(subscriptions).where(and(eq(subscriptions.active, true), eq(subscriptions.isBill, false))),
  ]);
  const entries = rows.map(toEntry);
  return tidyGroups(entries, subs.map(s => ({
    id: s.id, name: s.name, amount: Number(s.amount), currency: s.currency, cadence: isCadence(s.cadence) ? s.cadence : "monthly", anchor: s.nextChargeAt && localDay(s.nextChargeAt),
  })), await purchasesBefore(entries.filter(e => e.amount > 0)));
});

/** The expenses money coming in may be a refund of: a year back from the oldest of it is far enough. */
async function purchasesBefore(arrived: TidyEntry[]): Promise<TidyPurchase[]> {
  if (arrived.length === 0) return [];
  const oldest = arrived.map(e => e.day).sort()[0];
  const rows = await db.select({ ...COLUMNS, categoryId: transactions.categoryId, subscription: subscriptions.name }).from(transactions)
    .leftJoin(subscriptionCharges, eq(subscriptionCharges.transactionId, transactions.id))
    .leftJoin(subscriptions, and(eq(subscriptions.id, subscriptionCharges.subscriptionId), eq(subscriptions.isBill, false)))
    .where(and(eq(transactions.type, "expense"), lt(transactions.amount, "0"), gte(transactions.date, new Date(Date.parse(`${oldest}T00:00:00Z`) - 366 * 86_400_000))));
  return rows.map(row => ({ ...toEntry(row), categoryId: row.categoryId, subscription: row.subscription }));
}

/** How many movements wait, and the first names. */
export async function getTidySummary(): Promise<{ movements: number; names: string[]; total: number }> {
  await requireServerSession();
  const groups = await unsorted();
  return { movements: groups.reduce((n, g) => n + g.entries.length, 0), names: groups.slice(0, 2).map(g => g.description).filter(Boolean), total: groups.length };
}

export interface OwnName { description: string; ids: string[] }

export async function getTidy(): Promise<{ groups: TidyGroup[]; own: OwnName[]; categories: { id: string; name: string; kind: string }[] }> {
  await requireServerSession();
  const [groups, ownRows, categoryRows] = await Promise.all([
    unsorted(),
    db.select(COLUMNS).from(transactions).where(OWN).orderBy(desc(transactions.date), desc(transactions.id)),
    db.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories).orderBy(categories.name),
  ]);
  const own = new Map<string, OwnName>();
  for (const entry of ownRows.map(toEntry)) {
    const key = nameKey(entry) || entry.id, found = own.get(key);
    if (found) found.ids.push(entry.id); else own.set(key, { description: entry.description, ids: [entry.id] });
  }
  return { groups, own: [...own.values()], categories: categoryRows };
}

/**
 * One answer for the movements the person was shown.
 *
 * They are read again under lock and have to be waiting still, all of them, so
 * a second tap or another window changes nothing and creates no second
 * subscription. No amount and no balance is ever touched here.
 */
export async function answerTidy(ids: string[], answer: "category" | "refund" | "own" | "subscription" | "create", value = ""): Promise<ManualEntryResult> {
  return manualEntryResult(async () => {
    await db.transaction(async store => {
      const entries = await lock(store, ids, UNSORTED);
      const expense = entries[0].amount < 0;
      if (entries.some(e => e.amount < 0 !== expense)) throw new ManualEntryError(GONE);
      const at = inArray(transactions.id, entries.map(e => e.id));

      if (answer === "category" || (answer === "refund" && !expense)) {
        // Money back from a purchase lowers that category: an expense with a positive amount.
        const kind = expense || answer === "refund" ? "expense" : "income";
        const [category] = await store.select().from(categories).where(eq(categories.id, value));
        if (category?.kind !== kind) throw new ManualEntryError("Choose a category for this transaction type.");
        await store.update(transactions).set({ categoryId: category.id, type: kind }).where(at);
      } else if (answer === "own") {
        await store.update(transactions).set({ type: "transfer" }).where(at);
      } else if (expense && (answer === "subscription" || answer === "create")) {
        const subscription = answer === "create" ? await createFrom(store, entries)
          : (await store.select().from(subscriptions).where(and(eq(subscriptions.id, value), eq(subscriptions.active, true), eq(subscriptions.isBill, false))))[0];
        if (!subscription) throw new ManualEntryError(GONE);
        await claimCharges(store, subscription.id, entries);
        await store.update(transactions).set({ isRecurring: true, categoryId: subscription.categoryId }).where(at);
      } else throw new ManualEntryError(GONE);
      await store.insert(auditLog).values({ entityType: "transaction_batch", entityId: entries[0].id, action: `bank_sorted_${answer}`, details: JSON.stringify({ ids: entries.map(e => e.id), value }) });
    });
    refresh();
  });
}

/** Takes back "it is my own money": these wait for an answer again. */
export async function askAgain(ids: string[]): Promise<ManualEntryResult> {
  return manualEntryResult(async () => {
    await db.transaction(async store => {
      const entries = await lock(store, ids, OWN);
      await store.update(transactions).set({ type: sql`(case when ${transactions.amount} < 0 then 'expense' else 'income' end)::transaction_type` }).where(inArray(transactions.id, entries.map(e => e.id)));
      await store.insert(auditLog).values({ entityType: "transaction_batch", entityId: entries[0].id, action: "bank_sorted_again", details: JSON.stringify({ ids: entries.map(e => e.id) }) });
    });
    refresh();
  });
}

/** These movements, newest first and locked, if every one of them is still in that state. */
async function lock(store: Store, asked: unknown, state: typeof UNSORTED): Promise<TidyEntry[]> {
  const ids = Array.isArray(asked) ? [...new Set(asked.filter((id): id is string => typeof id === "string"))] : [];
  if (ids.length === 0) throw new ManualEntryError(GONE);
  // Locked first: a condition in the same statement could be judged on the row as it was before the wait.
  await store.select({ id: transactions.id }).from(transactions).where(inArray(transactions.id, ids)).orderBy(transactions.id).for("update");
  const rows = await store.select(COLUMNS).from(transactions).where(and(inArray(transactions.id, ids), state)).orderBy(desc(transactions.date), desc(transactions.id));
  if (rows.length !== ids.length) throw new ManualEntryError(GONE);
  return rows.map(toEntry);
}

/** The subscription these payments are, starting from the newest: its price, its day and its account. */
async function createFrom(store: Store, entries: TidyEntry[]) {
  const [newest] = entries, cadence = paceOf(entries.map(e => e.day));
  if (!cadence || !newest.description) throw new ManualEntryError(GONE);
  // The category every account starts with, if the person kept it.
  const usual = DEFAULT_EXPENSE_CATEGORIES.find(name => name === "Subscriptions")!;
  const [category] = await store.select({ id: categories.id }).from(categories).where(and(eq(categories.name, usual), eq(categories.kind, "expense")));
  const [created] = await store.insert(subscriptions).values({
    name: newest.description, amount: Math.abs(newest.amount).toFixed(2), currency: newest.currency, cadence,
    accountId: newest.accountId, categoryId: category?.id ?? null, nextChargeAt: manualDate(newest.day),
  }).returning();
  await store.insert(auditLog).values({ entityType: "subscription", entityId: created.id, action: "subscription_created", details: JSON.stringify({ name: created.name }) });
  return created;
}

function refresh() {
  for (const path of ["/transactions", "/transactions/tidy", "/subscriptions", "/budgets", "/analytics", "/analytics/report", "/"]) revalidatePath(path);
}
