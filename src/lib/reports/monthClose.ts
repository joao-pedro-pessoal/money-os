import type { CategoryLine, PeriodReport } from "./monthly";

export interface CategoryChange { name: string; now: number; before: number; change: number }

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What a finished month changed against the one before, largest first.
 *
 * From the two months' own reports, so nothing is added up here a second way. A
 * category with spending in only one of the two is a change like any other: the
 * report of a month alone lists what it holds, and would never show what stopped.
 */
export function categoryChanges(now: readonly CategoryLine[], before: readonly CategoryLine[]): CategoryChange[] {
  const spentIn = (lines: readonly CategoryLine[]) => new Map(lines.map(line => [line.name, line.spent]));
  const [current, previous] = [spentIn(now), spentIn(before)];
  return [...new Set([...current.keys(), ...previous.keys()])]
    .map(name => {
      const pair = { now: current.get(name) ?? 0, before: previous.get(name) ?? 0 };
      return { name, ...pair, change: round2(pair.now - pair.before) };
    })
    .filter(line => line.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.name.localeCompare(b.name));
}

export interface MonthClose {
  month: PeriodReport;
  previous: PeriodReport;
  changes: CategoryChange[];
  /** Spent more (positive) or less than the month before; null with no month before to compare. */
  spentChange: number | null;
}

export function monthClose(month: PeriodReport, previous: PeriodReport): MonthClose {
  const comparable = previous.totals.transactions > 0;
  return {
    month, previous,
    changes: comparable ? categoryChanges(month.categories, previous.categories) : [],
    spentChange: comparable ? round2(month.totals.spent - previous.totals.spent) : null,
  };
}

/** The reminder on Home is for the first days of a month, when the last one is news. */
export const REMIND_UNTIL_DAY = 10;
