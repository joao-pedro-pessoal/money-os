/**
 * What a movement took out of the person's spending. Pure.
 *
 * A refund is an expense whose amount is positive: money coming back from a
 * purchase, filed under the purchase's category. It is never income, and it
 * lowers that category in the month it arrives. Every sum of spending goes
 * through here; `Math.abs` on an expense would add the refund to it instead.
 */
export const isRefund = (row: { type: string; amount: number }) => row.type === "expense" && row.amount > 0;

/** Money that came in and may be said to be a refund, or not one. Cashback already has its purchase. */
export const canBeRefund = (row: { type: string; amount: string | number; cashbackForId?: string | null }) =>
  (row.type === "income" || row.type === "expense") && Number(row.amount) > 0 && !row.cashbackForId;

/** Positive for a purchase, negative for a refund. `amount` is signed as stored. */
export const spentBy = (amount: number) => (amount === 0 ? 0 : -amount);
