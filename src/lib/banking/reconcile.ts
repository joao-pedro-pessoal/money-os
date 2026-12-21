/**
 * Which bank movements may already be recorded here. Pure.
 *
 * It proposes and never decides: same amount, same currency and a nearby day is
 * what two different coffees also look like. A person links a movement to an
 * entry, one to one, and an entry already linked stops being offered to others.
 */
import { decimalCents, type Movement } from "./reading";

/** A card payment is often booked a day or three after it was made. */
export const NEARBY_DAYS = 3;

export interface RecordedEntry {
  id: string;
  day: string;
  amount: string;
  currency: string;
  description: string;
  category: string | null;
  source: string;
  /** One side of a transfer between the person's own accounts. */
  transfer: boolean;
}

/** Calendar days between two YYYY-MM-DD, immune to clock changes. */
export function dayDistance(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

/** For each movement, the entries it could be, nearest day first. */
export function findCandidates(movements: Movement[], entries: RecordedEntry[]): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const movement of movements) {
    const day = movement.day;
    if (day === null) continue;
    const found = entries
      .filter(e => e.currency === movement.currency && decimalCents(e.amount) === decimalCents(movement.amount) && dayDistance(e.day, day) <= NEARBY_DAYS)
      .sort((a, b) => dayDistance(a.day, day) - dayDistance(b.day, day) || a.id.localeCompare(b.id));
    if (found.length > 0) result[movement.id] = found.map(e => e.id);
  }
  return result;
}

/** What the person answered: an entry's id, or "new" for "none of these". */
export type Choices = Record<string, string>;
export type MovementState =
  | { state: "new" }
  | { state: "linked"; entryId: string }
  | { state: "undecided"; options: string[] };

export function movementStates(movements: Movement[], candidates: Record<string, string[]>, choices: Choices): Record<string, MovementState> {
  // The first movement to claim an entry keeps it; a second claim is ignored.
  const owner = new Map<string, string>();
  for (const { id } of movements) {
    const choice = choices[id];
    if (choice && choice !== "new" && candidates[id]?.includes(choice) && !owner.has(choice)) owner.set(choice, id);
  }
  const states: Record<string, MovementState> = {};
  for (const { id } of movements) {
    const linked = [...owner].find(([, movement]) => movement === id)?.[0];
    const options = (candidates[id] ?? []).filter(entry => !owner.has(entry));
    states[id] = linked ? { state: "linked", entryId: linked }
      : options.length === 0 || choices[id] === "new" ? { state: "new" }
      : { state: "undecided", options };
  }
  return states;
}
