"use server";
import { requireServerSession } from "./requestSession";

import { db } from "@/db/client";
import { transactions, transfers, accounts, categories, interestPayments, auditLog, subscriptions, subscriptionCharges, billPayments, expectedMoney, expectedArrivals, imports, tags, transactionTags } from "@/db/schema";
import { or, and, eq, desc, sql, inArray, asc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { toBase } from "@/lib/fx";
import { getRates } from "./fx";
import { getBaseCurrency } from "./settings";
import { cleanTransactionFilters, sliceTransactions, transactionFilterOptions, type TransactionFilters, type TransactionRow } from "@/lib/money/transactionFilter";
import { hasSession } from "./session";
import { manualAmount, manualDate, isQuickEntryId, ManualEntryError } from "@/lib/money/manualEntry";
import { nextCharge } from "@/lib/accounting/subscriptions";
import { localDay } from "@/lib/calendar/localDay";
import { claimManualRequest, manualEntryResult, manualRequestId } from "./manualRequest";
import { movementsInBalance } from "./importBalance";
import { interestOf } from "./movementInterest";
import { expectAgain, reopenCharges } from "./movementOrigin";
import { MANUAL_EDIT_RETRY_MESSAGE } from "@/lib/money/manualRequest";
import { textForRequest } from "./pageLanguage";
import { getDefaultAccountId } from "./settings";
import { BANK_IMPORT } from "./bankingImport";
import { assertCashbackLink, purchaseSavings } from "@/lib/money/savings";
import { inSavedOrder } from "./orderStore";
import { withWork, WorkLimitedError } from "./workGate";
import { currentLanguage } from "./language";
import { readText } from "@/lib/accounts/readText";
import { canBeRefund, isRefund } from "@/lib/money/refund";

async function requireSession() {
  if (!(await hasSession())) {
    throw new Error("Your session has expired. Sign in again.");
  }
}

export async function getQuickEntryOptions() {
  await requireSession();
  const [accountRows, categoryRows, defaultAccountId] = await Promise.all([
    // Always the same order: without it the account just used moves to the end of
    // the list, and the next entry would open on a different one.
    db.select({ id: accounts.id, name: accounts.name, currency: accounts.currency }).from(accounts).where(eq(accounts.active, true)).orderBy(accounts.createdAt, accounts.id),
    db.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories),
    getDefaultAccountId(),
  ]);
  return { accounts: await inSavedOrder("accounts", accountRows, (account) => account.id), categories: categoryRows, defaultAccountId };
}

/**
 * The transaction list, converted once so the table can add it up.
 *
 * `currency` was not selected at all before, so every amount rendered with the
 * base currency's symbol whatever it was recorded in — the same mistake the
 * positions table made with its prices. Both are carried now: the converted
 * figure for totals and filters, and the original currency for the row.
 *
 * Converted here rather than in the component, because this is the layer with
 * rates. A row with no rate is left out of the list and counted in
 * `unconverted`, never silently valued at zero.
 */
export async function listTransactions(limit = 100) {
  await requireServerSession();
  const [rows, rates, base] = await Promise.all([
    transactionRows().orderBy(desc(transactions.date), desc(transactions.id)).limit(limit),
    getRates(),
    getBaseCurrency(),
  ]);
  return convertTransactionRows(rows, rates, base);
}

const HISTORY_PAGE_SIZE = 200;

/** A bank's check that a card works is an entry of 0.00: no money moved, so no list shows it. */
const MOVED = sql`not (${transactions.source} = 'bank' and ${transactions.amount} = 0)`;

/**
 * The movements a set of filters lets through, over the whole history.
 *
 * Every row is read and handed to `sliceTransactions`, rather than filtered in
 * SQL: direction and size are judged on the converted amount, which only this
 * side of the query knows, and a second spelling of the filters in SQL is how
 * the list and its totals would come to disagree. Only `limit` rows travel to
 * the browser; the totals cover all of them.
 */
