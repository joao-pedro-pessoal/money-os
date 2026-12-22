"use server";

import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { accounts, bankConnections, imports } from "@/db/schema";
import { localDay } from "@/lib/calendar/localDay";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { endedBecause, KEEP_DAYS, restingToday, type ConnectionProblem } from "@/lib/banking/automatic";
import { keepsConnections, type KeepingConfig } from "@/lib/banking/config";
import { FIXTURE_APPROVAL } from "@/lib/banking/fixture";
import { calendarDay, periodEnding, READING_LIMITS, type Reading } from "@/lib/banking/reading";
import type { Choices } from "@/lib/banking/reconcile";
import { BankingProviderError, type BankingFailure, type FixtureScenario, type Period } from "@/lib/banking/types";
import { isQuickEntryId } from "@/lib/money/manualEntry";
import type { ManualEntryResult } from "@/lib/money/manualRequest";
import { submitAccountBalance } from "./accounts";
import { bankingHere, requireBanking } from "./bankingAccess";
import { answerAttempt, browserDigest, endAttempt, findAttempt, openAttempt, randomHandle, type Attempt } from "./bankingAttempts";
import { BANK_IMPORT, commitBankImport, compare, digest, importBlock, type Comparison, type ImportBlock, type ImportOutcome, type Statement } from "./bankingImport";
import { giveBackUnused, sweepKept } from "./bankingOpening";
import { bankAccountDigest, bankProvider, PERIOD_DAYS, readPeriod, SHORT_PERIOD_DAYS, statementFrom } from "./bankingReading";
import { keep, openKept, requireStore } from "./bankingVault";
import { invalidate, undoBankImport } from "./importService";

/**
 * Looking at a bank account, for the owner, on their own computer. Reading never
 * writes to the ledger. Importing, undoing and taking the bank's balance do, each
 * on its own explicit request, and only in the test database (`isTestLedger`).
 *
 * Every export checks who is asking before it reads its arguments, and answers
 * with handles of its own instead of the bank's identifiers.
 */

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
      /** First day chosen for this account when it is already read on opening. */
      startsOn: string | null;
    })
  | { status: "other_currency" };
export type BankReadingView = Reading & { period: Period; readAt: string; comparison: BankComparison | null };

/** A bank's refusal is an answer; anything else is a fault and names no detail. */
function failure(error: unknown): Failure {
  if (error instanceof BankingProviderError) return { ok: false, reason: error.reason };
  console.error("banking_provider_failed");
  return { ok: false, reason: "unavailable" };
}

const providerHere = async () => bankProvider(await bankingHere());

async function keepingHere(): Promise<KeepingConfig> {
  const config = await bankingHere();
  if (!keepsConnections(config)) throw new BankingProviderError("setup_store");
  return config;
}

export async function listBankInstitutions(): Promise<{ ok: true; institutions: BankInstitutionView[] } | Failure> {
  await requireBanking();
  try {
    const institutions = await (await providerHere()).listInstitutions();
    return { ok: true, institutions: institutions.map(({ ref, name, country, scenario }) => ({ id: ref, name, country, scenario })) };
  } catch (error) { return failure(error); }
}

/**
 * `url` is the bank's own page to go to, or null when the bank is simulated here.
 * `lasting` asks for as long as it takes to be read on opening; otherwise a day,
 * so an authorisation nobody managed to end does not outlive tomorrow.
 */
