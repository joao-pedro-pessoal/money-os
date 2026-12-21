"use server";

import { cookies } from "next/headers";
import { and, eq, gte, inArray, lt, or } from "drizzle-orm";
import { db } from "@/db/client";
import { accounts, categories, transactions, transfers } from "@/db/schema";
import { localDay } from "@/lib/calendar/localDay";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { enableBankingProvider } from "@/lib/banking/enableBanking";
import { fixtureProvider, FIXTURE_APPROVAL } from "@/lib/banking/fixture";
import { buildReading, collectPages, periodEnding, type Reading } from "@/lib/banking/reading";
import { findCandidates, NEARBY_DAYS, type RecordedEntry } from "@/lib/banking/reconcile";
import { BankingProviderError, type BankingFailure, type BankingProvider, type FixtureScenario, type Period } from "@/lib/banking/types";
import { bankingHere, requireBanking } from "./bankingAccess";
import { answerAttempt, browserDigest, endAttempt, findAttempt, openAttempt, randomHandle, type Attempt } from "./bankingAttempts";
import { enableBankingCall } from "./bankingTransport";

/**
 * Looking at a bank account, for the owner, on their own computer. Reads only:
 * nothing here writes to the ledger, an account or a connection.
 *
 * Every export checks who is asking before it reads its arguments, and answers
 * with handles of its own instead of the bank's identifiers.
 */

const PERIOD_DAYS = 90;
const SHORT_PERIOD_DAYS = 30;
const COUNTRY = "PT";

type Failure = { ok: false; reason: BankingFailure };
export type BankInstitutionView = { id: string; name: string; country: string; scenario: FixtureScenario | null };
export type BankAccountView = { id: string; name: string; ending: string; currency: string };
export type BankComparison =
  | { status: "compared"; entries: RecordedEntry[]; candidates: Record<string, string[]> }
  | { status: "other_currency" };
export type BankReadingView = Reading & { period: Period; readAt: string; comparison: BankComparison | null };

/** A bank's refusal is an answer; anything else is a fault and names no detail. */
function failure(error: unknown): Failure {
  if (error instanceof BankingProviderError) return { ok: false, reason: error.reason };
  console.error("banking_provider_failed");
  return { ok: false, reason: "unavailable" };
}

async function providerHere(): Promise<BankingProvider> {
  const config = await bankingHere();
  if (config?.provider === "enable_banking") return enableBankingProvider(enableBankingCall(config.applicationId, config.keyPath), config.origin, COUNTRY);
  return fixtureProvider(localDay());
}

export async function listBankInstitutions(): Promise<{ ok: true; institutions: BankInstitutionView[] } | Failure> {
  await requireBanking();
  try {
    const institutions = await (await providerHere()).listInstitutions();
    return { ok: true, institutions: institutions.map(({ ref, name, country, scenario }) => ({ id: ref, name, country, scenario })) };
  } catch (error) { return failure(error); }
}

