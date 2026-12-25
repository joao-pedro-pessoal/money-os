// Internal: short-lived bank authorisations in this process. Never a Server Action.
import { createHash, randomBytes } from "node:crypto";
import { BankingProviderError, type BankAccount, type BankingFailure, type BankingProvider, type Consent, type Institution } from "@/lib/banking/types";
import type { Statement } from "./bankingImport";
import type { FoundReading } from "./bankingReading";

/**
 * One authorisation, from "connect" to "disconnect".
 *
 * Kept in memory: closing the program forgets it, and what is meant to last is
 * sealed elsewhere (`bankingVault.ts`) only once the person turned it on. That
 * makes it the one exception to "no module-level state about someone", so each
 * entry names its person, is looked up by an id nobody can guess *and* that
 * person, and expires.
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

export function openAttempt(attempt: Opened, now = Date.now()): string {
  for (const [id, old] of attempts) if (old.expiresAt <= now) void endAttempt(id);
  while (attempts.size >= MAX_ATTEMPTS) void endAttempt(attempts.keys().next().value!);
  const id = randomHandle();
  attempts.set(id, { consent: null, failure: null, accounts: new Map(), readings: new Map(), statement: null, lasting: false, kept: null, ...attempt, expiresAt: now + ATTEMPT_MS });
  // Forgetting is not enough once a bank has said yes: its side is ended too.
  setTimeout(() => void endAttempt(id), ATTEMPT_MS).unref();
  return id;
}

export function findAttempt(id: unknown, userId: string, now = Date.now()): Attempt | null {
  const attempt = typeof id === "string" ? attempts.get(id) : undefined;
  if (!attempt || attempt.userId !== userId) return null;
  if (attempt.expiresAt <= now) { void endAttempt(id as string); return null; }
  return attempt;
}

/** The attempt a returning browser belongs to: same person, same browser, still waiting. */
export function findReturning(state: string, userId: string, browser: string): string | null {
  for (const [id, attempt] of attempts)
    if (attempt.state === state && attempt.browser === browser && attempt.request !== null && findAttempt(id, userId)) return id;
  return null;
}

/** Forgets first, then tells the provider, unless the access was kept. False when the provider did not confirm. */
export async function endAttempt(id: string): Promise<boolean> {
  const attempt = attempts.get(id);
  attempts.delete(id);
  return attempt?.consent && attempt.kept === null ? giveBack(attempt, attempt.consent) : true;
}

async function giveBack(attempt: Attempt, consent: Consent): Promise<boolean> {
  try { await attempt.provider.revoke(consent.ref); return true; }
  catch { console.error("banking_revoke_failed"); return false; }
}

/** Takes the bank's answer, once. The outcome stays on the attempt for the page to ask about. */
export async function answerAttempt(id: string, attempt: Attempt, code: string | null): Promise<void> {
  const request = attempt.request;
  if (request === null) return;
  attempt.request = null; // Before the first await: a second answer finds nothing.
  let consent: Consent | null = null;
  try {
    if (code === null) throw new BankingProviderError("refused");
    consent = await attempt.provider.completeConsent(request, code);
    // Cancelled, given up on or expired while the bank was answering: nobody is left to use it.
    if (attempts.get(id) !== attempt || attempt.failure) { await giveBack(attempt, consent); return; }
    for (const account of await attempt.provider.listAccounts(consent.ref)) attempt.accounts.set(randomHandle(), account);
    attempt.consent = consent;
  } catch (error) {
    if (!(error instanceof BankingProviderError)) console.error("banking_provider_failed");
    if (consent) await giveBack(attempt, consent);
    attempt.failure = error instanceof BankingProviderError ? error.reason : "unavailable";
  }
}
