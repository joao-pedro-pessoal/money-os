"use server";

import { desc, eq, gt, notInArray, or, sql } from "drizzle-orm";
import { DEMO_USERS } from "@/lib/demo/identity";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { appSettings, feedbackMessages, serviceEvents, users } from "@/db/schema";
import journal from "../../drizzle/meta/_journal.json";
import { hasInviteSecret, registrationMode } from "@/lib/accounts/registration";
import { maxAccounts } from "@/lib/accounts/limits";
import { backupState, databaseState, parseServiceNotices, recentFailures } from "@/lib/operations/serviceStatus";
import { isOwner } from "./owner";
import { hasSession } from "./session";

const NOTICES_KEY = "service_notices";
const MESSAGES_SHOWN = 50;

async function requireOwner(): Promise<void> {
  if (!(await hasSession())) throw new Error("Sign in again.");
  if (!(await isOwner())) throw new Error("Not available.");
}

/**
 * This page has to open exactly when something is wrong, so a table that is
 * not there yet leaves its line unread (null) instead of taking the page down.
 */
async function orUnread<T>(reading: Promise<T>): Promise<T | null> {
  return reading.catch(() => { console.error("service_status_unread"); return null; });
}

/** PostgreSQL's code for calling a function that does not exist. */
function isMissingFunction(error: unknown): boolean {
  for (let current = error; current && typeof current === "object"; current = (current as { cause?: unknown }).cause) {
    if ((current as { code?: unknown }).code === "42883") return true;
  }
  return false;
}

async function readEvents() {
  return db.select({ kind: serviceEvents.kind, area: serviceEvents.area, count: serviceEvents.count, lastAt: serviceEvents.lastAt })
    .from(serviceEvents)
    .where(or(eq(serviceEvents.kind, "backup"), gt(serviceEvents.lastAt, sql`now() - interval '24 hours'`)));
}

async function readNotices() {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, NOTICES_KEY));
  return parseServiceNotices(row?.value);
}

/**
 * When the newest applied migration was generated, or null when the database
 * will not say. Without the function that answers, the migration that makes it
 * is itself missing.
 */
async function appliedMigration(): Promise<number | null> {
  try {
    const result = await db.execute<{ at: string | null }>(sql`select latest_migration() as at`);
    const at = result.rows[0]?.at;
    return at === null || at === undefined ? null : Number(at);
  } catch (error) { return isMissingFunction(error) ? 0 : null; }
}

/** Everyone's messages, readable only in this transaction (see `reader` on feedback_messages). */
async function readFeedback() {
  return db.transaction(async tx => {
    await tx.execute(sql`select set_config('app.reads_feedback', 'on', true)`);
    return tx.select({
      id: feedbackMessages.id, topic: feedbackMessages.topic, message: feedbackMessages.message,
      device: feedbackMessages.device, createdAt: feedbackMessages.createdAt, email: users.email,
    }).from(feedbackMessages).innerJoin(users, eq(users.id, feedbackMessages.userId))
      .orderBy(desc(feedbackMessages.createdAt)).limit(MESSAGES_SHOWN);
  });
}

export async function getServiceStatus() {
  await requireOwner();
  const startedAt = performance.now();
  await db.execute(sql`select 1`);
  const answeredIn = Math.max(1, Math.round(performance.now() - startedAt));
  const [events, applied, notices, messages, [accounts]] = await Promise.all([
    orUnread(readEvents()), appliedMigration(), readNotices(), orUnread(readFeedback()),
    db.select({ total: sql<number>`count(*)::int` }).from(users).where(notInArray(users.id, Object.values(DEMO_USERS))),
  ]);
  const now = new Date();
  const mode = registrationMode(process.env);
  return {
    answeredIn,
    database: databaseState(applied, Math.max(...journal.entries.map(entry => entry.when))),
    backup: events && backupState(events, now),
    failures: events && recentFailures(events, now),
    registration: {
      mode: mode === "invite" && !hasInviteSecret(process.env) ? "closed" as const : mode,
      accounts: accounts.total,
      limit: maxAccounts(process.env),
    },
    notices,
    messages,
  };
}

/** For the bell and the phone (actions/alertData.ts), under the owner's own choices. */
export async function getServiceNotices() {
  await requireOwner();
  const [events, notices] = await Promise.all([readEvents(), readNotices()]);
  const now = new Date();
  return {
    failures: notices.failures ? recentFailures(events, now).areas : [],
    backup: notices.backup ? backupState(events, now) : null,
  };
}

export async function setServiceNotices(form: FormData) {
  await requireOwner();
  const value = JSON.stringify({ failures: form.get("failures") === "on", backup: form.get("backup") === "on" });
  await db.insert(appSettings).values({ key: NOTICES_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [appSettings.userId, appSettings.key], set: { value, updatedAt: new Date() } });
  revalidatePath("/service");
}
