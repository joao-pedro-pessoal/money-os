// Internal: subscription charges that answer themselves. Never a Server Action.
import { and, eq, gte, isNotNull, lt } from "drizzle-orm";
import { db } from "@/db/client";
import { accountConnections, accounts, appSettings, auditLog, bankConnections, billPayments, categories, subscriptionCharges, subscriptions, transactions } from "@/db/schema";
import { decideCharge, dayKey, duplicateOf, likelyMatch, LOOKBACK_DAYS, MATCH_DAYS, pendingCharges, sameCharge, type ChargeDecision, type ChargeSource } from "@/lib/accounting/subscriptionCharges";
import { isCadence } from "@/lib/accounting/subscriptions";
import { endedBecause, type ConnectionProblem } from "@/lib/banking/automatic";
import { namesEachOther } from "@/lib/banking/tidy";
import { manualDate } from "@/lib/money/manualEntry";
import { matchCharge, recordCharge, replaceAutomatic } from "./chargeLedger";
import { CHARGE_REOPENED } from "./movementOrigin";
import { getDefaultAccountId } from "./settings";

/** "off", or the first day recorded without asking. Nothing saved: not started yet. */
const SETTING = "automatic_subscription_charges";

async function readSetting(): Promise<string | null> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, SETTING));
  return row?.value ?? null;
}

/** On unless the person said otherwise. */
export const automaticChargesOn = async () => (await readSetting()) !== "off";

/** Switching it on starts today: what fell due while it was off is still asked about. */
export async function setAutomaticCharges(on: boolean, today = new Date()): Promise<void> {
  const value = on ? dayKey(today) : "off";
  await db.insert(appSettings).values({ key: SETTING, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [appSettings.userId, appSettings.key], set: { value, updatedAt: new Date() } });
}

const windowStart = (today: Date) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - LOOKBACK_DAYS - MATCH_DAYS);
const toLedger = (t: typeof transactions.$inferSelect) => ({
  id: t.id, date: t.date, amount: Number(t.amount), currency: t.currency, accountId: t.accountId, type: t.type, description: t.description, merchant: t.merchant, source: t.source,
});
type Entry = ReturnType<typeof toLedger>;
const names = (name: string, t: Entry) => [t.merchant, t.description].some((text) => text !== null && namesEachOther(name, text));