export async function filterTransactionHistory(filters: TransactionFilters, limit = HISTORY_PAGE_SIZE) {
  await requireServerSession();
  const wanted = Number.isInteger(limit) && limit > 0 ? limit : HISTORY_PAGE_SIZE;
  const [rows, rates, base] = await Promise.all([
    db.select({
      id: transactions.id,
      date: transactions.date,
      amount: transactions.amount,
      currency: transactions.currency,
      type: transactions.type,
      description: transactions.description,
      merchant: transactions.merchant,
      accountId: transactions.accountId,
      accountName: accounts.name,
      categoryName: categories.name,
      importId: transactions.importId,
      fromBank: sql<boolean>`coalesce(${imports.columnMapping} = ${BANK_IMPORT}, false)`,
    }).from(transactions)
      .leftJoin(accounts, eq(transactions.accountId, accounts.id))
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .leftJoin(imports, eq(transactions.importId, imports.id))
      .where(MOVED)
      .orderBy(desc(transactions.date), desc(transactions.id)),
    getRates(),
    getBaseCurrency(),
  ]);
  const all = convertTransactionRows(rows, rates, base);
  const slice = sliceTransactions(all.rows, all.unpriced, cleanTransactionFilters(filters), wanted);

  // Tags only for the rows that are drawn: nothing filters by them.
  const ids = slice.rows.map((row) => row.id);
  const tagged = ids.length === 0 ? [] : await db
    .select({ transactionId: transactionTags.transactionId, name: tags.name })
    .from(transactionTags)
    .innerJoin(tags, eq(transactionTags.tagId, tags.id))
    .where(inArray(transactionTags.transactionId, ids))
    .orderBy(asc(tags.name));
  const tagNames = new Map<string, string[]>();
  for (const { transactionId, name } of tagged) tagNames.set(transactionId, [...(tagNames.get(transactionId) ?? []), name]);

  const charged = ids.length === 0 ? [] : await db
    .select({ transactionId: subscriptionCharges.transactionId, name: subscriptions.name })
    .from(subscriptionCharges)
    .innerJoin(subscriptions, and(eq(subscriptions.id, subscriptionCharges.subscriptionId), eq(subscriptions.isBill, false)))
    .where(inArray(subscriptionCharges.transactionId, ids));
  const subscriptionOf = new Map(charged.map(({ transactionId, name }) => [transactionId, name]));

  return {
    rows: slice.rows.map((row) => ({ ...row, tagNames: tagNames.get(row.id) ?? [], subscriptionName: subscriptionOf.get(row.id) ?? null })),
    totals: slice.totals,
    unconverted: slice.unconverted,
    options: transactionFilterOptions([...all.rows, ...all.unpriced]),
    /** Movements in the whole history, whatever the filters. */
    recorded: rows.length,
    approximate: all.approximate,
    baseCurrency: base,
  };
}

function transactionRows() {
  return db.select({
    id: transactions.id,
    date: transactions.date,
    amount: transactions.amount,
    currency: transactions.currency,
    type: transactions.type,
    description: transactions.description,
    merchant: transactions.merchant,
    accountId: transactions.accountId,
    accountName: accounts.name,
    categoryName: categories.name,
    tagNames: sql<string[]>`coalesce((
      select json_agg(${tags.name} order by ${tags.name}) from ${transactionTags}
      join ${tags} on ${transactionTags.tagId} = ${tags.id}
      where ${transactionTags.transactionId} = ${transactions.id}
    ), '[]'::json)`,
  }).from(transactions)
    .leftJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .where(MOVED);
}

function convertTransactionRows(
  rows: (Omit<TransactionRow, "date" | "amount"> & { date: Date; amount: string })[],
  rates: Awaited<ReturnType<typeof getRates>>,
  base: string,
) {
  const converted: TransactionRow[] = [];
  const unpriced: TransactionRow[] = [];

  for (const row of rows) {
    const recorded = Number(row.amount);
    const amount = toBase(recorded, row.currency, rates, base);
    (amount === null ? unpriced : converted).push({
      id: row.id,
      date: new Date(row.date).toISOString(),
      type: row.type,
      amount: amount ?? recorded,
      currency: row.currency,
      accountId: row.accountId,
      recorded,
      accountName: row.accountName,
      categoryName: row.categoryName,
      description: row.description,
      merchant: row.merchant,
      tagNames: row.tagNames,
      importId: row.importId,
      fromBank: row.fromBank,
    });
  }

  return {
    rows: converted,
    /** Whole rows with no rate; their amount is still in their own currency. */
    unpriced,
    /** Left out for want of a rate, and said rather than counted as nothing. */
    unconverted: unpriced.map(({ amount, currency }) => ({ amount, currency })),
    /** True while any row needed converting, so the table can say "approximate". */
    approximate: rows.some((r) => r.currency !== base),
    baseCurrency: base,
  };
}

/** Income or expense transaction. Also adjusts the account balance. */
export async function createTransaction(formData: FormData) {
  await requireSession();
  await saveManualTransaction(formData);
}

export async function submitTransactionCreation(formData: FormData) {
  return manualEntryResult(async () => {
    const id = await manualRequestId(formData);
    const input = String(formData.get("repeatCount") ?? "").trim();
    const repeats = input === "" ? 0 : Number(input);
    // The expense plan includes the movement being recorded in its stored count.
    if (input && (!/^\d+$/.test(input) || repeats < 1 || repeats >= 2147483647)) {
      throw new ManualEntryError("Enter a valid number of payments.");
    }
    await saveManualTransaction(formData, id, repeats);
  });
}

