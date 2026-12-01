"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { accounts, auditLog, billPayments, categories, subscriptionCharges, subscriptions, transactions } from "@/db/schema";
import { chargeDays, dayKey } from "@/lib/accounting/subscriptionCharges";
import { nextCharge } from "@/lib/accounting/subscriptions";
import { isCurrencyCode } from "@/lib/fx";
import { ManualEntryError, manualAmount, manualDate } from "@/lib/money/manualEntry";
import { claimManualRequest, manualEntryResult, manualRequestId } from "./manualRequest";
import { requireServerSession } from "./requestSession";

type Store = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Bill = typeof subscriptions.$inferSelect;
type Charge = typeof subscriptionCharges.$inferSelect;

export interface BillOccurrence {
  billId: string;
  dueOn: string;
  name: string;
  accountId: string | null;
  amount: number;
  paid: number;
  remaining: number;
  currency: string;
  cadence: "once" | "monthly";
  status: "pending" | "partial" | "paid" | "skipped";
  overdue: boolean;
}

function calendarDate(day: string): Date {
  const utc = manualDate(day);
  // Calendar days in the local schedule do not inherit the UTC storage offset.
  const local = new Date(0);
  local.setFullYear(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
  local.setHours(0, 0, 0, 0);
  return local;
}

function scheduleAnchor(bill: Bill) {
  return calendarDate(bill.nextChargeAt!.toISOString().slice(0, 10));
}

function scheduledOn(bill: Bill, day: string) {
  if (!bill.nextChargeAt) return false;
  const date = calendarDate(day);
  const cadence = bill.cadence === "once" ? "once" : "monthly";
  return chargeDays(scheduleAnchor(bill), cadence, date, date, bill).length !== 0;
}

function cents(value: string | number) {
  return Math.round(Number(value) * 100);
}

function occurrence(bill: Bill, dueOn: string, charge: Charge | undefined, paidCents: number, today: string): BillOccurrence {
  const amount = cents(charge?.billAmount ?? bill.amount);
  const remaining = Math.max(amount - paidCents, 0);
  const status = charge?.status === "skipped" ? "skipped" : remaining === 0 ? "paid" : paidCents > 0 ? "partial" : "pending";
  return {
    billId: bill.id,
    name: bill.name,
    accountId: bill.accountId,
    currency: bill.currency,
    cadence: bill.cadence === "once" ? "once" : "monthly",
    dueOn,
    amount: amount / 100,
    paid: paidCents / 100,
    remaining: !bill.active || status === "skipped" ? 0 : remaining / 100,
    status,
    overdue: bill.active && dueOn < today && (status === "pending" || status === "partial"),
  };
}

async function ownedBill(store: Store, id: string) {
  const [bill] = await store.select().from(subscriptions)
    .where(and(eq(subscriptions.id, id), eq(subscriptions.isBill, true), eq(subscriptions.active, true)))
    .for("update");
  if (!bill) throw new ManualEntryError("Payment plan not found.");
  return bill;
}

async function readBillOccurrences(today: Date, dueOnly = false): Promise<BillOccurrence[]> {
  const bills = await db.select().from(subscriptions).where(and(
    eq(subscriptions.isBill, true), dueOnly ? eq(subscriptions.active, true) : undefined
  ));
  if (!bills.length) return [];

  const charges = await db.select().from(subscriptionCharges)
    .where(inArray(subscriptionCharges.subscriptionId, bills.map(bill => bill.id)));
  const paidByCharge = new Map<string, number>();
  if (charges.length) {
    const payments = await db.select({ chargeId: billPayments.chargeId, amount: sql<string>`sum(-${transactions.amount})` })
      .from(billPayments).innerJoin(transactions, eq(billPayments.transactionId, transactions.id))
      .where(and(inArray(billPayments.chargeId, charges.map(charge => charge.id)), eq(transactions.type, "expense")))
      .groupBy(billPayments.chargeId);
    for (const payment of payments) paidByCharge.set(payment.chargeId, cents(payment.amount));
  }

  const todayKey = dayKey(today);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const savedByBill = new Map<string, Map<string, Charge>>();
  for (const charge of charges) {
    const saved = savedByBill.get(charge.subscriptionId) ?? new Map<string, Charge>();
    saved.set(charge.dueOn, charge);
    savedByBill.set(charge.subscriptionId, saved);
  }
  return bills.flatMap(bill => {
    if (!bill.nextChargeAt) return [];
    const anchor = scheduleAnchor(bill);
    const cadence = bill.cadence === "once" ? "once" : "monthly";
    const saved = savedByBill.get(bill.id);
    const readDay = (dueOn: string) => {
      const charge = saved?.get(dueOn);
      return occurrence(bill, dueOn, charge, paidByCharge.get(charge?.id ?? "") ?? 0, todayKey);
    };
    const days = new Set(bill.active ? chargeDays(anchor, cadence, anchor, dueOnly ? today : monthEnd, bill) : []);
    if (!dueOnly) {
      for (const charge of saved?.values() ?? []) {
        if (bill.active || charge.status === "skipped" || paidByCharge.has(charge.id)) days.add(charge.dueOn);
      }
      if (bill.active && cadence === "once") days.add(dayKey(anchor));
      if (bill.active && cadence === "monthly") {
        // An early payment or a skip can settle the next scheduled instalment.
        // Look past it so the next open one appears without waiting a month.
        let from = today;
        while (true) {
          const next = nextCharge(anchor, cadence, from);
          if (!next || dayKey(next) < dayKey(from)) break;
          const day = dayKey(next);
          if (!scheduledOn(bill, day)) break;
          days.add(day);
          if (readDay(day).remaining > 0) break;
          from = new Date(next.getFullYear(), next.getMonth(), next.getDate() + 1);
        }
      }
    }
    return [...days].map(readDay);
  }).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.name.localeCompare(b.name));
}

