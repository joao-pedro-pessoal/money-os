import { periodProgress, type Bounds } from "../accounting/envelopes";
import { spentBy } from "@/lib/money/refund";

/**
 * Small sums the phone screens (F30) show, kept pure so they can be tested
 * without a database. They only arrange figures the app already computes.
 */

/** Morning before 12, afternoon before 19 (20 h in summer would still say afternoon). */
export function greetingFor(hour: number): "Good morning" | "Good afternoon" | "Good evening" {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 19) return "Good afternoon";
  return "Good evening";
}

export interface BudgetLike {
  period: string;
  watching: boolean;
  available: number;
  spent: number;
  remaining: number;
  bounds: Pick<Bounds, "start" | "end">;
}

/**
 * The month's budgets as one line: spent, of how much, and what is still free.
 *
 * Only monthly budgets, so a weekly one does not add four weeks' worth to a
 * month or one week's worth to it. What is left counts only budgets still
 * under: an overspent one does not give its overspend back as free money, the
 * same rule as `keptForBudgets`, which also leaves out a budget with no category
 * left to watch. The days left run to the earliest reset among
 * them, today included, so "5 days" on the 26th of a 30-day month.
 *
 * `perDay` is what is left spread over those days, rounded down so that
 * spending it every day never goes over. `pace` is where the bar would be, in
 * percent, had the same been spent every day so far: each budget's own progress
 * weighed by its size, since they need not all start on the 1st.
 */
export function monthBudgetLine(items: readonly BudgetLike[], today: Date) {
  const monthly = items.filter(item => item.period === "monthly" && item.watching);
  if (monthly.length === 0) return null;
  const round = (n: number) => Math.round(n * 100) / 100;
  const spent = round(monthly.reduce((sum, item) => sum + item.spent, 0));
  const available = round(monthly.reduce((sum, item) => sum + item.available, 0));
  const left = round(monthly.reduce((sum, item) => sum + Math.max(0, item.remaining), 0));
  const end = Math.min(...monthly.map(item => item.bounds.end.getTime()));
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const daysLeft = Math.max(1, Math.round((end - startOfToday) / 86_400_000));
  const percent = available > 0 ? Math.min(100, Math.max(0, Math.round((spent / available) * 100))) : 100;
  const perDay = Math.floor((left * 100) / daysLeft + 1e-6) / 100;
  const due = monthly.reduce((sum, item) => sum + Math.max(0, item.available) * periodProgress(item.bounds, today), 0);
  const size = monthly.reduce((sum, item) => sum + Math.max(0, item.available), 0);
  const pace = size > 0 ? Math.round((due / size) * 100) : 100;
  return { spent, available, left, daysLeft, percent, perDay, pace, over: spent > available };
}

/** The path of a small line through `points`, or null when they are too few to be one. */
export function sparkPath(points: readonly number[], width: number, height: number): string | null {
  if (points.length < 3) return null;
  const low = Math.min(...points), high = Math.max(...points), span = high - low || 1;
  return points.map((value, i) => `${i === 0 ? "M" : "L"}${(2 + (i / (points.length - 1)) * (width - 4)).toFixed(1)} ${(height - 6 - ((value - low) / span) * (height - 12)).toFixed(1)}`).join(" ");
}

export interface SpendRow { date: Date; amount: number; type: string }

/**
 * Money spent in each of the last `months` calendar months, oldest first, the
 * current month last and possibly unfinished. Only expenses: a transfer moves
 * money between your own accounts, and an investment contribution is not spent.
 * Amounts arrive already in one currency.
 */
export function monthlySpending(rows: readonly SpendRow[], today: Date, months = 6) {
  const buckets = Array.from({ length: months }, (_, i) => {
    const start = new Date(today.getFullYear(), today.getMonth() - (months - 1 - i), 1);
    return { start, end: new Date(start.getFullYear(), start.getMonth() + 1, 1), total: 0 };
  });
  for (const row of rows) {
    if (row.type !== "expense") continue;
    const bucket = buckets.find(b => row.date >= b.start && row.date < b.end);
    if (bucket) bucket.total += spentBy(row.amount);
  }
  return buckets.map(b => ({ start: b.start, total: Math.round(b.total * 100) / 100 }));
}

/** This month against the one before, as a whole percentage; null with nothing to compare. */
export function changeFromLastMonth(series: readonly { total: number }[]): number | null {
  if (series.length < 2) return null;
  const before = series[series.length - 2].total;
  const now = series[series.length - 1].total;
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/** Calendar day key in local time, for grouping a list by day. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
