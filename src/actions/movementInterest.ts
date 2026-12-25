// Internal database helper; no "use server" directive, so this is not a callable endpoint.
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { interestPayments, transactions } from "@/db/schema";
import { isQuickEntryId } from "@/lib/money/manualEntry";

type Store = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Movement = Pick<typeof transactions.$inferSelect, "id" | "accountId" | "amount" | "date" | "description">;

/** What a balance correction marked as interest is called. */
export const RECONCILED_INTEREST = "Interest (reconciliation)";

/**
 * The interest records these movements were saved with.
 *
 * Both halves share one id. Corrections marked as interest before 25 December
 * 2026 did not, and are found by what they still have in common: the account,
 * the amount and the exact instant both were written at.
 */
export async function interestOf(store: Store, rows: readonly Movement[]): Promise<string[]> {
  const ids = rows.map(row => row.id).filter(isQuickEntryId);
  for (const row of rows) {
    if (isQuickEntryId(row.id) || row.description !== RECONCILED_INTEREST) continue;
    const [match] = await store.select({ id: interestPayments.id }).from(interestPayments).where(and(
      eq(interestPayments.accountId, row.accountId), eq(interestPayments.amount, row.amount), eq(interestPayments.date, row.date)
    ));
    if (match) ids.push(match.id);
  }
  return ids;
}
