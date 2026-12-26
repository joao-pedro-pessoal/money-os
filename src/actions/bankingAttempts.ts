// Internal: short-lived bank authorisations. Never a Server Action.
import { createHash, randomBytes } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { db } from "@/db/client";
import { bankSealed } from "@/db/schema";
import { KEEP_DAYS } from "@/lib/banking/automatic";
import { bankingConfig, keepsConnections, type KeepingConfig } from "@/lib/banking/config";
import { BankingProviderError, type BankAccount, type BankingFailure, type BankingProvider, type Consent, type Institution } from "@/lib/banking/types";
import type { Statement, Store } from "./bankingImport";
import { bankProvider, type FoundReading } from "./bankingReading";
import { seal, unseal } from "./bankingVault";

/**
 * One authorisation, from "connect" to "disconnect".
 *
 * Kept in memory: closing the program forgets it, and what is meant to last is
 * sealed elsewhere (`bankingVault.ts`) only once the person turned it on. That
 * makes it the one exception to "no module-level state about someone", so each
 * entry names its person, is looked up by an id nobody can guess *and* that
 * person, and expires.
 *
 * On a hosted copy the bank's answer can reach another server than the one that
 * asked, so there each attempt is a sealed row instead, written back by
 * `saveAttempt` after every change, and `sweepAttempts` does the expiring.
 */
export interface Attempt {
  userId: string;
  institution: Institution;
  provider: BankingProvider;
  /** What the bank must bring back. Unlike the attempt's id, it leaves this computer. */
  state: string;
  /** The signed-in browser that started, as a digest of its session cookie. */
  browser: string | null;
  /** Waiting for the bank's answer; taken by the first answer that arrives. */
  request: string | null;
  consent: Consent | null;
  failure: BankingFailure | null;
  /** The browser's name for each account, in place of the bank's own id. */
  accounts: Map<string, BankAccount>;
  /** What the bank last answered for each account, so choosing where it goes asks nothing again. */
  readings: Map<string, FoundReading & { readAt: string }>;
  /** The last reading compared with an account, which is the one that can be imported. */
  statement: Statement | null;
  /** The person asked for an authorisation long enough to be read again later. */
  lasting: boolean;
  /** The sealed copy of this authorisation. From then on ending the attempt no longer ends the access. */
  kept: string | null;
  expiresAt: number;
}

export const ATTEMPT_MS = 15 * 60_000;
const MAX_ATTEMPTS = 20;

// The page, its actions and the return address may be separate bundles in one process.
const shared = globalThis as typeof globalThis & { moneyosBankingAttempts?: Map<string, Attempt> };
const attempts = (shared.moneyosBankingAttempts ??= new Map());

export const randomHandle = () => randomBytes(24).toString("base64url");
export const browserDigest = (sessionCookie: string) => createHash("sha256").update(sessionCookie).digest("base64url");

type Opened = Omit<Attempt, "expiresAt" | "consent" | "failure" | "accounts" | "readings" | "statement" | "lasting" | "kept"> & Partial<Attempt>;

/** The settings of a hosted copy, or null where attempts live in memory. */
function hostedHere(): KeepingConfig | null {
  const config = bankingConfig(process.env);
  return keepsConnections(config) && config.store === "database" ? config : null;
}

const row = (id: string) => and(eq(bankSealed.id, id), eq(bankSealed.kind, "attempt"));

async function sealAttempt(config: KeepingConfig, id: string, attempt: Attempt): Promise<string> {
  const held: Omit<Attempt, "provider"> & { provider?: BankingProvider } = { ...attempt };
  delete held.provider;
  return (await seal(config, id, { ...held, accounts: [...attempt.accounts], readings: [...attempt.readings] })).toString("base64");
}

async function openSealed(config: KeepingConfig, id: string, sealed: string): Promise<Attempt> {
  const held = await unseal(config, id, Buffer.from(sealed, "base64"));
  const accounts = new Map<string, BankAccount>(held.accounts);
  return { ...held, accounts, readings: new Map(held.readings), provider: bankProvider(config, [...accounts.values()]) };
}