async function saveManualTransaction(formData: FormData, requestId?: string, repeatCount?: number) {
  const accountId = String(formData.get("accountId"));
  const type = String(formData.get("type")) as "income" | "expense" | "investment_contribution";
  if (!["income", "expense", "investment_contribution"].includes(type)) throw new Error("Invalid transaction type.");
  const amount = Number(manualAmount(String(formData.get("amount") ?? "")));
  const date = manualDate(String(formData.get("date") ?? ""));
  const categoryId = formData.get("categoryId") ? String(formData.get("categoryId")) : null;
  const description = String(formData.get("description") ?? "");
  const merchant = String(formData.get("merchant") ?? "");
  const repeating = (repeatCount ?? 0) > 0;
  if (repeating && type === "investment_contribution") throw new ManualEntryError("Choose income or expense.");
  if (repeating && date.toISOString().slice(0, 10) > localDay()) throw new ManualEntryError("Choose today or an earlier date.");
  const name = repeating ? description.trim() || merchant.trim() || (await textForRequest())(type === "income" ? "Income" : "Expense") : "";
  const savings = purchaseSavings(type, String(amount), {
    discount: String(formData.get("discountAmount") ?? ""),
    originalPrice: String(formData.get("originalPrice") ?? ""),
    expected: String(formData.get("cashbackExpected") ?? ""),
  });
  const cashbackForId = String(formData.get("cashbackForId") ?? "") || null;

  const signedAmount = type === "expense" || type === "investment_contribution" ? -Math.abs(amount) : Math.abs(amount);

  /**
   * The account's currency, not the column's default.
   *
   * `transactions.currency` defaults to EUR and this form has no currency
   * field, so every row was stamped EUR whatever account it landed in — while
   * the balance below was incremented raw. A 100 entered against a USD IBKR
   * account became a 100 EUR row *and* 100 USD of balance: the amount recorded
   * in one currency and added in another, which is the one arithmetic this
   * codebase is not allowed to do.
   *
   * The figure is taken at face value in the account's own currency, because
   * that is the only currency the form could have meant.
   */
  const saved = await db.transaction(async (store) => {
    if (repeatCount !== undefined && requestId) {
      const details = JSON.stringify({ accountId, type, signedAmount, date, categoryId, description, merchant, savings, cashbackForId, repeatCount });
      if (!(await claimManualRequest(store, requestId, "transaction:create", requestId, details))) {
        const [previous] = await store.select({ id: transactions.id, currency: transactions.currency })
          .from(transactions).where(eq(transactions.id, requestId));
        if (!previous) throw new ManualEntryError("This entry has already been deleted.");
        return previous;
      }
    }
    const [purchase] = cashbackForId ? await store.select().from(transactions).where(eq(transactions.id, cashbackForId)).for("update") : [];
    if (cashbackForId && !purchase) throw new Error("Purchase not found.");
    const [account] = await store.select().from(accounts).where(eq(accounts.id, accountId)).for("update");
    if (!account?.active) throw new ManualEntryError("Choose an active account.");
    if (purchase) assertCashbackLink({ id: requestId ?? '', type, amount: String(signedAmount), currency: account.currency, date: date.toISOString(), accountId, ...savings }, { ...purchase, date: purchase.date.toISOString() });
    if (categoryId) {
      const [category] = await store.select().from(categories).where(eq(categories.id, categoryId));
      if (!category || (type !== "investment_contribution" && category.kind !== type)) throw new ManualEntryError("Choose a category for this transaction type.");
    }

    const [inserted] = await store.insert(transactions).values({
      ...(requestId ? { id: requestId } : {}),
      accountId,
      type,
      amount: String(signedAmount),
      currency: account.currency,
      date,
      categoryId,
      description,
      merchant,
      source: "manual",
      isRecurring: repeating,
      ...savings,
      cashbackForId,
    }).onConflictDoNothing({ target: transactions.id }).returning();

    if (!inserted) {
      const [previous] = await store.select().from(transactions).where(eq(transactions.id, requestId!));
      if (!previous || previous.accountId !== accountId || Number(previous.amount) !== signedAmount || previous.type !== type || previous.date.getTime() !== date.getTime() || previous.categoryId !== categoryId || previous.description !== description || Number(previous.discountAmount) !== Number(savings.discountAmount) || Number(previous.cashbackExpected) !== Number(savings.cashbackExpected) || previous.cashbackForId !== cashbackForId) {
        throw new Error("This request was already saved with different details. Check Cash Flow before adding another.");
      }
      return { id: previous.id, currency: previous.currency };
    }

    await store
      .update(accounts)
      .set({ balance: sql`${accounts.balance} + ${signedAmount}`, updatedAt: new Date() })
      .where(eq(accounts.id, accountId));
    if (repeatCount && type === "expense") {
      const [bill] = await store.insert(subscriptions).values({
        name, amount: amount.toFixed(2), currency: account.currency, accountId, categoryId,
        cadence: "monthly", nextChargeAt: date, occurrences: repeatCount + 1, isBill: true,
      }).returning({ id: subscriptions.id });
      const [charge] = await store.insert(subscriptionCharges).values({
        subscriptionId: bill.id, dueOn: date.toISOString().slice(0, 10), status: "bill", billAmount: amount.toFixed(2),
      }).returning({ id: subscriptionCharges.id });
      await store.insert(billPayments).values({ chargeId: charge.id, transactionId: inserted.id });
    }
    if (repeatCount && type === "income") {
      const tomorrow = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
      // Keep the original day as the anchor even when the first forecast clamps to February.
      await store.insert(expectedMoney).values({
        name, amount: amount.toFixed(2), currency: account.currency, accountId, categoryId,
        arrival: "monthly", expectedAt: date, nextAt: nextCharge(date, "monthly", tomorrow),
        occurrencesRemaining: repeatCount,
      });
    }
    return { id: inserted.id, currency: account.currency };
  });

  revalidateMoneyRecords([
    "/transactions", "/savings", "/accounts", `/accounts/${accountId}`, "/",
    ...(repeating ? [type === "income" ? "/expected" : "/subscriptions"] : []),
  ]);
  return saved;
}

