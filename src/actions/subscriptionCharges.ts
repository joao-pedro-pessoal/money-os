"use server";
import { requireServerSession } from "./requestSession";

import { db } from "@/db/client";
import { revalidatePath } from "next/cache";
import { hasSession } from "./session";
import { dayKey } from "@/lib/accounting/subscriptionCharges";
import { manualAmount, manualDate } from "@/lib/money/manualEntry";
import { automaticChargesOn, planCharges, setAutomaticCharges, settleCharges, type RecordedCharge } from "./automaticCharges";
import { matchCharge, recordCharge, skipCharge } from "./chargeLedger";
import { demoState } from "./demoState";
import { inSavedOrder } from "./orderStore";

async function requireSession() {
  if (!(await hasSession())) {
    throw new Error("Your session has expired. Sign in again.");
  }
}

function revalidate() {
  for (const path of ["/", "/subscriptions", "/transactions", "/accounts", "/analytics/report"]) {
    revalidatePath(path);
  }
}

export interface DueCharge {
  subscriptionId: string;
  dueOn: string;
  name: string;
  amount: number;
  currency: string;
  categoryId: string | null;
  categoryName: string | null;
  /** The account the subscription names, else the default account, else null. */
  accountId: string | null;
  accountCurrency: string | null;
  /** An expense already in the ledger that looks like this charge. */
  match: { id: string; date: string; amount: number; currency: string; label: string; accountName: string } | null;
}

/**
 * Subscription charges that have fallen due and that only the person can answer,
 * oldest first, each with the expense that may already be it. What answers
 * itself (`planCharges`) is left out, and `waiting` names what a bank will bring.
 */
export async function getDueSubscriptionCharges(): Promise<{ charges: DueCharge[]; accounts: { id: string; name: string; currency: string }[]; waiting: string[] }> {
  await requireServerSession();
  const plan = await planCharges();
  const charges = plan.charges.filter((c) => c.decision === "ask").map(({ subscription: s, dueOn, amount, account, found, categoryName }) => ({
    subscriptionId: s.id,
    dueOn,
    name: s.name,
    amount,
    currency: s.currency,
    categoryId: s.categoryId,
    categoryName,
    accountId: account?.id ?? null,
    accountCurrency: account?.currency ?? null,
    match: found
      ? {
          id: found.id,
          // The local day, as the match was judged; the UTC one can be the day before.
          date: dayKey(found.date),
          amount: Math.abs(found.amount),
          currency: found.currency,
          label: found.merchant || found.description || "Expense",
          accountName: plan.accountById.get(found.accountId)?.name ?? "—",
        }
      : null,
  }));
  const waiting = [...new Set(plan.charges.filter((c) => c.decision === "wait").map((c) => c.subscription.name))];
  return { charges, waiting, accounts: await inSavedOrder("accounts", plan.accounts, (account) => account.id) };
}

/** Asked by the app when it is opened (`components/ChargesOnOpen.tsx`). The examples record nothing. */
export async function settleSubscriptionCharges(): Promise<RecordedCharge[] | null> {
  await requireServerSession();
  if (await demoState()) return null;
  const made = await settleCharges();
  if (made) revalidate();
  return made;
}

export async function getAutomaticCharges(): Promise<boolean> {
  await requireServerSession();
  return automaticChargesOn();
}

export async function saveAutomaticCharges(on: boolean): Promise<void> {
  await requireServerSession();
  if (typeof on !== "boolean") throw new Error("Unknown answer.");
  await setAutomaticCharges(on);
  revalidate();
}

type Result = { ok: true } | { error: string };

/** Records the charge as an expense, once (`recordCharge`). */
export async function recordSubscriptionCharge(formData: FormData): Promise<Result> {
  await requireSession();
  const subscriptionId = String(formData.get("subscriptionId") ?? "");
  const dueOn = String(formData.get("dueOn") ?? "");
  const accountId = String(formData.get("accountId") ?? "");
  let amount: number;
  let date: Date;
  try {
    manualDate(dueOn);
    amount = Number(manualAmount(String(formData.get("amount") ?? "")));
    date = manualDate(String(formData.get("date") ?? dueOn));
  } catch (error) {
    return { error: (error as Error).message };
  }
  if (!accountId) return { error: "Choose the account it was charged to." };

  try {
    await db.transaction((store) => recordCharge(store, { subscriptionId, dueOn, accountId, amount, date }));
  } catch (error) {
    return { error: (error as Error).message };
  }
  revalidate();
  return { ok: true };
}

/**
 * Answers a charge without creating anything: it is already in the ledger
 * (`matched`, with the expense it was), or it did not happen (`skipped`).
 */
export async function answerSubscriptionCharge(formData: FormData): Promise<Result> {
  await requireSession();
  const subscriptionId = String(formData.get("subscriptionId") ?? "");
  const dueOn = String(formData.get("dueOn") ?? "");
  const answer = String(formData.get("answer") ?? "");
  const transactionId = String(formData.get("transactionId") ?? "") || null;
  try {
    manualDate(dueOn);
  } catch (error) {
    return { error: (error as Error).message };
  }
  if (answer !== "matched" && answer !== "skipped") return { error: "Unknown answer." };
  if (answer === "matched" && !transactionId) return { error: "Choose the expense it was." };

  try {
    await db.transaction((store) => answer === "matched" ? matchCharge(store, { subscriptionId, dueOn, transactionId: transactionId! }) : skipCharge(store, subscriptionId, dueOn));
  } catch (error) {
    return { error: (error as Error).message };
  }
  revalidate();
  return { ok: true };
}
