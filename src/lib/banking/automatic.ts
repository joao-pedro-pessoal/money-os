/**
 * When a saved bank connection is read by itself, and how far back. Pure.
 *
 * Nobody presses a button for these readings, so they stay within what a bank
 * allows without one, and say when they had to leave something out.
 */
import { periodEnding } from "./reading";
import type { BankingFailure, Period } from "./types";

/** What banks allow in a day when nobody is there to ask for it (PSD2). */
export const DAILY_READINGS = 4;
/** With the app left open, looking again sooner would only spend the day's readings. */
const AGAIN_MS = 60 * 60_000;
/** Banks book some movements days late, dated in the past. */
const OVERLAP_DAYS = 14;
/** How long before the permission runs out to say so. */
export const WARN_DAYS = 7;
/** How long to ask a bank for when it is to be read more than once. It may give less. */
export const KEEP_DAYS = 90;

/** Why a reading made by itself gave nothing. The last four are this app's own. */
export type ConnectionProblem = BankingFailure
  /** The bank's answer had a hole in it, so none of it was written. */
  | "incomplete"
  /** Too long since the last reading: the bank no longer reaches back to it. */
  | "gap"
  /** Something here moved while it was being written. */
  | "changed"
  /** The account here was closed, or can no longer receive these movements. */
  | "account";

export interface ConnectionState {
  validUntil: Date;
  startsOn: string;
  readThrough: string;
  waitingFrom: string | null;
  lastAttemptAt: Date | null;
  attemptDay: string | null;
  attempts: number;
  problem: string | null;
}

/** Why only connecting again would help, or null while the connection stands. */
export function endedBecause(c: Pick<ConnectionState, "validUntil" | "problem">, now: Date): "expired" | "authentication_required" | null {
  if (c.problem === "expired" || c.problem === "authentication_required") return c.problem;
  return c.validUntil <= now ? "expired" : null;
}

/** Whether to warn that the bank's permission is running out. One that ended is said as ended. */
export const endsSoon = (c: Pick<ConnectionState, "validUntil" | "problem">, now: Date) =>
  endedBecause(c, now) === null && c.validUntil.getTime() - now.getTime() < WARN_DAYS * 86_400_000;

/** Whether today's readings are spent, by count or because the bank said so. */
export const restingToday = (c: Pick<ConnectionState, "attemptDay" | "attempts" | "problem">, today: string) =>
  c.attemptDay === today && (c.attempts >= DAILY_READINGS || c.problem === "rate_limited");

/**
 * What opening the app does about one connection: read it, only remind that it
 * ended, or nothing. `openedAt` is when this copy started; the first look after
 * that always counts as opening it.
 */
export function onOpening(c: ConnectionState, now: Date, today: string, openedAt: Date): "read" | "remind" | "nothing" {
  if (c.lastAttemptAt && c.lastAttemptAt >= openedAt && now.getTime() - c.lastAttemptAt.getTime() < AGAIN_MS) return "nothing";
  if (endedBecause(c, now)) return "remind";
  return restingToday(c, today) ? "nothing" : "read";
}

/**
 * The days to ask for when the bank gives at most `days`, or null when that
 * leaves a hole after the last whole reading. Starts early enough to catch late
 * bookings and what is still to decide, never before the first day chosen.
 */
export function periodToRead(c: Pick<ConnectionState, "startsOn" | "readThrough" | "waitingFrom">, today: string, days: number): Period | null {
  const longest = periodEnding(today, days).from;
  if (c.readThrough < longest) return null;
  const from = [periodEnding(c.readThrough, OVERLAP_DAYS).from, c.waitingFrom ?? today].sort()[0];
  return { from: [from, c.startsOn, longest].sort()[2], to: today };
}