export async function createQuickTransaction(formData: FormData) {
  await requireSession();
  const id = String(formData.get("requestId") ?? "");
  if (!isQuickEntryId(id)) return { error: "Close and reopen Quick entry to start again." };
  if (!["income", "expense"].includes(String(formData.get("type")))) return { error: "Choose income or expense." };
  try {
    manualAmount(String(formData.get("amount") ?? ""));
    manualDate(String(formData.get("date") ?? ""));
  } catch (error) {
    return { error: (error as Error).message };
  }
  const saved = await saveManualTransaction(formData, id);
  return { id: saved.id };
}

export async function undoQuickTransaction(id: string) {
  await requireSession();
  if (!isQuickEntryId(id)) throw new Error("Invalid quick entry.");
  const form = new FormData();
  form.set("id", id);
  await deleteTransaction(form);
}

/** Revalidation cannot undo a committed record or change its success result. */
function revalidateMoneyRecords(paths: string[]) {
  for (const path of paths) {
    try { revalidatePath(path); }
    catch { console.error("money_record_revalidation_failed"); }
  }
}

async function limitedMoneyRecord(error: WorkLimitedError) {
  return { error: readText(await currentLanguage()).limited(error.retryAfter), retryAfter: error.retryAfter };
}

/**
 * Internal transfer between two of the user's own accounts.
 * Does not count as income/expense. Cross-currency legs retain actual amounts.
 * (PRODUCT_VISION.md §9 / MVP_SPEC.md §4).
 */
export async function createTransfer(formData: FormData) {
  await requireSession();
  const fromAccountId = String(formData.get("fromAccountId"));
  const toAccountId = String(formData.get("toAccountId"));
  const amount = manualAmount(String(formData.get("amount") ?? ""));
  const date = manualDate(String(formData.get("date") ?? ""));
  const description = String(formData.get("description") ?? "").trim() || "Internal transfer";
  const requestId = String(formData.get("requestId") ?? "");
  if (!isQuickEntryId(requestId)) throw new Error("Refresh this page before recording a transfer.");
  if (fromAccountId === toAccountId) throw new Error("Cannot transfer to the same account");

  await withWork("money-record", () => db.transaction(async (store) => {
    // Stable account ordering serialises retries and opposite-direction transfers.
    const locked = await store.select().from(accounts)
      .where(inArray(accounts.id, [fromAccountId, toAccountId])).orderBy(asc(accounts.id)).for("update");
    const from = locked.find(a => a.id === fromAccountId);
    const to = locked.find(a => a.id === toAccountId);
    if (!from?.active || !to?.active) throw new Error("Choose two active accounts.");
    const receivedRaw = String(formData.get("receivedAmount") ?? "").trim();
    if (from.currency !== to.currency && !receivedRaw) throw new Error("Enter the amount received in the destination currency.");
    const received = receivedRaw ? manualAmount(receivedRaw) : amount;
    if (from.currency === to.currency && received !== amount) throw new Error("Amounts must match when both accounts use the same currency.");
    const outgoing = { id: requestId, accountId: from.id, type: "transfer", amount: String(-Number(amount)), currency: from.currency, date, description, source: "manual" } as const;
    const incoming = { id: `${requestId}-to`, accountId: to.id, type: "transfer", amount: received, currency: to.currency, date, description, source: "manual" } as const;
    const receiptId = `${requestId}-transfer`;
    const details = JSON.stringify({ fromAccountId, toAccountId, amount, received, date: date.toISOString(), description, fromCurrency: from.currency, toCurrency: to.currency });
    const [receipt] = await store.insert(auditLog).values({ id: receiptId, entityType: "transfer", entityId: requestId, action: "transfer_created", details })
      .onConflictDoNothing({ target: auditLog.id }).returning();
    if (!receipt) {
      const [previous] = await store.select().from(auditLog).where(eq(auditLog.id, receiptId));
      if (previous?.details !== details) throw new Error("This transfer request was already used with different details.");
      const [link] = await store.select().from(transfers).where(eq(transfers.fromTransactionId, requestId));
      if (!link) throw new Error("This transfer has already been deleted.");
      return;
    }
    const [inserted] = await store.insert(transactions).values(outgoing).onConflictDoNothing({ target: transactions.id }).returning();
    if (!inserted) {
      const previous = await store.select().from(transactions).where(inArray(transactions.id, [outgoing.id, incoming.id]));
      const [link] = await store.select().from(transfers).where(eq(transfers.fromTransactionId, outgoing.id));
      const matches = [outgoing, incoming].every(expected => previous.some(row =>
        row.id === expected.id && row.accountId === expected.accountId && row.type === "transfer" &&
        Number(row.amount) === Number(expected.amount) && row.currency === expected.currency &&
        row.date.getTime() === expected.date.getTime() && row.description === expected.description));
      if (!matches || link?.toTransactionId !== incoming.id) throw new Error("This transfer request was already used with different details.");
      return;
    }
    await store.insert(transactions).values(incoming);
    await store.insert(transfers).values({ fromTransactionId: outgoing.id, toTransactionId: incoming.id });
    await store.update(accounts).set({ balance: sql`${accounts.balance} - ${amount}`, updatedAt: new Date() }).where(eq(accounts.id, from.id));
    await store.update(accounts).set({ balance: sql`${accounts.balance} + ${received}`, updatedAt: new Date() }).where(eq(accounts.id, to.id));
  }));
  revalidateMoneyRecords(["/transactions", "/accounts", "/"]);
}