/** Every charge that has fallen due without an answer, oldest first, and what is to be done about it. */
export async function planCharges(today = new Date()) {
  const [subRows, handledRows, accountRows, categoryRows, ledgerRows, defaultAccountId, billLinks, banks, platforms, setting, reopenedRows] = await Promise.all([
    db.select().from(subscriptions).where(and(eq(subscriptions.active, true), eq(subscriptions.isBill, false))),
    db.select({ subscriptionId: subscriptionCharges.subscriptionId, dueOn: subscriptionCharges.dueOn, transactionId: subscriptionCharges.transactionId, source: transactions.source })
      .from(subscriptionCharges).leftJoin(transactions, eq(transactions.id, subscriptionCharges.transactionId)),
    db.select({ id: accounts.id, name: accounts.name, currency: accounts.currency }).from(accounts).where(eq(accounts.active, true)).orderBy(accounts.createdAt, accounts.id),
    db.select({ id: categories.id, name: categories.name }).from(categories),
    db.select().from(transactions).where(and(eq(transactions.type, "expense"), lt(transactions.amount, "0"), gte(transactions.date, windowStart(today)))),
    getDefaultAccountId(),
    db.select({ transactionId: billPayments.transactionId }).from(billPayments),
    db.select({ accountId: bankConnections.accountId, validUntil: bankConnections.validUntil, problem: bankConnections.problem }).from(bankConnections),
    db.select({ accountId: accountConnections.accountId }).from(accountConnections),
    readSetting(),
    db.select({ id: auditLog.entityId, details: auditLog.details }).from(auditLog).where(and(eq(auditLog.entityType, "subscription"), eq(auditLog.action, CHARGE_REOPENED), gte(auditLog.createdAt, windowStart(today)))),
  ]);

  const handled = new Set(handledRows.map((c) => `${c.subscriptionId}|${c.dueOn}`));
  const claimed = new Set(handledRows.map((c) => c.transactionId).filter((id): id is string => id !== null));
  for (const link of billLinks) claimed.add(link.transactionId);
  const byId = new Map(subRows.map((s) => [s.id, s]));
  const accountById = new Map(accountRows.map((a) => [a.id, a]));
  const categoryName = new Map(categoryRows.map((c) => [c.id, c.name]));
  const ledger = ledgerRows.map(toLedger);
  const reopened = reopenedRows.map((r) => ({ id: r.id, dueOn: String(JSON.parse(r.details ?? "{}").dueOn ?? "") }));

  const bankOf = new Map(banks.map((b) => [b.accountId, endedBecause({ ...b, problem: b.problem as ConnectionProblem | null }, today) === null]));
  const platform = new Set(platforms.map((p) => p.accountId));
  /** The last time this subscription was paid, a bank brought it: it may be into another account than the one written down. */
  const broughtByBank = new Set<string>();
  const lastPaid = new Map<string, string>();
  for (const c of handledRows) {
    if (c.source === null || c.dueOn < (lastPaid.get(c.subscriptionId) ?? "")) continue;
    lastPaid.set(c.subscriptionId, c.dueOn);
    if (c.source === "bank") broughtByBank.add(c.subscriptionId); else broughtByBank.delete(c.subscriptionId);
  }
  const sourceOf = (s: typeof subscriptions.$inferSelect, account: { id: string; currency: string } | null): ChargeSource => {
    const fed = broughtByBank.has(s.id) || s.accountId === null ? [...bankOf.values()] : bankOf.has(s.accountId) ? [bankOf.get(s.accountId)!] : [];
    if (fed.length > 0) return fed.some(Boolean) ? "bank" : "other";
    return account && account.currency === s.currency && !platform.has(account.id) ? "hand" : "other";
  };

  const cadenceOf = (s: typeof subscriptions.$inferSelect) => (isCadence(s.cadence) ? s.cadence : "monthly");
  const pending = pendingCharges(
    subRows.map((s) => ({
      id: s.id, name: s.name, amount: Number(s.amount), currency: s.currency, cadence: cadenceOf(s), active: s.active, nextChargeAt: s.nextChargeAt, createdAt: s.createdAt,
    })),
    handled,
    today
  );

  const charges = pending.map((p) => {
    const s = byId.get(p.subscriptionId)!;
    const amount = Number(s.amount);
    // An account the subscription names and that was closed is not replaced by another one.
    const own = s.accountId ? accountById.get(s.accountId) : undefined;
    const account = own ?? (defaultAccountId ? accountById.get(defaultAccountId) : undefined) ?? null;
    const like = { name: s.name, amount, currency: s.currency, dueOn: p.dueOn };
    // One that says whose it is counts wherever it was paid from.
    const named = likelyMatch({ ...like, accountId: null }, ledger.filter((t) => names(s.name, t)), claimed);
    const found = named ?? likelyMatch({ ...like, accountId: s.accountId }, ledger, claimed);
    // One expense answers one charge: the next proposal must not offer it again.
    if (found) claimed.add(found.id);
    const decision: ChargeDecision = decideCharge({
      dueOn: p.dueOn, today: dayKey(today), since: setting === null || setting === "off" ? null : setting,
      source: s.accountId && !own ? "other" : sourceOf(s, account),
      found: named ? "named" : found ? "alike" : null,
      reopened: reopened.some((r) => r.id === s.id && r.dueOn !== "" && sameCharge(r.dueOn, p.dueOn, cadenceOf(s))),
    });
    return { subscription: s, dueOn: p.dueOn, amount, account, found, decision, categoryName: s.categoryId ? categoryName.get(s.categoryId) ?? null : null };
  });
  return { charges, accounts: accountRows, accountById, setting };
}

