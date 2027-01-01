"use server";

import { cookies } from "next/headers";
import { and, count, desc, eq, gte, inArray, isNotNull, sum } from "drizzle-orm";
import { db } from "@/db/client";
import { accountConnections, accounts, bankConnections, bankMovementLinks, categories, imports, transactions } from "@/db/schema";
import { localDay } from "@/lib/calendar/localDay";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { endedBecause, endsSoon, KEEP_DAYS, restingToday, type ConnectionProblem } from "@/lib/banking/automatic";
import { keepsConnections, type KeepingConfig } from "@/lib/banking/config";
import { FIXTURE_APPROVAL } from "@/lib/banking/fixture";
import { calendarDay, periodEnding, READING_LIMITS, type Reading } from "@/lib/banking/reading";
import type { Choices } from "@/lib/banking/reconcile";
import { BankingProviderError, type BankingFailure, type FixtureScenario, type Period } from "@/lib/banking/types";
import { isQuickEntryId } from "@/lib/money/manualEntry";
import { settleCharges } from "./automaticCharges";
import { bankingHere, requireBanking } from "./bankingAccess";
import { answerAttempt, browserDigest, endAttempt, findAttempt, openAttempt, randomHandle, saveAttempt, type Attempt } from "./bankingAttempts";
import { BANK_IMPORT, commitBankImport, compare, digest, followBalance, importBlock, NEW_ACCOUNT, suggestCategories, type Comparison, type ImportBlock, type ImportOutcome, type Statement, type Store } from "./bankingImport";
import { giveBackUnused, sweepKept } from "./bankingOpening";
import { bankAccountDigest, bankProvider, PERIOD_DAYS, readPeriod, SHORT_PERIOD_DAYS, statementFrom } from "./bankingReading";
import { keep, openKept, requireStore } from "./bankingVault";
import { invalidate, undoBankImport } from "./importService";
import { writeSnapshot } from "./snapshots";

/**
 * Looking at a bank account, for the owner. Reading never writes to the ledger.
 * Importing, undoing and following the bank's balance do, each on its own
 * explicit request, and only in the ledger those banks belong to (`ledgerAccepts`).
 *
 * Every export checks who is asking before it reads its arguments, and answers
 * with handles of its own instead of the bank's identifiers.
 */

type Failure = { ok: false; reason: BankingFailure };
export type BankInstitutionView = { id: string; name: string; country: string; scenario: FixtureScenario | null };
export type BankAccountView = {
  id: string; name: string; ending: string; currency: string;
  /** Your account that already receives from this one, so a new one is not made beside it. */
  home: string | null;
  /** Why nothing from it can be saved. */
  blocked: Extract<ImportBlock, "not_euro" | "no_identity"> | null;
};
/** Asked for in place of one of the person's accounts: make one, when saving. */
const NEW = "new";
export type BankComparison =
  | (Comparison & {
      status: "compared";
      /** Names this reading to `importBankMovements`; the figures stay on the server. */
      readingId: string;
      blocked: ImportBlock | null;
      /** The category last given to an entry with the same description, by movement. */
      categories: Record<string, string>;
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
    return { ok: true, url, attemptId: await openAttempt({ userId, institution, provider, state, browser: session ? browserDigest(session) : null, request, lasting: lasting === true }) };
  } catch (error) { return failure(error); }
}

type Connected = { ok: true; institution: string; validUntil: string; accounts: BankAccountView[]; lasting: boolean };

/**
 * What came of an attempt. Asking twice gives the same answer; asking while it
 * still waits means the person came back without one, and closes it to a later one.
 */
async function outcome(attemptId: string, attempt: Attempt | null): Promise<Connected | Failure> {
  if (attempt?.consent) {
    const { provider } = (await bankingHere())!;
    const found = [...attempt.accounts].map(([id, account]) => ({ id, account, digest: bankAccountDigest(provider, attempt.institution, account) }));
    const homes = await homesOf(found.flatMap(f => f.digest ?? []));
    return {
      ok: true,
      institution: attempt.institution.name,
      validUntil: attempt.consent.validUntil,
      lasting: attempt.lasting,
      accounts: found.map(({ id, account: { name, ending, currency }, digest }) => ({ id, name, ending, currency, home: homes.get(digest ?? "") ?? null, blocked: digest === null ? "no_identity" : currency !== "EUR" ? "not_euro" : null })),
    };
  }
  if (attempt && (attempt.request !== null || !attempt.failure)) { attempt.request = null; attempt.failure ??= "authentication_required"; await saveAttempt(attemptId, attempt); }
  return { ok: false, reason: attempt?.failure ?? "authentication_required" };
}