/** Expected form failures are returned so production can show translated guidance. */
export async function submitTransfer(formData: FormData) {
  try { await createTransfer(formData); return { saved: true }; }
  catch (error) {
    if (error instanceof WorkLimitedError) return limitedMoneyRecord(error);
    const message = error instanceof Error ? error.message : "";
    const expected = [
      "Your session has expired. Sign in again.", "Refresh this page before recording a transfer.",
      "Cannot transfer to the same account", "Choose two active accounts.",
      "Enter a positive amount with at most two decimal places.", "Choose a valid date.",
      "Enter the amount received in the destination currency.",
      "Amounts must match when both accounts use the same currency.",
      "This transfer request was already used with different details.", "This transfer has already been deleted.",
    ];
    return { error: expected.includes(message) ? message : "Could not save. Retry with the same details." };
  }
}

/** Interest counts as income, and updates the account balance (MVP_SPEC.md §3/§6). */
export async function createInterestPayment(formData: FormData) {
  await requireSession();
  const accountId = String(formData.get("accountId"));
  const typed = String(formData.get("amount") ?? "").trim();
  const amount = manualAmount(typed || String(formData.get("computedAmount") ?? ""));
  const date = manualDate(String(formData.get("date") ?? ""));
  const requestId = String(formData.get("requestId") ?? "");
  if (!isQuickEntryId(requestId)) throw new Error("Refresh this page before recording interest.");
  await withWork("money-record", () => db.transaction(async store => {
    const [account] = await store.select().from(accounts).where(eq(accounts.id, accountId)).for("update");
    if (!account?.active) throw new Error("Choose an active account.");
    const details = JSON.stringify({ accountId, amount, date: date.toISOString(), currency: account.currency });
    const receiptId = `${requestId}-interest`;
    const [receipt] = await store.insert(auditLog).values({ id: receiptId, entityType: "interest", entityId: requestId, action: "interest_recorded", details })
      .onConflictDoNothing({ target: auditLog.id }).returning();
    if (!receipt) {
      const [previous] = await store.select().from(auditLog).where(eq(auditLog.id, receiptId));
      if (previous?.details !== details) throw new Error("This interest request was already used with different details.");
      const [payment] = await store.select({ id: interestPayments.id }).from(interestPayments).where(eq(interestPayments.id, requestId));
      if (!payment) throw new Error("This interest payment has already been deleted.");
      return;
    }
    // Shared ID makes a manually recorded payment removable with its income.
    await store.insert(interestPayments).values({ id: requestId, accountId, amount, date });
    const [interestCategory] = await store.select().from(categories).where(sql`${categories.name} = 'Interest' AND ${categories.kind} = 'income'`);
    await store.insert(transactions).values({ id: requestId, accountId, type: "income", amount, currency: account.currency, date,
      categoryId: interestCategory?.id ?? null, description: "Interest", source: "manual" });
    await store.update(accounts).set({ balance: sql`${accounts.balance} + ${amount}`, updatedAt: new Date() }).where(eq(accounts.id, accountId));
  }));
  revalidateMoneyRecords(["/interest", "/transactions", "/accounts", `/accounts/${accountId}`, "/"]);
}

