/**
 * Which category a bank movement usually has here. Pure.
 *
 * It repeats the person's own answer and never guesses: only an earlier entry
 * with the same description, in the same direction, says anything. The bank's
 * words are not looked up in any list, and a name nobody filed stays unfiled.
 */
import { decimalCents, type Movement } from "./reading";

export interface FiledEntry { description: string; categoryId: string; kind: string }

export const sameWords = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** Money in takes an income category and money out an expense one. */
export const kindOf = (movement: Pick<Movement, "amount">) => (decimalCents(movement.amount)! < BigInt(0) ? "expense" : "income");

/** `filed` newest first: the last answer given is the one that counts. */
export function usualCategories(movements: Movement[], filed: FiledEntry[]): Record<string, string> {
  const usual = new Map<string, string>();
  for (const { description, categoryId, kind } of filed) {
    const key = `${kind}|${sameWords(description)}`;
    if (sameWords(description) && !usual.has(key)) usual.set(key, categoryId);
  }
  return Object.fromEntries(movements.flatMap(m => {
    const found = usual.get(`${kindOf(m)}|${sameWords(m.description)}`);
    return found ? [[m.id, found]] : [];
  }));
}