/** The account here that a bank account feeds: the one read on opening, else the last one it was imported into. */
async function homesOf(digests: string[]): Promise<Map<string, string>> {
  if (digests.length === 0) return new Map();
  const [links, connections] = await Promise.all([
    db.select({ bankAccount: bankMovementLinks.bankAccount, accountId: bankMovementLinks.accountId }).from(bankMovementLinks)
      .innerJoin(accounts, and(eq(accounts.id, bankMovementLinks.accountId), eq(accounts.active, true)))
      .where(and(inArray(bankMovementLinks.bankAccount, digests), isNotNull(bankMovementLinks.transactionId))).orderBy(bankMovementLinks.createdAt),
    db.select({ bankAccount: bankConnections.bankAccount, accountId: bankConnections.accountId }).from(bankConnections)
      .innerJoin(accounts, and(eq(accounts.id, bankConnections.accountId), eq(accounts.active, true)))
      .where(inArray(bankConnections.bankAccount, digests)),
  ]);
  return new Map([...links, ...connections].map(({ bankAccount, accountId }) => [bankAccount, accountId]));
}

/** The answer given on the pretend bank page. Accepted once per attempt. */
export async function completeBankConsent(attemptId: string, approved: boolean): Promise<Connected | Failure> {
  const userId = await requireBanking();
  const attempt = await findAttempt(attemptId, userId);
  // A real bank answers at its return address, never from this page.
  if (!attempt?.request || attempt.browser !== null) return { ok: false, reason: "authentication_required" };
  await answerAttempt(attemptId, attempt, approved === true ? FIXTURE_APPROVAL : null);
  return outcome(attemptId, attempt);
}

/** Asked by the page once the bank has sent the person back to it. */
export async function resumeBankConsent(attemptId: string): Promise<Connected | Failure> {
  const userId = await requireBanking();
  return outcome(attemptId, await findAttempt(attemptId, userId));
}

/**
 * Balances and movements of one authorised account, optionally beside one of
 * yours, or beside none yet ("new"). `held` takes what the bank last answered
 * in this attempt, when there is such an answer, instead of asking it again.
 */
export async function readBankAccount(attemptId: string, bankAccountId: string, compareWith?: string | null, held = false): Promise<{ ok: true; reading: BankReadingView } | Failure> {
  const userId = await requireBanking();
  const attempt = await findAttempt(attemptId, userId);
  const account = typeof bankAccountId === "string" ? attempt?.accounts.get(bankAccountId) : undefined;
  if (!attempt?.consent || !account) return { ok: false, reason: "authentication_required" };
  const { provider, consent } = attempt;

  let read = held === true ? attempt.readings.get(bankAccountId) : undefined;
  if (!read) {
    try { read = { ...(await readPeriod(provider, consent.ref, account, periodEnding(localDay(), PERIOD_DAYS), periodEnding(localDay(), SHORT_PERIOD_DAYS)))!, readAt: new Date().toISOString() }; }
    catch (error) { return failure(error); }
    attempt.readings.set(bankAccountId, read);
  }
  const { reading, period, readAt } = read;

  // One reading at a time can be imported: the last one shown.
  attempt.statement = null;
  let comparison: BankComparison | null = null;
  if (compareWith) {
    if (typeof compareWith !== "string") throw new Error("Account not found");
    const [mine] = compareWith === NEW ? [] : await db.select().from(accounts)
      .where(and(eq(accounts.id, compareWith), eq(accounts.active, true), eq(accounts.accountType, "bank")));
    if (!mine && compareWith !== NEW) throw new Error("Account not found");
    if (mine && mine.currency !== reading.currency) comparison = { status: "other_currency" };
    else {
      const bankAccount = bankAccountDigest((await bankingHere())!.provider, attempt.institution, account);
      const statement = statementFrom(randomHandle(), attempt.institution.name, bankAccount, account, mine?.id ?? null, read);
      const found = await compare(db, statement.accountId, statement);
      statement.version = digest(found);
      attempt.statement = statement;
      const [connection] = bankAccount === null ? [] : await db.select({ startsOn: bankConnections.startsOn }).from(bankConnections).where(eq(bankConnections.bankAccount, bankAccount));
      const blocked = await importBlock(db, mine ?? { ...NEW_ACCOUNT, currency: reading.currency }, statement);
      comparison = {
        status: "compared", ...found, readingId: statement.id, startsOn: connection?.startsOn ?? null, categories: await suggestCategories(db, reading.booked),
        blocked: blocked ?? (!mine && statement.bookedBalance === null ? "no_balance" : null),
      };
    }
  }
  await saveAttempt(attemptId, attempt);
  return { ok: true, reading: { ...reading, period, readAt, comparison } };
}