export async function submitInterestPayment(formData: FormData) {
  try { await createInterestPayment(formData); return { saved: true }; }
  catch (error) {
    if (error instanceof WorkLimitedError) return limitedMoneyRecord(error);
    const message = error instanceof Error ? error.message : "";
    const expected = ["Your session has expired. Sign in again.", "Choose an active account.", "Enter a positive amount with at most two decimal places.", "Choose a valid date.",
      "Refresh this page before recording interest.", "This interest request was already used with different details.", "This interest payment has already been deleted."];
    return { error: expected.includes(message) ? message : "Could not save. Retry with the same details." };
  }
}

export async function getTransaction(id: string) {
  await requireServerSession();
  const [tx] = await db.select().from(transactions).where(eq(transactions.id, id));
  return tx;
}

export async function isTransferLeg(transactionId: string) {
  await requireServerSession();
  const [leg] = await db
    .select()
    .from(transfers)
    .where(sql`${transfers.fromTransactionId} = ${transactionId} OR ${transfers.toTransactionId} = ${transactionId}`);
  return leg ?? null;
}

/** The edit form's answer: what to correct is said beside the fields, which keep what was typed. */
export async function submitMovementEdit(formData: FormData) {
  return manualEntryResult(() => updateTransaction(formData), MANUAL_EDIT_RETRY_MESSAGE);
}

/** Edit an income/expense/investment_contribution transaction. Transfers can't be edited here — delete + recreate. */
export async function updateTransaction(formData: FormData) {
  await requireSession();
  const id = String(formData.get("id"));
  const amount = Number(manualAmount(String(formData.get("amount") ?? "")));
  const date = manualDate(String(formData.get("date") ?? ""));
  const categoryId = formData.get("categoryId") ? String(formData.get("categoryId")) : null;
  const description = String(formData.get("description") ?? "");

  const chosenAccount = formData.get("accountId") ? String(formData.get("accountId")) : null;

  const [accountId, previousAccountId] = await db.transaction(async (store) => {
  const [tx] = await store.select().from(transactions).where(eq(transactions.id, id)).for("update");
  if (!tx) throw new ManualEntryError("One of the selected movements is no longer available.");
  if (tx.type === "transfer") throw new Error("Transfers can't be edited — delete and recreate instead");

  const oldAmount = Number(tx.amount);
  // Money that came in stays that way; a refund is an expense and still came in.
  const refund = isRefund({ type: tx.type, amount: oldAmount });
  const signedAmount = tx.type === "income" || refund ? Math.abs(amount) : -Math.abs(amount);
  const delta = signedAmount - oldAmount;
  // Moving an entry to another account, by the same rules as moving several from
  // Cash Flow: the old account gets its money back and the new one takes the new
  // amount. Same currency only, because the amount is a figure in that currency
  // and nothing here converts it; never a bank-synced entry, which the bank owns.
  const target = chosenAccount ?? tx.accountId;
  const moving = target !== tx.accountId;
  if (moving) {
    if (tx.source === "bank") throw new ManualEntryError("Transfers and bank-synced movements cannot be moved.");
    const locked = await lockMovementAccounts(store, [tx.accountId, target]);
    const next = locked.find((account) => account.id === target);
    if (!next?.active) throw new ManualEntryError("Choose an active account.");
    if (next.currency !== tx.currency) throw new ManualEntryError("Choose an account in the same currency.");
  }
  const savings = purchaseSavings(tx.type, String(amount), {
    discount: String(formData.get("discountAmount") ?? tx.discountAmount),
    originalPrice: String(formData.get("originalPrice") ?? ""),
    expected: String(formData.get("cashbackExpected") ?? tx.cashbackExpected),
  });
  if (tx.cashbackForId && (Number(savings.discountAmount) || Number(savings.cashbackExpected))) throw new Error("A cashback movement cannot also carry purchase savings.");
  const inBalance = (await movementsInBalance(store, [tx])).length > 0;
  const interestIds = await interestOf(store, [tx]);
  let type = tx.type;
  if (categoryId) {
    const [category] = await store.select().from(categories).where(eq(categories.id, categoryId));
    // The category of a purchase over money that came in says it is a refund, and one of income that it is not.
    const eitherWay = canBeRefund(tx) && interestIds.length === 0;
    if (!category || (tx.type !== "investment_contribution" && category.kind !== tx.type && !eitherWay)) throw new ManualEntryError("Choose a category for this transaction type.");
    if (eitherWay) type = category.kind === "expense" ? "expense" : "income";
  }

  await store
    .update(transactions)
    .set({ type, amount: String(signedAmount), date, categoryId, description, accountId: target, ...savings })
    .where(eq(transactions.id, id));

  if (moving && inBalance) {
    await store
      .update(accounts)
      .set({ balance: sql`${accounts.balance} - ${oldAmount}`, updatedAt: new Date() })
      .where(eq(accounts.id, tx.accountId));
    await store
      .update(accounts)
      .set({ balance: sql`${accounts.balance} + ${signedAmount}`, updatedAt: new Date() })
      .where(eq(accounts.id, target));
  } else if (inBalance && delta !== 0) {
    await store
      .update(accounts)
      .set({ balance: sql`${accounts.balance} + ${delta}`, updatedAt: new Date() })
      .where(eq(accounts.id, tx.accountId));
  }
  if (moving) await store.update(expectedArrivals).set({ accountId: target }).where(eq(expectedArrivals.transactionId, id));
  // One payment seen from two pages: Interest keeps saying what the movement says.
  if (interestIds.length) await store.update(interestPayments).set({ accountId: target, amount: String(Math.abs(signedAmount)), date })
    .where(inArray(interestPayments.id, interestIds));
  return [target, tx.accountId];
  });

  revalidatePath("/transactions");
  revalidatePath("/savings");
  revalidatePath(`/transactions/${id}/edit`);
  revalidatePath("/accounts");
  revalidatePath(`/accounts/${accountId}`);
  if (previousAccountId !== accountId) revalidatePath(`/accounts/${previousAccountId}`);
  revalidatePath("/");
}