export async function startBankConsent(institutionId: string, lasting = false): Promise<{ ok: true; attemptId: string; url: string | null } | Failure> {
  const userId = await requireBanking();
  try {
    if (lasting) await requireStore(await keepingHere());
    const provider = await providerHere();
    const institution = (await provider.listInstitutions()).find(i => i.ref === institutionId);
    if (!institution) return { ok: false, reason: "unavailable" };
    const state = randomHandle();
    const { request, url } = await provider.startConsent(institution.ref, state, lasting ? KEEP_DAYS : 1);
    const session = url === null ? undefined : (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    if (url !== null && !session) return { ok: false, reason: "authentication_required" };
    return { ok: true, url, attemptId: openAttempt({ userId, institution, provider, state, browser: session ? browserDigest(session) : null, request, lasting: lasting === true }) };
  } catch (error) { return failure(error); }
}

type Connected = { ok: true; institution: string; validUntil: string; accounts: BankAccountView[]; lasting: boolean };

/**
 * What came of an attempt. Asking twice gives the same answer; asking while it
 * still waits means the person came back without one, and closes it to a later one.
 */
function outcome(attempt: Attempt | null): Connected | Failure {
  if (attempt?.consent) return {
    ok: true,
    institution: attempt.institution.name,
    validUntil: attempt.consent.validUntil,
    lasting: attempt.lasting,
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

  let read: NonNullable<Awaited<ReturnType<typeof readPeriod>>>;
  try { read = (await readPeriod(provider, consent.ref, account, periodEnding(localDay(), PERIOD_DAYS), periodEnding(localDay(), SHORT_PERIOD_DAYS)))!; }
  catch (error) { return failure(error); }
  const { reading, period } = read;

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
      const bankAccount = bankAccountDigest((await bankingHere())!.provider, attempt.institution, account);
      const statement = statementFrom(randomHandle(), attempt.institution.name, bankAccount, mine.id, read);
      const found = await compare(db, mine.id, statement);
      statement.version = digest(found);
      attempt.statement = statement;
      const [connection] = bankAccount === null ? [] : await db.select({ startsOn: bankConnections.startsOn }).from(bankConnections).where(eq(bankConnections.bankAccount, bankAccount));
      comparison = { status: "compared", ...found, readingId: statement.id, blocked: await importBlock(db, mine, statement), balance: mine.balance, startsOn: connection?.startsOn ?? null };
    }
  }
  return { ok: true, reading: { ...reading, period, readAt: new Date().toISOString(), comparison } };
}

/**
 * Cancels, disconnects or closes: this copy forgets first, then tells the
 * provider. An account read on opening goes on being read; that ends with
 * `disconnectBank`.
 */
export async function endBankConsent(attemptId: string): Promise<{ revoked: boolean }> {
  const userId = await requireBanking();
  const attempt = findAttempt(attemptId, userId);
  if (!attempt) return { revoked: true };
  const revoked = await endAttempt(attemptId);
  return { revoked: attempt.kept === null ? revoked : await giveBackUnused(await keepingHere(), attempt.kept) };
}

/** The reading a request names, while its authorisation is still held. */
function heldStatement(attemptId: string, readingId: string, userId: string): Statement | null {
  const attempt = findAttempt(attemptId, userId);
  return attempt?.consent && attempt.statement?.id === readingId ? attempt.statement : null;
}

/**
 * Records the reading on screen. The browser sends which movements and what was
 * decided about them; every figure comes from the reading kept here.
 * `lasting` also reads this account again whenever the app is opened.
 */
export async function importBankMovements(attemptId: string, readingId: string, from: string, choices: Choices, requestId: string, lasting = false): Promise<ImportOutcome | Failure> {
  const userId = await requireBanking();
  const decided = choices && typeof choices === "object" && !Array.isArray(choices) ? Object.entries(choices) : null;
  if (typeof readingId !== "string" || calendarDay(from) === null || typeof requestId !== "string" || !isQuickEntryId(requestId)
    || !decided || decided.length > READING_LIMITS.movements || decided.some(([id, choice]) => id.length > 20 || typeof choice !== "string" || choice.length > 200)) throw new Error("Invalid import request.");
  const attempt = findAttempt(attemptId, userId);
  if (lasting && attempt?.consent) {
    if (!attempt.lasting) throw new Error("Invalid import request.");
    // Sealed first: a connection whose authorisation could not be kept would be
    // one that never reads. If the import then fails, the sealed copy is used by
    // the next try, or given back by `sweepKept`.
    try { attempt.kept ??= await keep(await keepingHere(), { consent: attempt.consent.ref, validUntil: attempt.consent.validUntil, institution: attempt.institution, accounts: [...attempt.accounts.values()] }); }
    catch (error) { return failure(error); }
  }
  const keeping = lasting && attempt?.consent && attempt.kept ? { consent: attempt.kept, validUntil: attempt.consent.validUntil } : null;
  const outcome = await commitBankImport({ requestId, readingId, from, choices: Object.fromEntries(decided), lasting: lasting === true, keep: keeping }, () => heldStatement(attemptId, readingId, userId));
  if (outcome.ok) {
    if (keeping) await sweepKept(await keepingHere());
    invalidate();
  }
  return outcome;
}