/**
 * Cancels, disconnects or closes: this copy forgets first, then tells the
 * provider. An account read on opening goes on being read; that ends with
 * `disconnectBank`.
 */
export async function endBankConsent(attemptId: string): Promise<{ revoked: boolean }> {
  const userId = await requireBanking();
  const attempt = await findAttempt(attemptId, userId);
  if (!attempt) return { revoked: true };
  const revoked = await endAttempt(attemptId);
  return { revoked: attempt.kept === null ? revoked : await giveBackUnused(await keepingHere(), attempt.kept) };
}

/** The reading a request names, while its authorisation is still held. */
async function heldStatement(attemptId: string, readingId: string, userId: string, store: Store): Promise<Statement | null> {
  const attempt = await findAttempt(attemptId, userId, store);
  return attempt?.consent && attempt.statement?.id === readingId ? attempt.statement : null;
}

export type ImportOptions = {
  /** The category beside each movement on screen, by its id. */
  categories?: Record<string, string>;
  /** Read this account again whenever the app is opened. */
  lasting?: boolean;
  /** Keep the balance here at what the bank says. */
  balance?: boolean;
};

/** Short texts by movement, copied out of what the browser sent, or null. */
function byMovement(given: unknown): Record<string, string> | null {
  if (!given || typeof given !== "object" || Array.isArray(given)) return null;
  const pairs = Object.entries(given);
  return pairs.length > READING_LIMITS.movements || pairs.some(([id, value]) => id.length > 20 || typeof value !== "string" || value.length > 200) ? null : Object.fromEntries(pairs);
}

/**
 * Records the reading on screen. The browser sends which movements and what was
 * decided about them; every figure comes from the reading kept here.
 */
export async function importBankMovements(attemptId: string, readingId: string, from: string, choices: Choices, requestId: string, options: ImportOptions = {}): Promise<ImportOutcome | Failure> {
  const userId = await requireBanking();
  const decided = byMovement(choices), filed = byMovement(options?.categories ?? {});
  const lasting = options?.lasting === true, balance = options?.balance === true;
  if (typeof readingId !== "string" || calendarDay(from) === null || typeof requestId !== "string" || !isQuickEntryId(requestId) || !decided || !filed) throw new Error("Invalid import request.");
  const attempt = await findAttempt(attemptId, userId);
  if (lasting && attempt?.consent) {
    if (!attempt.lasting) throw new Error("Invalid import request.");
    // Sealed first: a connection whose authorisation could not be kept would be
    // one that never reads. If the import then fails, the sealed copy is used by
    // the next try, or given back by `sweepKept`.
    if (attempt.kept === null) try { attempt.kept = await keep(await keepingHere(), { consent: attempt.consent.ref, validUntil: attempt.consent.validUntil, institution: attempt.institution, accounts: [...attempt.accounts.values()] }); await saveAttempt(attemptId, attempt); }
    catch (error) { return failure(error); }
  }
  const keeping = lasting && attempt?.consent && attempt.kept ? { consent: attempt.kept, validUntil: attempt.consent.validUntil } : null;
  const saved = await commitBankImport({ requestId, readingId, from, choices: decided, filed, balance, lasting, keep: keeping }, store => heldStatement(attemptId, readingId, userId, store));
  if (saved.ok) {
    if (keeping) await sweepKept(await keepingHere());
    // The import stands whatever comes of this; opening the app looks again.
    await settleCharges(new Date(), false).catch(() => console.error("automatic_charges_failed"));
    invalidate();
  }
  return saved;
}

export type BankConnectionView = {
  id: string; institution: string; ending: string; accountId: string; account: string;
  validUntil: string; startsOn: string; lastReadAt: string | null; waiting: number;
  problem: ConnectionProblem | null;
  /** Nothing more is read by itself today. */
  resting: boolean;
  /** The bank's permission is about to run out. */
  endsSoon: boolean;
  currency: string; balance: string;
  /** What the bank said in the last whole reading; null when it did not say. */
  bankBalance: string | null;
  keepBalance: boolean;
  /** Movements of this month that came from this bank account. */
  thisMonth: number;
};