/** `url` is the bank's own page to go to, or null when the bank is simulated here. */
export async function startBankConsent(institutionId: string): Promise<{ ok: true; attemptId: string; url: string | null } | Failure> {
  const userId = await requireBanking();
  try {
    const provider = await providerHere();
    const institution = (await provider.listInstitutions()).find(i => i.ref === institutionId);
    if (!institution) return { ok: false, reason: "unavailable" };
    const state = randomHandle();
    const { request, url } = await provider.startConsent(institution.ref, state);
    const session = url === null ? undefined : (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (url !== null && !session) return { ok: false, reason: "authentication_required" };
    return { ok: true, url, attemptId: openAttempt({ userId, institution, provider, state, browser: session ? browserDigest(session) : null, request }) };
  } catch (error) { return failure(error); }
}

type Connected = { ok: true; institution: string; validUntil: string; accounts: BankAccountView[] };

/**
 * What came of an attempt. Asking twice gives the same answer; asking while it
 * still waits means the person came back without one, and closes it to a later one.
 */
function outcome(attempt: Attempt | null): Connected | Failure {
  if (attempt?.consent) return {
    ok: true,
    institution: attempt.institution.name,
    validUntil: attempt.consent.validUntil,
    accounts: [...attempt.accounts].map(([id, { name, ending, currency }]) => ({ id, name, ending, currency })),
  };
  if (attempt) { attempt.request = null; attempt.failure ??= "authentication_required"; }
  return { ok: false, reason: attempt?.failure ?? "authentication_required" };
}

/** The answer given on the pretend bank page. Accepted once per attempt. */
export async function completeBankConsent(attemptId: string, approved: boolean): Promise<Connected | Failure> {
  const userId = await requireBanking();
  const attempt = findAttempt(attemptId, userId);
  // A real bank answers at its return address, never from this page.
  if (!attempt?.request || attempt.browser !== null) return { ok: false, reason: "authentication_required" };
  await answerAttempt(attemptId, attempt, approved === true ? FIXTURE_APPROVAL : null);
  return outcome(attempt);
}

/** Asked by the page once the bank has sent the person back to it. */
export async function resumeBankConsent(attemptId: string): Promise<Connected | Failure> {
  const userId = await requireBanking();
  return outcome(findAttempt(attemptId, userId));
}

/** Balances and movements of one authorised account, optionally beside one of yours. */
export async function readBankAccount(attemptId: string, bankAccountId: string, compareWith?: string | null): Promise<{ ok: true; reading: BankReadingView } | Failure> {
  const userId = await requireBanking();
  const attempt = findAttempt(attemptId, userId);
  const account = typeof bankAccountId === "string" ? attempt?.accounts.get(bankAccountId) : undefined;
  if (!attempt?.consent || !account) return { ok: false, reason: "authentication_required" };
  const { provider, consent } = attempt;

  let period = periodEnding(localDay(), PERIOD_DAYS);
  const pagesOf = () => collectPages(cursor => provider.movements(consent.ref, account.ref, period, cursor));
  let reading: Reading;
  try {
    const balances = await provider.balances(consent.ref, account.ref);
    const pages = await pagesOf().catch(error => {
      if (!(error instanceof BankingProviderError) || error.reason !== "period") throw error;
      // Some banks refuse ninety days. The shorter period is the one shown.
      period = periodEnding(localDay(), SHORT_PERIOD_DAYS);
      return pagesOf();
    });
    reading = buildReading(account.currency, balances, pages);
  } catch (error) { return failure(error); }

  const comparison = compareWith ? await compareWithRecorded(compareWith, reading) : null;
  return { ok: true, reading: { ...reading, period, readAt: new Date().toISOString(), comparison } };
}

async function compareWithRecorded(accountId: string, reading: Reading): Promise<BankComparison> {
  if (typeof accountId !== "string") throw new Error("Account not found");
  const [account] = await db.select({ id: accounts.id, currency: accounts.currency }).from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.active, true), eq(accounts.accountType, "bank")));
  if (!account) throw new Error("Account not found");
  if (account.currency !== reading.currency) return { status: "other_currency" };

  const days = reading.booked.flatMap(m => (m.day ? [m.day] : [])).sort();
  if (days.length === 0) return { status: "compared", entries: [], candidates: {} };
  const edge = (day: string, shift: number) => new Date(Date.parse(`${day}T00:00:00Z`) + shift * 86_400_000);
  const rows = await db
    .select({ id: transactions.id, date: transactions.date, amount: transactions.amount, currency: transactions.currency, description: transactions.description, merchant: transactions.merchant, category: categories.name, source: transactions.source })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(eq(transactions.accountId, account.id), gte(transactions.date, edge(days[0], -NEARBY_DAYS)), lt(transactions.date, edge(days[days.length - 1], NEARBY_DAYS + 1))));

  const entries = rows.map(r => ({
    id: r.id, day: r.date.toISOString().slice(0, 10), amount: r.amount, currency: r.currency,
    description: r.description || r.merchant || "", category: r.category, source: r.source, transfer: false,
  }));
  const candidates = findCandidates(reading.booked, entries);
  // Only what is a candidate leaves the server.
  const used = [...new Set(Object.values(candidates).flat())];
  if (used.length === 0) return { status: "compared", entries: [], candidates };
  const legs = await db.select({ from: transfers.fromTransactionId, to: transfers.toTransactionId }).from(transfers)
    .where(or(inArray(transfers.fromTransactionId, used), inArray(transfers.toTransactionId, used)));
  const inTransfer = new Set(legs.flatMap(l => [l.from, l.to]));
  return { status: "compared", candidates, entries: entries.filter(e => used.includes(e.id)).map(e => ({ ...e, transfer: inTransfer.has(e.id) })) };
}

/** Cancels or disconnects: this copy forgets first, then tells the provider. */
export async function endBankConsent(attemptId: string): Promise<{ revoked: boolean }> {
  const userId = await requireBanking();
  return { revoked: findAttempt(attemptId, userId) ? await endAttempt(attemptId) : true };
}