export async function listBillOccurrences() {
  await requireServerSession();
  return readBillOccurrences(new Date());
}

export async function listOverdueBills() {
  await requireServerSession();
  return (await readBillOccurrences(new Date(), true)).filter(bill => bill.overdue);
}

export async function submitBillCreation(form: FormData) {
  return manualEntryResult(async () => {
    const id = await manualRequestId(form);
    const name = String(form.get("name") ?? "").trim();
    if (!name) throw new ManualEntryError("A payment plan needs a name.");
    const amount = manualAmount(String(form.get("amount") ?? ""));
    const nextChargeAt = manualDate(String(form.get("nextChargeAt") ?? ""));
    const accountId = String(form.get("accountId") ?? "") || null;
    const currency = String(form.get("currency") ?? "").trim().toUpperCase();
    const cadence = String(form.get("cadence") ?? "");
    if (cadence !== "once" && cadence !== "monthly") throw new ManualEntryError("Choose a valid billing period.");
    if (!isCurrencyCode(currency)) throw new ManualEntryError("Choose a valid currency.");
    const count = String(form.get("occurrences") ?? "").trim();
    const endsOn = String(form.get("endsOn") ?? "") || null;
    const occurrences = count ? Number(count) : null;
    if (occurrences !== null && (!/^\d+$/.test(count) || occurrences < 1 || occurrences > 2147483647)) {
      throw new ManualEntryError("Enter a valid number of payments.");
    }
    if ((occurrences !== null && endsOn) || (cadence === "once" && (occurrences !== null || endsOn))) {
      throw new ManualEntryError("Choose one end for the payment schedule.");
    }
    if (endsOn && manualDate(endsOn) < nextChargeAt) throw new ManualEntryError("Choose an end date on or after the first payment.");
    const categoryId = String(form.get("categoryId") ?? "") || null;
    const values = { name, amount, nextChargeAt, accountId, categoryId, currency, cadence, occurrences, endsOn, isBill: true };
    await db.transaction(async store => {
      if (!(await claimManualRequest(store, id, "bill:create", id, JSON.stringify(values)))) return;
      if (accountId) {
        const [account] = await store.select().from(accounts).where(eq(accounts.id, accountId));
        if (!account?.active) throw new ManualEntryError("Choose an active account.");
        if (account.currency !== currency) throw new ManualEntryError("Choose an account in the payment currency.");
      }
      if (categoryId) {
        const [category] = await store.select().from(categories).where(eq(categories.id, categoryId));
        if (category?.kind !== "expense") throw new ManualEntryError("Choose an expense category.");
      }
      await store.insert(subscriptions).values({ id, ...values });
      await store.insert(auditLog).values({ entityType: "bill", entityId: id, action: "bill_created" });
    });
    revalidatePath("/subscriptions");
  });
}

