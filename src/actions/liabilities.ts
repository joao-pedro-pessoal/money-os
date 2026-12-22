"use server";
import { requireServerSession } from "./requestSession";

import { db } from "@/db/client";
import { liabilities, accounts } from "@/db/schema";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getRates } from "./fx";
import { getBaseCurrency } from "./settings";
import { claimManualRequest, manualEntryResult, manualRequestId } from "./manualRequest";
import { ManualEntryError, manualBalance } from "@/lib/money/manualEntry";
import { isCurrencyCode } from "@/lib/fx";
import { toBase } from "@/lib/fx";
import { LIABILITY_KINDS, monthlyInterest, payoffMonths } from "@/lib/accounting/liabilities";

/**
 * Everything you owe, with what it costs you to owe it.
 *
 * Amounts are converted before any of them are added, as everywhere else: a
 * dollar loan beside a euro one summed raw is a number in no currency at all.
 */
export async function listLiabilities() {
  await requireServerSession();
  const [rows, accountRows, rates, base] = await Promise.all([
    db.select().from(liabilities),
    db.select().from(accounts),
    getRates(),
    getBaseCurrency(),
  ]);

  const accountName = new Map(accountRows.map((a) => [a.id, a.name]));

  const items = rows.map((l) => {
    const balance = Number(l.balance);
    const apr = l.apr === null ? null : Number(l.apr);
    const monthlyPayment = l.monthlyPayment === null ? null : Number(l.monthlyPayment);
    const inBase = toBase(balance, l.currency, rates, base);

    return {
      id: l.id,
      name: l.name,
      kind: l.kind,
      balance,
      currency: l.currency,
      /** Null when nothing could convert it — left out of totals, never zeroed. */
      balanceInBase: inBase,
      apr,
      monthlyPayment,
      endsOn: l.endsOn,
      accountId: l.accountId,
      accountName: l.accountId ? accountName.get(l.accountId) ?? null : null,
      notes: l.notes,
      active: l.active,
      /** What owing this costs you this month, before any repayment. */
      monthlyInterest: monthlyInterest(balance, apr),
      /** How long at the current payment, or null when it never clears. */
      payoffMonths: payoffMonths(balance, apr, monthlyPayment),
    };
  });

  const counted = items.filter((i) => i.active && i.accountId === null);

  return {
    items: items.sort((a, b) => (b.balanceInBase ?? 0) - (a.balanceInBase ?? 0)),
    baseCurrency: base,
    /** The figure net worth subtracts. Excludes debts an account already shows. */
    totalOwed:
      Math.round((counted.reduce((s, i) => s + (i.balanceInBase ?? 0), 0) + Number.EPSILON) * 100) /
      100,
    /** Interest accruing across everything, per month. */
    monthlyInterestTotal:
      Math.round(
        (counted.reduce((s, i) => {
          const converted = toBase(i.monthlyInterest ?? 0, i.currency, rates, base);
          return s + (converted ?? 0);
        }, 0) +
          Number.EPSILON) *
          100
      ) / 100,
    /** Rows nothing could convert, named rather than silently dropped. */
    unconverted: items.filter((i) => i.balanceInBase === null).length,
    accounts: accountRows.map((a) => ({ id: a.id, name: a.name })),
    kinds: LIABILITY_KINDS,
  };
}

function nonNegative(formData: FormData, field: string, optional = false): string | null {
  const raw = String(formData.get(field) ?? "").trim();
  if (optional && raw === "") return null;
  if (field === "apr") {
    const normalized = raw.replace(",", ".");
    if (!/^\d{1,4}(\.\d{1,4})?$/.test(normalized)) throw new ManualEntryError("Enter a valid annual interest rate.");
    return normalized;
  }
  const value = manualBalance(raw);
  if (Number(value) < 0) throw new ManualEntryError("Enter zero or a positive amount.");
  return value;
}

function revalidate() {
  // Net worth is on all of these, and a debt changes it.
  revalidatePath("/liabilities");
  revalidatePath("/");
  revalidatePath("/analytics");
  revalidatePath("/accounts");
}

export async function createLiability(formData: FormData) {
  await requireServerSession();
  const requestId = await manualRequestId(formData);
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new ManualEntryError("Give it a name — you'll want to recognise it later.");

  const balance = nonNegative(formData, "balance")!;
  if (Number(balance) < 0) {
    // A negative debt is an asset, and letting one in would add money to net
    // worth through the field that exists to take it away.
    throw new ManualEntryError("A balance owed cannot be negative. Enter what you still owe.");
  }

  const accountId = String(formData.get("accountId") ?? "").trim();

  const currency = String(formData.get("currency") ?? "EUR").trim().toUpperCase();
  const kind = String(formData.get("kind") ?? "other");
  if (!isCurrencyCode(currency)) throw new ManualEntryError("Choose a valid currency.");
  if (!LIABILITY_KINDS.some(k => k.value === kind)) throw new ManualEntryError("Choose a valid debt type.");
  const debt = {
    name,
    kind,
    balance,
    currency,
    apr: nonNegative(formData, "apr", true),
    monthlyPayment: nonNegative(formData, "monthlyPayment", true),
    accountId: accountId === "" ? null : accountId,
    notes: String(formData.get("notes") ?? "").trim() || null,
  };
  await db.transaction(async store => {
    if (!(await claimManualRequest(store, requestId, "liability:create", requestId, JSON.stringify(debt)))) return;
    if (accountId) {
      const [account] = await store.select().from(accounts).where(eq(accounts.id, accountId));
      if (!account?.active) throw new ManualEntryError("Choose an active account.");
    }
    await store.insert(liabilities).values(debt);
  });

  revalidate();
}

export async function submitLiabilityCreation(formData: FormData) {
  return manualEntryResult(() => createLiability(formData));
}

export async function updateLiability(formData: FormData) {
  await requireServerSession();
  const id = String(formData.get("id") ?? "");
  if (!id) throw new Error("Which debt?");

  const balance = nonNegative(formData, "balance")!;
  if (Number(balance) < 0) {
    throw new Error("A balance owed cannot be negative. Enter what you still owe.");
  }

  const accountId = String(formData.get("accountId") ?? "").trim();

  await db.transaction(async store => {
    if (accountId) {
      const [account] = await store.select().from(accounts).where(eq(accounts.id, accountId));
      if (!account?.active) throw new Error("Choose an active account.");
    }
    await store.update(liabilities)
    .set({
      balance,
      apr: nonNegative(formData, "apr", true),
      monthlyPayment: nonNegative(formData, "monthlyPayment", true),
      accountId: accountId === "" ? null : accountId,
      updatedAt: new Date(),
    })
    .where(eq(liabilities.id, id));
  });

  revalidate();
}

export async function deleteLiability(formData: FormData) {
  await requireServerSession();
  const id = String(formData.get("id") ?? "");
  if (!id) throw new Error("Which debt?");
  await db.delete(liabilities).where(eq(liabilities.id, id));
  revalidate();
}