/**
 * Delete a transaction and reverse its effect on the account balance.
 * If it's one leg of an internal transfer, deletes both legs and reverses
 * both accounts, so a transfer can never be left half-deleted.
 */
export async function deleteTransaction(formData: FormData) {
  await requireSession();
  const id = String(formData.get("id"));
  await db.transaction(async store => {
    await expectAgain(store, [id]);
    await deleteMovements(store, await lockMovements(store, [id], true));
  });
  refreshMovementPaths();
}

type MovementStore = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockMovements(store: MovementStore, ids: string[], includeTransferPairs: boolean) {
  // Lock links before their legs, in the same order as a single deletion.
  const links = includeTransferPairs ? await store.select().from(transfers).where(or(
    inArray(transfers.fromTransactionId, ids), inArray(transfers.toTransactionId, ids)
  )).orderBy(asc(transfers.id)).for("update") : [];
  const allIds = [...new Set([...ids, ...links.flatMap(link => [link.fromTransactionId, link.toTransactionId])])];
  const rows = await store.select().from(transactions).where(inArray(transactions.id, allIds))
    .orderBy(asc(transactions.id)).for("update");
  return { rows, links };
}

async function lockMovementAccounts(store: MovementStore, ids: string[]) {
  return store.select().from(accounts).where(inArray(accounts.id, [...new Set(ids)]))
    .orderBy(asc(accounts.id)).for("update");
}

/** Gives each account back what these movements put in it; the caller leaves out those that never moved a balance. */
async function reverseMovements(store: MovementStore, ids: string[]) {
  if (!ids.length) return;
  const sums = await store.select({ accountId: transactions.accountId, amount: sql<string>`sum(${transactions.amount})` })
    .from(transactions).where(inArray(transactions.id, ids)).groupBy(transactions.accountId);
  for (const row of sums) {
    await store.update(accounts).set({ balance: sql`${accounts.balance} - ${row.amount}`, updatedAt: new Date() })
      .where(eq(accounts.id, row.accountId));
  }
}

async function deleteMovements(store: MovementStore, { rows, links }: Awaited<ReturnType<typeof lockMovements>>) {
  if (!rows.length) return;
  await lockMovementAccounts(store, rows.map(row => row.accountId));
  const ids = rows.map(row => row.id);
  await reverseMovements(store, (await movementsInBalance(store, rows)).map(row => row.id));
  const interestIds = await interestOf(store, rows);
  if (interestIds.length) await store.delete(interestPayments).where(inArray(interestPayments.id, interestIds));
  await reopenCharges(store, ids);
  if (links.length) await store.delete(transfers).where(inArray(transfers.id, links.map(link => link.id)));
  await store.delete(transactions).where(inArray(transactions.id, ids));
}

function refreshMovementPaths() {
  revalidateMoneyRecords(["/transactions", "/interest", "/savings", "/accounts", "/budgets", "/analytics", "/analytics/report", "/subscriptions", "/expected", "/"]);
}