export async function submitBillPayment(form: FormData) {
  return manualEntryResult(async () => {
    const id = await manualRequestId(form);
    const billId = String(form.get("billId") ?? "");
    const dueOn = String(form.get("dueOn") ?? "");
    const accountId = String(form.get("accountId") ?? "");
    const amount = manualAmount(String(form.get("amount") ?? ""));
    const date = manualDate(String(form.get("date") ?? ""));
    if (date.toISOString().slice(0, 10) > dayKey(new Date())) throw new ManualEntryError("Choose today or an earlier date.");
    await db.transaction(async store => {
      const bill = await ownedBill(store, billId);
      if (!scheduledOn(bill, dueOn)) throw new ManualEntryError("Payment due date not found.");
      if (!(await claimManualRequest(store, id, "bill:payment", billId, JSON.stringify({ dueOn, accountId, amount, date })))) return;
      const [account] = await store.select().from(accounts).where(eq(accounts.id, accountId)).for("update");
      if (!account?.active) throw new ManualEntryError("Choose an active account.");
      if (account.currency !== bill.currency) throw new ManualEntryError("Choose an account in the payment currency.");

      const [saved] = await store.select().from(subscriptionCharges)
        .where(and(eq(subscriptionCharges.subscriptionId, billId), eq(subscriptionCharges.dueOn, dueOn)));
      if (saved?.status === "skipped") throw new ManualEntryError("This payment was skipped.");
      const [total] = saved ? await store.select({ amount: sql<string>`coalesce(sum(-${transactions.amount}), 0)` })
        .from(billPayments).innerJoin(transactions, eq(transactions.id, billPayments.transactionId))
        .where(and(eq(billPayments.chargeId, saved.id), eq(transactions.type, "expense"))) : [];
      const remaining = cents(saved?.billAmount ?? bill.amount) - cents(total?.amount ?? 0);
      if (cents(amount) > remaining) throw new ManualEntryError("The amount exceeds what is still due.");
      const charge = saved ?? (await store.insert(subscriptionCharges)
        .values({ subscriptionId: billId, dueOn, status: "bill", billAmount: bill.amount }).returning())[0];
      const categoryId = bill.categoryId && (await store.select({ id: categories.id }).from(categories)
        .where(and(eq(categories.id, bill.categoryId), eq(categories.kind, "expense")))).length ? bill.categoryId : null;
      await store.insert(transactions).values({
        id, accountId, amount: `-${amount}`, currency: account.currency, date, type: "expense", categoryId,
        merchant: bill.name, source: "manual", isRecurring: bill.cadence !== "once",
      });
      await store.insert(billPayments).values({ chargeId: charge.id, transactionId: id });
      await store.update(accounts).set({ balance: sql`${accounts.balance} - ${amount}`, updatedAt: new Date() })
        .where(eq(accounts.id, accountId));
      await store.insert(auditLog).values({
        entityType: "bill", entityId: billId, action: "bill_payment_recorded",
        details: JSON.stringify({ dueOn, transactionId: id, amount, currency: account.currency }),
      });
    });
    for (const path of ["/", "/subscriptions", "/transactions", "/accounts", "/analytics/report"]) revalidatePath(path);
  });
}

export async function submitBillSkip(form: FormData) {
  return manualEntryResult(async () => {
    const id = await manualRequestId(form);
    const billId = String(form.get("billId") ?? "");
    const dueOn = String(form.get("dueOn") ?? "");
    await db.transaction(async store => {
      const bill = await ownedBill(store, billId);
      if (!scheduledOn(bill, dueOn)) throw new ManualEntryError("Payment due date not found.");
      if (!(await claimManualRequest(store, id, "bill:skip", billId, dueOn))) return;
      const [saved] = await store.select().from(subscriptionCharges)
        .where(and(eq(subscriptionCharges.subscriptionId, billId), eq(subscriptionCharges.dueOn, dueOn)));
      if (saved?.status === "skipped") return;
      if (saved) {
        // Skipping is for an unpaid instalment; partial payments keep their evidence.
        const [payment] = await store.select({ id: billPayments.transactionId }).from(billPayments)
          .where(eq(billPayments.chargeId, saved.id)).limit(1);
        if (payment) throw new ManualEntryError("A payment has already been recorded.");
        await store.update(subscriptionCharges).set({ status: "skipped" }).where(eq(subscriptionCharges.id, saved.id));
      } else {
        await store.insert(subscriptionCharges).values({ subscriptionId: billId, dueOn, status: "skipped", billAmount: bill.amount });
      }
      await store.insert(auditLog).values({ entityType: "bill", entityId: billId, action: "bill_payment_skipped", details: dueOn });
    });
    revalidatePath("/subscriptions");
  });
}

export async function submitBillCancellation(form: FormData) {
  return manualEntryResult(async () => {
    const id = await manualRequestId(form);
    const billId = String(form.get("billId") ?? "");
    await db.transaction(async store => {
      const [bill] = await store.select().from(subscriptions)
        .where(and(eq(subscriptions.id, billId), eq(subscriptions.isBill, true))).for("update");
      if (!bill) throw new ManualEntryError("Payment plan not found.");
      if (!(await claimManualRequest(store, id, "bill:cancel", billId, ""))) return;
      if (!bill.active) return;
      await store.update(subscriptions).set({ active: false, updatedAt: new Date() }).where(eq(subscriptions.id, billId));
      await store.insert(auditLog).values({ entityType: "bill", entityId: billId, action: "bill_cancelled" });
    });
    revalidatePath("/subscriptions");
  });
}
