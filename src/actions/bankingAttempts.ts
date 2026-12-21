// Internal: short-lived bank authorisations in this process. Never a Server Action.
import { randomBytes } from "node:crypto";
import type { BankAccount, BankingProvider, Consent, Institution } from "@/lib/banking/types";

/**
 * One authorisation, from "connect" to "disconnect".
 *
 * Kept in memory because nothing about a bank is written down in this delivery:
 * closing the program forgets it. That makes it the one exception to "no
 * module-level state about someone", so each entry names its person, is looked
 * up by an id nobody can guess *and* that person, and expires.
 */
export interface Attempt {
  userId: string;
  institution: Institution;
  provider: BankingProvider;
  /** Waiting for the bank's answer; taken by the first answer that arrives. */
  request: string | null;
  consent: Consent | null;
  /** The browser's name for each account, in place of the bank's own id. */
  accounts: Map<string, BankAccount>;
  expiresAt: number;
}

export const ATTEMPT_MS = 15 * 60_000;
const MAX_ATTEMPTS = 20;

// The page and its actions may be separate bundles in one process.
const shared = globalThis as typeof globalThis & { moneyosBankingAttempts?: Map<string, Attempt> };
const attempts = (shared.moneyosBankingAttempts ??= new Map());

export const randomHandle = () => randomBytes(24).toString("base64url");

export function openAttempt(attempt: Omit<Attempt, "expiresAt">, now = Date.now()): string {
  for (const [id, old] of attempts) if (old.expiresAt <= now) attempts.delete(id);
  while (attempts.size >= MAX_ATTEMPTS) attempts.delete(attempts.keys().next().value!);
  const id = randomHandle();
  attempts.set(id, { ...attempt, expiresAt: now + ATTEMPT_MS });
  return id;
}

export function findAttempt(id: unknown, userId: string, now = Date.now()): Attempt | null {
  const attempt = typeof id === "string" ? attempts.get(id) : undefined;
  if (!attempt || attempt.userId !== userId) return null;
  if (attempt.expiresAt <= now) { attempts.delete(id as string); return null; }
  return attempt;
}

export function closeAttempt(id: string): void {
  attempts.delete(id);
}
