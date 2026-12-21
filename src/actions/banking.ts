"use server";

import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { accounts, imports } from "@/db/schema";
import { localDay } from "@/lib/calendar/localDay";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { enableBankingProvider } from "@/lib/banking/enableBanking";
import { fixtureProvider, FIXTURE_APPROVAL } from "@/lib/banking/fixture";
import { buildStatement, calendarDay, collectPages, periodEnding, READING_LIMITS, type Reading } from "@/lib/banking/reading";
import type { Choices } from "@/lib/banking/reconcile";
import { BankingProviderError, type BankingFailure, type BankingProvider, type FixtureScenario, type Period } from "@/lib/banking/types";
import { isQuickEntryId } from "@/lib/money/manualEntry";
import type { ManualEntryResult } from "@/lib/money/manualRequest";
import { submitAccountBalance } from "./accounts";
import { bankingHere, requireBanking } from "./bankingAccess";
import { answerAttempt, browserDigest, endAttempt, findAttempt, openAttempt, randomHandle, type Attempt } from "./bankingAttempts";
import { BANK_IMPORT, commitBankImport, compare, digest, importBlock, type Comparison, type ImportBlock, type ImportOutcome, type Statement } from "./bankingImport";
import { enableBankingCall } from "./bankingTransport";
import { invalidate, undoBankImport } from "./importService";

/**
 * Looking at a bank account, for the owner, on their own computer. Reading never
 * writes. The three exports at the end do, each on its own explicit request, and
 * only to the throwaway test database (`isTestLedger`).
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
  | (Comparison & {
      status: "compared";
      /** Names this reading to `importBankMovements`; the figures stay on the server. */
      readingId: string;
      blocked: ImportBlock | null;
      /** What Money OS says the account holds. */
      balance: string;
    })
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
  let reading: Reading, keys: Record<string, string>;
  try {
    const balances = await provider.balances(consent.ref, account.ref);
    const pages = await pagesOf().catch(error => {
      if (!(error instanceof BankingProviderError) || error.reason !== "period") throw error;
      // Some banks refuse ninety days. The shorter period is the one shown.
      period = periodEnding(localDay(), SHORT_PERIOD_DAYS);
      return pagesOf();
    });
    ({ reading, keys } = buildStatement(account.currency, balances, pages));
  } catch (error) { return failure(error); }

  // One reading at a time can be imported: the last one shown.
  attempt.statement = null;
  let comparison: BankComparison | null = null;
  if (compareWith) {
    if (typeof compareWith !== "string") throw new Error("Account not found");
    const [mine] = await db.select().from(accounts)
      .where(and(eq(accounts.id, compareWith), eq(accounts.active, true), eq(accounts.accountType, "bank")));
    if (!mine) throw new Error("Account not found");
    if (mine.currency !== reading.currency) comparison = { status: "other_currency" };
    else {
      const provider = (await bankingHere())?.provider;
      const statement: Statement = {
        id: randomHandle(), institution: attempt.institution.name, accountId: mine.id,
        bankAccount: account.identity === null ? null : digest([provider, attempt.institution.ref, account.identity]),
        complete: reading.incomplete.length === 0, booked: reading.booked, bookedBalance: reading.bookedBalance?.amount ?? null,
        keys: Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, digest(key)])), version: "",
      };
      const found = await compare(db, mine.id, statement);
      statement.version = digest(found);
      attempt.statement = statement;
      comparison = { status: "compared", ...found, readingId: statement.id, blocked: await importBlock(db, mine, statement), balance: mine.balance };
    }
  }
  return { ok: true, reading: { ...reading, period, readAt: new Date().toISOString(), comparison } };
}

/** Cancels or disconnects: this copy forgets first, then tells the provider. */
export async function endBankConsent(attemptId: string): Promise<{ revoked: boolean }> {
  const userId = await requireBanking();
  return { revoked: findAttempt(attemptId, userId) ? await endAttempt(attemptId) : true };
}

/** The reading a request names, while its authorisation is still held. */
function heldStatement(attemptId: string, readingId: string, userId: string): Statement | null {
  const attempt = findAttempt(attemptId, userId);
  return attempt?.consent && attempt.statement?.id === readingId ? attempt.statement : null;
}

/**
 * Records the reading on screen. The browser sends which movements and what was
 * decided about them; every figure comes from the reading kept here.
 */
export async function importBankMovements(attemptId: string, readingId: string, from: string, choices: Choices, requestId: string): Promise<ImportOutcome> {
  const userId = await requireBanking();
  const decided = choices && typeof choices === "object" && !Array.isArray(choices) ? Object.entries(choices) : null;
  if (typeof readingId !== "string" || calendarDay(from) === null || typeof requestId !== "string" || !isQuickEntryId(requestId)
    || !decided || decided.length > READING_LIMITS.movements || decided.some(([id, choice]) => id.length > 20 || typeof choice !== "string" || choice.length > 200)) throw new Error("Invalid import request.");
  const outcome = await commitBankImport({ requestId, readingId, from, choices: Object.fromEntries(decided) }, () => heldStatement(attemptId, readingId, userId));
  if (outcome.ok) invalidate();
  return outcome;
}

/** Takes back one import made here. Entries changed since then stay. */
export async function undoBankMovements(importId: string): Promise<{ removed: number; kept: number } | null> {
  await requireBanking();
  if (typeof importId !== "string") throw new Error("Import not found");
  const [record] = await db.select({ columnMapping: imports.columnMapping }).from(imports).where(eq(imports.id, importId));
  if (record && record.columnMapping !== BANK_IMPORT) throw new Error("Import not found");
  return undoBankImport(importId);
}

/** Sets the account to the bank's booked balance, by the app's usual correction. `seen` is what the page showed. */
export async function adoptBankBalance(attemptId: string, readingId: string, seen: string, requestId: string): Promise<ManualEntryResult> {
  const userId = await requireBanking();
  const statement = heldStatement(attemptId, readingId, userId);
  const [account] = statement ? await db.select().from(accounts).where(and(eq(accounts.id, statement.accountId), eq(accounts.active, true))) : [];
  if (!statement || statement.bookedBalance === null || !account || (await importBlock(db, account, statement)) !== null) return { error: "Read the account again before continuing." };
  const form = new FormData();
  for (const [name, value] of Object.entries({ requestId, accountId: account.id, newBalance: statement.bookedBalance, classification: "correction", expectedBalance: String(seen) })) form.set(name, value);
  return submitAccountBalance(form);
}