/** An expense recorded by itself, for the person to see and take back. */
export interface RecordedCharge { transactionId: string; name: string; amount: number; currency: string; accountName: string; dueOn: string }

/** Each on its own: one that cannot be written says so in the log and leaves the others alone. */
async function attempt<T>(work: () => Promise<T>): Promise<T | null> {
  try { return await work(); } catch { console.error("automatic_charge_failed"); return null; }
}

/**
 * Where a bank or a statement has since brought a charge recorded by itself,
 * keeps what was brought. Runs after an import and on opening, switched on or not:
 * what was recorded before switching it off can still arrive.
 */
export async function replaceArrived(today = new Date()): Promise<number> {
  const recorded = await db.select({ chargeId: subscriptionCharges.id, name: subscriptions.name, entry: transactions }).from(subscriptionCharges)
    .innerJoin(subscriptions, eq(subscriptions.id, subscriptionCharges.subscriptionId))
    .innerJoin(transactions, eq(transactions.id, subscriptionCharges.transactionId))
    .where(eq(subscriptionCharges.status, "automatic")).orderBy(subscriptionCharges.dueOn, subscriptionCharges.id);
  if (recorded.length === 0) return 0;
  const oldest = new Date(Math.min(windowStart(today).getTime(), ...recorded.map((r) => r.entry.date.getTime() - (MATCH_DAYS + 1) * 86_400_000)));
  const [rows, answers, bills] = await Promise.all([
    db.select().from(transactions).where(and(eq(transactions.type, "expense"), lt(transactions.amount, "0"), gte(transactions.date, oldest))),
    db.select({ id: subscriptionCharges.transactionId }).from(subscriptionCharges).where(isNotNull(subscriptionCharges.transactionId)),
    db.select({ id: billPayments.transactionId }).from(billPayments),
  ]);
  const claimed = new Set([...answers, ...bills].map((r) => r.id!));
  const arrived = rows.filter((r) => r.source === "bank" || r.source === "csv").map(toLedger);
  let replaced = 0;
  // Names first, over all of them: an unnamed one must not take what another names.
  for (const byName of [true, false]) for (const { chargeId, name, entry } of recorded) {
    const found = duplicateOf({ ...toLedger(entry), name }, arrived.map((t) => ({ ...t, named: names(name, t) })).filter((t) => t.named === byName), claimed);
    if (!found || !(await attempt(() => db.transaction((store) => replaceAutomatic(store, chargeId, found.id))))) continue;
    claimed.add(found.id);
    replaced++;
  }
  return replaced;
}

/**
 * Answers what can be answered without the person. `null` when nothing was
 * touched, so a page that is up to date is not drawn again. With `record` off,
 * for callers with nobody to tell, it only joins charges to expenses already here.
 */
export async function settleCharges(today = new Date(), record = true): Promise<RecordedCharge[] | null> {
  const setting = await readSetting();
  if (setting === null) await db.insert(appSettings).values({ key: SETTING, value: dayKey(today) }).onConflictDoNothing();
  let touched = (await replaceArrived(today)) > 0 || setting === null;
  if (setting === "off") return touched ? [] : null;

  const made: RecordedCharge[] = [];
  for (const { subscription, dueOn, amount, account, found, decision } of (await planCharges(today)).charges) {
    const charge = { subscriptionId: subscription.id, dueOn, automatic: true };
    if (decision === "match") {
      touched = (await attempt(() => db.transaction(async (store) => { await matchCharge(store, { ...charge, transactionId: found!.id }); return true; }))) ?? touched;
    } else if (record && decision === "record") {
      const id = await attempt(() => db.transaction((store) => recordCharge(store, { ...charge, accountId: account!.id, amount, date: manualDate(dueOn) })));
      if (id) made.push({ transactionId: id, name: subscription.name, amount, currency: account!.currency, accountName: account!.name, dueOn });
    }
  }
  return touched || made.length > 0 ? made : null;
}
