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

/**
 * What is already known about a movement before anyone is asked:
 *  - "imported": recorded here from this same bank movement.
 *  - "changed": recorded, but the bank now gives it another amount or currency.
 *  - "removed": was recorded from this movement and then taken out here.
 *  - "ignored": the person said to leave it out.
 *  - "transfer": the opposite amount is in another of the person's accounts.
 */
export type Mark = "imported" | "changed" | "removed" | "ignored" | "transfer";

export interface KnownLink { entryId: string | null; ignored: boolean; amount: string; currency: string }

/** What an earlier import says about each movement, looked up by its key. */
export function markKnown(movements: Movement[], keys: Record<string, string>, links: Map<string, KnownLink>): Record<string, Mark> {
  const marks: Record<string, Mark> = {};
  for (const { id, amount, currency } of movements) {
    const link = links.get(keys[id]);
    if (!link) continue;
    const same = link.currency === currency && decimalCents(link.amount) === decimalCents(amount);
    marks[id] = !same ? "changed" : link.entryId !== null ? "imported" : link.ignored ? "ignored" : "removed";
  }
  return marks;
}

/**
 * What the person answered: an entry's id, "new" for "none of these", or "skip"
 * to leave it out for good. For a "changed" movement "skip" means it was seen.
 */
export type Choices = Record<string, string>;
export type MovementState =
  | { state: "new" }
  | { state: "linked"; entryId: string }
  | { state: "undecided"; why: "duplicate" | "removed" | "transfer"; options: string[] }
  /** `known`: it was already left out before this reading. */
  | { state: "skipped"; known: boolean }
  | { state: "imported" | "changed" };

export function movementStates(movements: Movement[], candidates: Record<string, string[]>, choices: Choices, marks: Record<string, Mark> = {}): Record<string, MovementState> {
  const settled = (id: string) => marks[id] === "imported" || marks[id] === "changed";
  // The first movement to claim an entry keeps it; a second claim is ignored.
  const owner = new Map<string, string>();
  for (const { id } of movements) {
    const choice = choices[id];
    if (!settled(id) && choice && choice !== "new" && choice !== "skip" && candidates[id]?.includes(choice) && !owner.has(choice)) owner.set(choice, id);
  }
  const states: Record<string, MovementState> = {};
  for (const { id } of movements) {
    const mark = marks[id];
    if (mark === "imported") { states[id] = { state: mark }; continue; }
    if (choices[id] === "skip" && mark !== "ignored") { states[id] = { state: "skipped", known: false }; continue; }
    if (mark === "changed") { states[id] = { state: mark }; continue; }
    const linked = [...owner].find(([, movement]) => movement === id)?.[0];
    const options = (candidates[id] ?? []).filter(entry => !owner.has(entry));
    states[id] = linked ? { state: "linked", entryId: linked }
      : choices[id] === "new" || (options.length === 0 && !mark) ? { state: "new" }
      : mark === "ignored" ? { state: "skipped", known: true }
      : { state: "undecided", why: mark ?? "duplicate", options };
  }
  return states;
}

/**
 * Where each movement stands before the person says anything. `ask` is what only
 * they can answer; `aside` is what they already took out or left out here.
 */
export function sortMovements(movements: Movement[], states: Record<string, MovementState>) {
  const sorted: Record<"fresh" | "ask" | "aside" | "here", Movement[]> = { fresh: [], ask: [], aside: [], here: [] };
  for (const movement of movements) {
    const s = states[movement.id];
    sorted[s.state === "new" ? "fresh" : s.state === "imported" ? "here"
      : s.state === "skipped" || s.state === "undecided" && s.why === "removed" ? "aside" : "ask"].push(movement);
  }
  return sorted;
}

export interface ImportPlan {
  create: Movement[];
  link: { movement: Movement; entryId: string }[];
  /** Left out for good because the person said so just now. */
  skip: Movement[];
  /** Left out because nobody decided, or because the bank changed them. */
  waiting: Movement[];
}

/** Of what was left out, what still needs the person. An entry they took out here was an answer. */
export const toDecide = (waiting: Movement[], states: Record<string, MovementState>) =>
  waiting.filter(({ id }) => { const s = states[id]; return s.state !== "undecided" || s.why !== "removed"; });

/**
 * What an import would write. The page counts with it and the server writes
 * from it, so the button cannot promise something else. `from` is an inclusive
 * day: before it is what a CSV already covers.
 */
export function planImport(movements: Movement[], states: Record<string, MovementState>, from: string): ImportPlan {
  const plan: ImportPlan = { create: [], link: [], skip: [], waiting: [] };
  for (const movement of movements) {
    if (movement.day === null || movement.day < from) continue;
    const state = states[movement.id];
    if (state.state === "new") plan.create.push(movement);
    else if (state.state === "linked") plan.link.push({ movement, entryId: state.entryId });
    else if (state.state === "skipped") { if (!state.known) plan.skip.push(movement); }
    else if (state.state !== "imported") plan.waiting.push(movement);
  }
  return plan;
}
