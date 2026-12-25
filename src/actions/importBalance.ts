// Internal database helper; no "use server" directive, so this is not a callable endpoint.
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog } from "@/db/schema";

type Store = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Which of these imports moved their account's balance.
 *
 * A statement is usually history the balance already reflects, so its rows were
 * never added to it. Editing, moving or deleting such a row must not touch a
 * balance either: taking back an amount that was never added invents money.
 * The import's receipt is the only record of the choice, and every reversal
 * asks here so that undoing an import and deleting its rows cannot disagree.
 */
export async function importsInBalance(store: Store, importIds: readonly (string | null)[]): Promise<Set<string>> {
  const ids = [...new Set(importIds.filter((id): id is string => id !== null))];
  if (!ids.length) return new Set();
  const receipts = await store.select({ importId: auditLog.entityId, details: auditLog.details }).from(auditLog)
    .where(and(inArray(auditLog.entityId, ids), eq(auditLog.action, "csv_imported")));
  return new Set(receipts.filter(({ details }) => {
    try { return JSON.parse(details ?? "{}").adjustBalance === true; } catch { return false; }
  }).map(receipt => receipt.importId));
}

/**
 * The rows whose amount is part of an account balance: everything except a
 * statement imported without touching it, and what came from a bank. That one
 * goes by the bank's own balance or stays as it was, never by these amounts,
 * and an entry kept after its import was undone says so only by its source.
 */
export async function movementsInBalance<T extends { importId: string | null; source: string }>(store: Store, rows: readonly T[]): Promise<T[]> {
  const adjusted = await importsInBalance(store, rows.map(row => row.importId));
  return rows.filter(row => row.source !== "bank" && (row.importId === null || adjusted.has(row.importId)));
}