export async function submitMovementBatch(form: FormData) {
  return manualEntryResult(async () => {
    const requestId = await manualRequestId(form);
    const ids = [...new Set(form.getAll("id").filter((id): id is string => typeof id === "string" && id.length > 0))].sort();
    const action = String(form.get("operation") ?? "");
    const value = String(form.get("value") ?? "").trim();
    if (!ids.length || !["category", "account", "tag", "delete"].includes(action)) {
      throw new ManualEntryError("Choose movements to edit.");
    }
    const details = JSON.stringify({ ids, action, value });
    await db.transaction(async store => {
      if (!(await claimManualRequest(store, requestId, "transaction:batch", requestId, details))) return;
      if (action === "delete") await expectAgain(store, ids);
      const selection = await lockMovements(store, ids, action === "delete");
      const { rows } = selection;
      const visibleIds = new Set(rows.map(row => row.id));
      if (!ids.every(id => visibleIds.has(id))) throw new ManualEntryError("One of the selected movements is no longer available.");

      if (action === "delete") {
        await deleteMovements(store, selection);
      } else if (action === "category") {
        if (rows.some(row => row.type === "transfer")) throw new ManualEntryError("Transfers cannot be recategorized.");
        if (value) {
          const [category] = await store.select().from(categories).where(eq(categories.id, value));
          if (!category || rows.some(row => row.type !== "investment_contribution" && row.type !== category.kind)) {
            throw new ManualEntryError("Choose a category for this transaction type.");
          }
        }
        const changed = rows.filter(row => row.categoryId !== (value || null));
        if (changed.length) await store.update(transactions).set({ categoryId: value || null, subcategoryId: null })
          .where(inArray(transactions.id, changed.map(row => row.id)));
      } else if (action === "account") {
        if (rows.some(row => row.type === "transfer" || row.source === "bank")) {
          throw new ManualEntryError("Transfers and bank-synced movements cannot be moved.");
        }
        const ownedAccounts = await lockMovementAccounts(store, [value, ...rows.map(row => row.accountId)]);
        const currencies = new Map(ownedAccounts.map(account => [account.id, account.currency]));
        const destination = ownedAccounts.find(account => account.id === value);
        if (!destination?.active) throw new ManualEntryError("Choose an active account.");
        if (rows.some(row => row.currency !== destination.currency || currencies.get(row.accountId) !== row.currency)) {
          throw new ManualEntryError("Choose an account in the same currency.");
        }

        const moved = rows.filter(row => row.accountId !== destination.id);
        const movedIds = moved.map(row => row.id);
        if (movedIds.length) {
          const accountId = destination.id;
          const interestIds = await interestOf(store, moved);
          const inBalance = (await movementsInBalance(store, moved)).map(row => row.id);
          await reverseMovements(store, inBalance);
          if (inBalance.length) await store.update(accounts).set({
            balance: sql`${accounts.balance} + (select sum(${transactions.amount}) from ${transactions} where ${inArray(transactions.id, inBalance)})`,
            updatedAt: new Date(),
          }).where(eq(accounts.id, accountId));
          await store.update(transactions).set({ accountId }).where(inArray(transactions.id, movedIds));
          await store.update(expectedArrivals).set({ accountId }).where(inArray(expectedArrivals.transactionId, movedIds));
          if (interestIds.length) await store.update(interestPayments).set({ accountId })
            .where(inArray(interestPayments.id, interestIds));
        }
      } else {
        if (!value || value.includes("\0")) throw new ManualEntryError("Enter a tag name.");
        const [tag] = await store.insert(tags).values({ name: value })
          .onConflictDoUpdate({ target: [tags.userId, tags.name], set: { name: value } }).returning();
        await store.insert(transactionTags).values(ids.map(transactionId => ({ transactionId, tagId: tag.id }))).onConflictDoNothing();
      }

      await store.insert(auditLog).values({
        entityType: "transaction_batch", entityId: requestId, action: `transaction_batch_${action}`,
        details: JSON.stringify({ ids: rows.map(row => row.id), value }),
      });
    });
    refreshMovementPaths();
  });
}

export async function listCategories() {
  await requireServerSession();
  return db.select().from(categories);
}

export async function createCategory(formData: FormData) {
  await requireServerSession();
  const name = String(formData.get("name") ?? "").trim();
  const kind = String(formData.get("kind") ?? "expense");

  if (!name) throw new Error("Category name is required");
  if (kind !== "income" && kind !== "expense") throw new Error("Invalid category kind");

  const fixed = formData.get("fixed") === "on";

  await db.insert(categories).values({ name, kind, fixed }).onConflictDoNothing();

  revalidatePath("/settings");
  revalidatePath("/settings/categories");
  revalidatePath("/transactions");
  revalidatePath("/");
}

/**
 * Marks a category as money that moves whether you act or not.
 *
 * Rent and salary are fixed; groceries and freelance are not. Kept on the
 * category so it's decided once instead of on every transaction — the cost is
 * that a genuinely mixed category lands entirely on one side, and the fix for
 * that is to split it in two.
 */
export async function setCategoryFixed(formData: FormData) {
  await requireServerSession();
  const id = String(formData.get("id"));
  const fixed = String(formData.get("fixed")) === "true";

  await db.update(categories).set({ fixed }).where(eq(categories.id, id));

  revalidatePath("/settings/categories");
  revalidatePath("/");
}

export async function deleteCategory(formData: FormData) {
  await requireServerSession();
  const id = String(formData.get("id"));
  await db.delete(categories).where(eq(categories.id, id));
  revalidatePath("/settings");
  revalidatePath("/transactions");
}