export type BankConnectionView = {
  id: string; institution: string; account: string;
  validUntil: string; startsOn: string; lastReadAt: string | null; waiting: number;
  problem: ConnectionProblem | null;
  /** Nothing more is read by itself today. */
  resting: boolean;
};

/** The accounts read on opening, with nothing asked of any bank. */
export async function listBankConnections(): Promise<BankConnectionView[]> {
  await requireBanking();
  const now = new Date(), today = localDay(now);
  const rows = await db.select({ connection: bankConnections, account: accounts.name }).from(bankConnections)
    .innerJoin(accounts, eq(accounts.id, bankConnections.accountId)).orderBy(bankConnections.createdAt, bankConnections.id);
  return rows.map(({ connection: c, account }) => ({
    id: c.id, institution: c.institution, account, validUntil: c.validUntil.toISOString(), startsOn: c.startsOn,
    lastReadAt: c.lastReadAt?.toISOString() ?? null, waiting: c.waiting, resting: restingToday(c, today),
    problem: endedBecause(c, now) ?? c.problem as ConnectionProblem | null,
  }));
}

/** Takes up a saved connection to look at it now, as if the person had just come back from the bank. */
export async function openBankConnection(connectionId: string): Promise<(Connected & { attemptId: string; bankAccountId: string; accountId: string }) | Failure> {
  const userId = await requireBanking();
  if (typeof connectionId !== "string") throw new Error("Connection not found");
  const [row] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
  if (!row) throw new Error("Connection not found");
  try {
    const config = await keepingHere(), provider = bankProvider(config);
    const kept = await openKept(config, row.consent);
    const consent = await provider.resumeConsent(kept.consent, kept.accounts);
    const handles = new Map(kept.accounts.map(account => [randomHandle(), account]));
    const wanted = [...handles].find(([, account]) => bankAccountDigest(config.provider, kept.institution, account) === row.bankAccount);
    if (!wanted) throw new BankingProviderError("authentication_required");
    const attemptId = openAttempt({ userId, institution: kept.institution, provider, state: randomHandle(), browser: null, request: null, consent, accounts: handles, lasting: true, kept: row.consent });
    const connected = outcome(findAttempt(attemptId, userId));
    return connected.ok ? { ...connected, attemptId, bankAccountId: wanted[0], accountId: row.accountId } : connected;
  } catch (error) {
    const failed = failure(error);
    if (endedBecause({ validUntil: row.validUntil, problem: failed.reason }, new Date())) await db.update(bankConnections).set({ problem: failed.reason }).where(eq(bankConnections.id, row.id));
    return failed;
  }
}

/** Stops reading this account. What was imported stays. */
export async function disconnectBank(connectionId: string): Promise<{ revoked: boolean }> {
  await requireBanking();
  if (typeof connectionId !== "string") throw new Error("Connection not found");
  // Gone here first: a reading under way then writes nothing.
  const [row] = await db.delete(bankConnections).where(eq(bankConnections.id, connectionId)).returning();
  if (!row) return { revoked: true };
  const config = await bankingHere();
  return { revoked: keepsConnections(config) && await giveBackUnused(config, row.consent) };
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