/** The accounts read on opening, with nothing asked of any bank. */
export async function listBankConnections(): Promise<BankConnectionView[]> {
  await requireBanking();
  const now = new Date(), today = localDay(now);
  const [rows, entered] = await Promise.all([
    db.select({ connection: bankConnections, account: accounts }).from(bankConnections)
      .innerJoin(accounts, eq(accounts.id, bankConnections.accountId)).orderBy(bankConnections.createdAt, bankConnections.id),
    db.select({ bankAccount: bankMovementLinks.bankAccount, count: count() }).from(bankMovementLinks)
      .innerJoin(transactions, eq(transactions.id, bankMovementLinks.transactionId))
      .where(and(isNotNull(bankMovementLinks.writtenAs), gte(transactions.date, new Date(`${today.slice(0, 7)}-01T00:00:00Z`)))).groupBy(bankMovementLinks.bankAccount),
  ]);
  const thisMonth = new Map(entered.map(e => [e.bankAccount, e.count]));
  return rows.map(({ connection: c, account }) => ({
    id: c.id, institution: c.institution, ending: c.ending, accountId: account.id, account: account.name, validUntil: c.validUntil.toISOString(), startsOn: c.startsOn,
    lastReadAt: c.lastReadAt?.toISOString() ?? null, waiting: c.waiting, resting: restingToday(c, today), endsSoon: endsSoon(c, now),
    problem: endedBecause(c, now) ?? c.problem as ConnectionProblem | null,
    currency: account.currency, balance: account.balance, bankBalance: c.bankBalance, keepBalance: c.keepBalance, thisMonth: thisMonth.get(c.bankAccount) ?? 0,
  }));
}

export type BankImportView = {
  id: string; institution: string; account: string | null; at: string;
  /** What is still here from it. */
  entries: number; net: string; currency: string;
  /** Entries that were already here and were matched. */
  matched: number;
};

/** What came in from banks, newest first. */
export async function listBankHistory(): Promise<BankImportView[]> {
  await requireBanking();
  const rows = await db.select({ record: imports, account: accounts.name, currency: accounts.currency, entries: count(transactions.id), net: sum(transactions.amount) }).from(imports)
    .leftJoin(accounts, eq(accounts.id, imports.accountId)).leftJoin(transactions, eq(transactions.importId, imports.id))
    .where(eq(imports.columnMapping, BANK_IMPORT)).groupBy(imports.id, accounts.id).orderBy(desc(imports.createdAt)).limit(50);
  return rows.map(({ record, account, currency, entries, net }) => ({
    id: record.id, institution: record.fileName, account, at: record.createdAt.toISOString(), entries, net: net ?? "0.00", currency: currency ?? "EUR", matched: Number(record.rowsDuplicated),
  }));
}

export type BankTargets = {
  accounts: { id: string; name: string; institution: string; balance: string; currency: string;
    /** Already fed by something else, so it cannot be chosen. */
    taken: boolean;
    /** The bank that feeds it now, when it is one read on opening. */
    bank: string | null }[];
  categories: { id: string; name: string; kind: string }[];
};

/** Where movements can go, and what they can be filed under. */
export async function listBankTargets(): Promise<BankTargets> {
  await requireBanking();
  const [mine, synced, banks, filed] = await Promise.all([
    db.select().from(accounts).where(and(eq(accounts.active, true), eq(accounts.accountType, "bank"), eq(accounts.balanceMeaning, "cash_only"), eq(accounts.currency, "EUR"))).orderBy(accounts.createdAt, accounts.id),
    db.select({ accountId: accountConnections.accountId }).from(accountConnections),
    db.select({ accountId: bankConnections.accountId, institution: bankConnections.institution }).from(bankConnections),
    db.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories).orderBy(categories.name),
  ]);
  return {
    accounts: mine.map(({ id, name, institution, balance, currency }) => ({ id, name, institution, balance, currency, taken: synced.some(s => s.accountId === id), bank: banks.find(b => b.accountId === id)?.institution ?? null })),
    categories: filed,
  };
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
    const attemptId = await openAttempt({ userId, institution: kept.institution, provider, state: randomHandle(), browser: null, request: null, consent, accounts: handles, lasting: true, kept: row.consent });
    const connected = await outcome(attemptId, await findAttempt(attemptId, userId));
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

/** Whether the balance here follows the bank's. Turning it on starts from what the bank last said. */
export async function followBankBalance(connectionId: string, follow: boolean): Promise<void> {
  await requireBanking();
  if (typeof connectionId !== "string" || typeof follow !== "boolean") throw new Error("Connection not found");
  const moved = await db.transaction(async store => {
    const [found] = await store.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
    // The account first, in the order an import takes them.
    const [account] = found ? await store.select().from(accounts).where(and(eq(accounts.id, found.accountId), eq(accounts.active, true))).for("update") : [];
    if (!account || (await importBlock(store, account, { complete: true, bankAccount: found.bankAccount })) !== null) throw new Error("Connection not found");
    const [connection] = await store.update(bankConnections).set({ keepBalance: follow }).where(eq(bankConnections.id, connectionId)).returning();
    if (!connection || !follow || !(await followBalance(store, account, connection.bankBalance))) return null;
    return { id: account.id, balance: Number(connection.bankBalance), currency: account.currency };
  });
  if (moved) await writeSnapshot(moved.id, moved.balance, moved.currency);
  invalidate();
}
