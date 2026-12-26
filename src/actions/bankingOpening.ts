// Internal: accounts at a bank that are read when the app is opened (F38). Never a Server Action.
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { accounts, bankConnections } from "@/db/schema";
import { endedBecause, endsSoon, KEEP_DAYS, onOpening, periodToRead, type ConnectionProblem } from "@/lib/banking/automatic";
import { keepsConnections, type KeepingConfig } from "@/lib/banking/config";
import { BankingProviderError } from "@/lib/banking/types";
import { localDay } from "@/lib/calendar/localDay";
import { bankingAllowed, bankingHere } from "./bankingAccess";
import { ATTEMPT_MS, holdsAttempts, sweepAttempts } from "./bankingAttempts";
import { commitOpeningReading, importBlock, type OpeningResult } from "./bankingImport";
import { bankAccountDigest, bankProvider, PERIOD_DAYS, readPeriod, SHORT_PERIOD_DAYS, statementFrom } from "./bankingReading";
import { forget, listKept, openKept, type Kept } from "./bankingVault";

type Connection = typeof bankConnections.$inferSelect;

/** What one connection has to say after the app was opened. */
export interface OpeningNews extends OpeningResult {
  id: string; institution: string; problem: ConnectionProblem | null;
  /** The day the bank's permission ends, when that is near. */
  endsOn: string | null;
}

/** When this copy started. A hosted one starts whenever it likes, so there only the hour between readings counts. */
const openedAt = (config: KeepingConfig) => new Date(config.store === "database" ? 0 : Date.now() - process.uptime() * 1000);

/** Whether there is anything to do on opening. Every page asks, so elsewhere than on a private copy it costs nothing. */
export async function hasOpeningWork(): Promise<boolean> {
  const config = await bankingHere();
  if (!keepsConnections(config) || !(await bankingAllowed())) return false;
  const [connection] = await db.select({ id: bankConnections.id }).from(bankConnections).limit(1);
  return connection !== undefined || (await listKept(config)).length > 0 || holdsAttempts(config);
}

/**
 * Reads what is due. Asking again, or from another window, starts nothing twice.
 * With `only`, reads that one because the person pressed the button for it.
 */
export async function readOnOpening(config: KeepingConfig, only?: string): Promise<OpeningNews[]> {
  const news: OpeningNews[] = [];
  for (const connection of await db.select().from(bankConnections).where(only === undefined ? undefined : eq(bankConnections.id, only)).orderBy(bankConnections.id)) {
    const found = await openOne(config, connection, only !== undefined);
    if (found) news.push({ id: connection.id, institution: connection.institution, endsOn: endsSoon({ ...connection, problem: found.problem }, new Date()) ? connection.validUntil.toISOString() : null, ...found });
  }
  await sweepKept(config);
  return news;
}

async function openOne(config: KeepingConfig, connection: Connection, pressed: boolean): Promise<Omit<OpeningNews, "id" | "institution" | "endsOn"> | null> {
  const now = new Date(), today = localDay(now);
  const what = pressed ? endedBecause(connection, now) ? "remind" : "read" : onOpening(connection, now, today, openedAt(config));
  if (what === "nothing") return null;
  // The day's limit is on readings nobody asked for.
  const counts = what === "read" && !pressed;
  // Only one window changes the time it was last looked at; the others find it changed.
  const { id, lastAttemptAt } = connection;
  const [mine] = await db.update(bankConnections)
    .set({ lastAttemptAt: now, ...(counts ? { attemptDay: today, attempts: connection.attemptDay === today ? connection.attempts + 1 : 1 } : {}) })
    .where(and(eq(bankConnections.id, id), eq(bankConnections.consent, connection.consent), lastAttemptAt ? eq(bankConnections.lastAttemptAt, lastAttemptAt) : isNull(bankConnections.lastAttemptAt)))
    .returning();
  if (!mine) return null;

  const outcome = what === "remind" ? endedBecause(connection, now)! : await read(config, mine, today).catch(reasonOf);
  if (outcome === "gone") return null;
  if (typeof outcome !== "string") return { ...outcome, problem: null };
  // Stopped by something here, no bank was asked: it does not use up the day.
  const unasked = outcome.startsWith("setup_") || outcome === "account";
  // A connection made again meanwhile keeps its own state.
  await db.update(bankConnections).set({ problem: outcome, ...(unasked && counts ? { attempts: mine.attempts - 1 } : {}) }).where(and(eq(bankConnections.id, id), eq(bankConnections.consent, connection.consent)));
  return { importId: null, created: 0, waiting: connection.waiting, balances: null, problem: outcome };
}

function reasonOf(error: unknown): ConnectionProblem {
  if (error instanceof BankingProviderError) return error.reason;
  console.error("banking_opening_failed");
  return "unavailable";
}

async function read(config: KeepingConfig, connection: Connection, today: string): Promise<OpeningResult | ConnectionProblem | "gone"> {
  // Everything that can be known without the bank comes before asking it.
  const [account] = await db.select().from(accounts).where(and(eq(accounts.id, connection.accountId), eq(accounts.active, true)));
  if (!account || (await importBlock(db, account, { complete: true, bankAccount: connection.bankAccount })) !== null) return "account";
  const period = periodToRead(connection, today, PERIOD_DAYS);
  if (!period) return "gap";

  const kept = await openKept(config, connection.consent), provider = bankProvider(config);
  const there = kept.accounts.find(a => bankAccountDigest(config.provider, kept.institution, a) === connection.bankAccount);
  if (!there) return "authentication_required";
  const { ref, validUntil } = await provider.resumeConsent(kept.consent, kept.accounts);
  const found = await readPeriod(provider, ref, there, period, periodToRead(connection, today, SHORT_PERIOD_DAYS));
  if (!found) return "gap";
  const statement = statementFrom("", connection.institution, connection.bankAccount, there, account.id, found);
  return statement.complete ? commitOpeningReading(connection, statement, validUntil) : "incomplete";
}

/** Gives back an authorisation no account uses any more. False when the bank did not confirm; `sweepKept` tries again. */
export async function giveBackUnused(config: KeepingConfig, consent: string): Promise<boolean> {
  const [used] = await db.select({ id: bankConnections.id }).from(bankConnections).where(eq(bankConnections.consent, consent)).limit(1);
  if (used) return true;
  let kept: Kept;
  try { kept = await openKept(config, consent); } catch { return false; }
  if (Date.parse(kept.validUntil) > Date.now()) {
    try { await bankProvider(config).revoke(kept.consent); }
    catch (error) {
      if (!(error instanceof BankingProviderError) || !endedBecause({ validUntil: new Date(kept.validUntil), problem: error.reason }, new Date())) {
        console.error("banking_revoke_failed");
        return false;
      }
    }
  }
  await forget(config, consent);
  return true;
}

/**
 * What was sealed and is no longer anybody's: the account was deleted, a backup
 * was restored, the import never went through, or the bank did not confirm the
 * end. Younger than an attempt, it may still be about to be used.
 */
export async function sweepKept(config: KeepingConfig): Promise<void> {
  await sweepAttempts();
  for (const { id, ageMs } of await listKept(config)) {
    if (ageMs < ATTEMPT_MS) continue;
    const settled = await giveBackUnused(config, id);
    // Sealed with a key that is gone: it can no longer be given back, only outlived.
    if (!settled && ageMs > KEEP_DAYS * 86_400_000) await forget(config, id);
  }
}