export async function openAttempt(opened: Opened, now = Date.now()): Promise<string> {
  const id = randomHandle(), hosted = hostedHere();
  const attempt: Attempt = { consent: null, failure: null, accounts: new Map(), readings: new Map(), statement: null, lasting: false, kept: null, ...opened, expiresAt: now + ATTEMPT_MS };
  if (hosted) {
    await sweepAttempts();
    await db.insert(bankSealed).values({ id, kind: "attempt", state: attempt.request === null ? null : browserDigest(attempt.state), sealed: await sealAttempt(hosted, id, attempt), createdAt: new Date(now) });
    return id;
  }
  for (const [old, { expiresAt }] of attempts) if (expiresAt <= now) void endAttempt(old);
  while (attempts.size >= MAX_ATTEMPTS) void endAttempt(attempts.keys().next().value!);
  attempts.set(id, attempt);
  // Forgetting is not enough once a bank has said yes: its side is ended too.
  setTimeout(() => void endAttempt(id), ATTEMPT_MS).unref();
  return id;
}

/** `store` is the transaction to look in, for whoever has one open. */
export async function findAttempt(id: unknown, userId: string, store?: Store): Promise<Attempt | null> {
  if (typeof id !== "string") return null;
  const hosted = hostedHere(), now = Date.now();
  if (hosted) {
    const [found] = await (store ?? db).select({ sealed: bankSealed.sealed }).from(bankSealed).where(row(id));
    // Sealed with a key that has since changed: the same as gone.
    const attempt = found ? await openSealed(hosted, id, found.sealed).catch(unlessSetup) : null;
    return attempt && attempt.userId === userId && attempt.expiresAt > now ? attempt : null;
  }
  const attempt = attempts.get(id);
  if (!attempt || attempt.userId !== userId) return null;
  if (attempt.expiresAt <= now) { void endAttempt(id); return null; }
  return attempt;
}

/** The attempt a returning browser belongs to: same person, same browser, still waiting. */
export async function findReturning(state: string, userId: string, browser: string): Promise<string | null> {
  const ids = hostedHere()
    ? (await db.select({ id: bankSealed.id }).from(bankSealed).where(and(eq(bankSealed.kind, "attempt"), eq(bankSealed.state, browserDigest(state))))).map(r => r.id)
    : [...attempts.keys()];
  for (const id of ids) {
    const attempt = hostedHere() ? await findAttempt(id, userId) : attempts.get(id);
    if (attempt && attempt.state === state && attempt.browser === browser && attempt.request !== null && await findAttempt(id, userId)) return id;
  }
  return null;
}

/**
 * Keeps what changed. False when the attempt was ended meanwhile, or, with
 * `unlessFailed`, closed: then nothing was kept.
 */
export async function saveAttempt(id: string, attempt: Attempt, unlessFailed = false): Promise<boolean> {
  const hosted = hostedHere();
  // In memory the attempt is one object, already changed.
  if (!hosted) return attempts.get(id) === attempt && !(unlessFailed && attempt.failure);
  return db.transaction(async store => {
    const [found] = await store.select({ sealed: bankSealed.sealed }).from(bankSealed).where(row(id)).for("update");
    if (!found || (unlessFailed && (await openSealed(hosted, id, found.sealed)).failure)) return false;
    await store.update(bankSealed).set({ sealed: await sealAttempt(hosted, id, attempt), ...(attempt.request === null ? { state: null } : {}) }).where(row(id));
    return true;
  });
}

/** Takes the right to use the bank's answer: whoever comes second finds it taken. */
async function claim(id: string, attempt: Attempt): Promise<string | null> {
  const { request } = attempt;
  if (request === null) return null;
  attempt.request = null; // Before the first await: a second answer finds nothing.
  if (!hostedHere()) return request;
  const taken = await db.update(bankSealed).set({ state: null }).where(and(row(id), eq(bankSealed.state, browserDigest(attempt.state)))).returning({ id: bankSealed.id });
  return taken.length > 0 ? request : null;
}

/** Forgets first, then tells the provider, unless the access was kept. False when the provider did not confirm. */
export async function endAttempt(id: string): Promise<boolean> {
  const hosted = hostedHere();
  let attempt: Attempt | undefined;
  if (hosted) {
    // Locked, so an access that arrives just now is either seen here or finds the attempt gone.
    attempt = await db.transaction(async store => {
      const [found] = await store.select({ sealed: bankSealed.sealed }).from(bankSealed).where(row(id)).for("update");
      const last = found && await openSealed(hosted, id, found.sealed).catch(unlessSetup);
      await store.delete(bankSealed).where(row(id));
      return last ?? undefined;
    });
  } else {
    attempt = attempts.get(id);
    attempts.delete(id);
  }
  return attempt?.consent && attempt.kept === null ? giveBack(attempt, attempt.consent) : true;
}

/** Whether a hosted copy still holds an attempt, which may have an access to give back. */
export async function holdsAttempts(config: KeepingConfig): Promise<boolean> {
  if (config.store !== "database") return false;
  return (await db.select({ id: bankSealed.id }).from(bankSealed).where(eq(bankSealed.kind, "attempt")).limit(1)).length > 0;
}

/** On a hosted copy, ends what ran out of time. One whose end the bank did not confirm is tried again next time. */
export async function sweepAttempts(): Promise<void> {
  const hosted = hostedHere();
  if (!hosted) return;
  const old = await db.select().from(bankSealed).where(and(eq(bankSealed.kind, "attempt"), lt(bankSealed.createdAt, new Date(Date.now() - ATTEMPT_MS))));
  for (const { id, sealed, createdAt } of old) {
    const attempt = await openSealed(hosted, id, sealed).catch(unlessSetup);
    const settled = attempt !== null && (!attempt.consent || attempt.kept !== null || await giveBack(attempt, attempt.consent));
    // No access asked for here outlives this.
    if (settled || Date.now() - createdAt.getTime() > KEEP_DAYS * 86_400_000) await db.delete(bankSealed).where(row(id));
  }
}

/** A key that cannot be used is a fault to put right, not an attempt that is gone. */
function unlessSetup(error: unknown): null {
  if (error instanceof BankingProviderError && error.reason === "authentication_required") return null;
  throw error;
}

async function giveBack(attempt: Attempt, consent: Consent): Promise<boolean> {
  try { await attempt.provider.revoke(consent.ref); return true; }
  catch (error) {
    // Already ended at the bank: there is nothing left to give back.
    if (error instanceof BankingProviderError && (error.reason === "expired" || error.reason === "authentication_required")) return true;
    console.error("banking_revoke_failed");
    return false;
  }
}

/** Takes the bank's answer, once. The outcome stays on the attempt for the page to ask about. */
export async function answerAttempt(id: string, attempt: Attempt, code: string | null): Promise<void> {
  const request = await claim(id, attempt);
  if (request === null) return;
  let consent: Consent | null = null;
  try {
    if (code === null) throw new BankingProviderError("refused");
    consent = await attempt.provider.completeConsent(request, code);
    const accounts = await attempt.provider.listAccounts(consent.ref);
    // Cancelled, given up on or expired while the bank was answering: nobody is left to use it.
    if (attempt.failure) { await giveBack(attempt, consent); return; }
    for (const account of accounts) attempt.accounts.set(randomHandle(), account);
    attempt.consent = consent;
    if (!(await saveAttempt(id, attempt, true))) { attempt.consent = null; await giveBack(attempt, consent); }
  } catch (error) {
    if (!(error instanceof BankingProviderError)) console.error("banking_provider_failed");
    if (consent) { attempt.consent = null; await giveBack(attempt, consent); }
    attempt.failure = error instanceof BankingProviderError ? error.reason : "unavailable";
    await saveAttempt(id, attempt);
  }
}
