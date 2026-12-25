/**
 * Backup format helpers. Pure — no DB, no I/O — so validation is testable.
 *
 * A backup is only worth having if restoring it is safe, so the file carries a
 * version and is validated before anything is deleted.
 */

import { validateSavingsRecords } from '../money/savings';
import { spreadsheetSafe } from '../csv/formula';

export const BACKUP_VERSION = 1;

/** Every table that must be in a complete backup, in dependency order. */
export const BACKUP_TABLES = [
  "appSettings",
  "exchangeRates",
  "categories",
  "subcategories",
  "tags",
  "accounts",
  "expectedMoney",
  "liabilities",
  "buckets",
  "bucketAllocations",
  // After categories and accounts: both reference them.
  "budgets",
  // After both budgets and categories: it links the two.
  "budgetCategories",
  "subscriptions",
  "savedViews",
  // The library: taxonomy before the resources that reference it, and the
  // join tables last. Restore inserts in this order.
  "resourceCategories",
  "resourceSubtags",
  "learningResources",
  "learningResourceMeta",
  "learningResourceCategories",
  "learningResourceSubtags",
  "imports",
  "transactions",
  "transactionTags",
  "subscriptionCharges",
  "billPayments",
  // Without it a restored copy would import the same bank movements again.
  "bankMovementLinks",
  "transfers",
  "interestPayments",
  // After expected money and transactions: it references both.
  "expectedArrivals",
  "accountSnapshots",
  "playlists",
  "holdings",
  "holdingSnapshots",
  // Must follow both holdings and buckets: it has a foreign key to each, and
  // restore inserts in this order.
  "holdingAllocations",
  "watchlistItems",
  // No foreign key but its owner: your names for tickers.
  "symbolNames",
  "accountConnections",
  "positions",
  "positionSnapshots",
  "positionMeta",
  "investmentActivities",
  "investmentActivityTags",
  "tradeClassifications",
  // History rather than state: unlike balances and positions, a payment made
  // in 2024 is still true, so losing this on a restore loses it for good.
  "dividendPayments",
  "brokerEvents",
  "platformBalances",
  "syncLogs",
  // What you wrote through Help and feedback.
  "feedbackMessages",
  "auditLog",
] as const;

export type BackupTable = (typeof BACKUP_TABLES)[number];

export interface Backup {
  version: number;
  exportedAt: string;
  data: Partial<Record<BackupTable, unknown[]>>;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Row count per table, for the confirmation screen. */
  counts: Record<string, number>;
}

/**
 * Checks a parsed backup before it is allowed anywhere near the database.
 *
 * Missing tables are a warning rather than an error: a backup taken by an
 * older version simply won't have the newer ones, and refusing it would make
 * old backups worthless.
 */
export function validateBackup(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Record<string, number> = {};

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ["The file isn't a JSON object."], warnings, counts };
  }

  const backup = raw as Partial<Backup>;

  if (!Number.isSafeInteger(backup.version) || Number(backup.version) < 1) {
    errors.push("No version field — this doesn't look like a Money OS backup.");
  } else if (backup.version! > BACKUP_VERSION) {
    errors.push(
      `Backup version ${backup.version} is newer than this app understands (${BACKUP_VERSION}).`
    );
  }

  if (typeof backup.data !== "object" || backup.data === null || Array.isArray(backup.data)) {
    errors.push("No data section.");
    return { ok: false, errors, warnings, counts };
  }
  if (Object.keys(backup.data).length > 256 || Object.keys(backup.data).some(key => key.length > 100)) {
    return { ok: false, errors: ["Invalid backup table names."], warnings, counts };
  }
  if (!BACKUP_TABLES.some(table => Object.prototype.hasOwnProperty.call(backup.data, table))) {
    return { ok: false, errors: ["No recognised backup tables."], warnings, counts };
  }

  for (const table of BACKUP_TABLES) {
    const rows = (backup.data as Record<string, unknown>)[table];
    if (rows === undefined) {
      warnings.push(`Missing table "${table}" — it will be left empty.`);
      continue;
    }
    if (!Array.isArray(rows)) {
      errors.push(`Table "${table}" is not a list.`);
      continue;
    }
    counts[table] = rows.length;
  }

  const unknownTables = Object.keys(backup.data).filter(
    (k) => !(BACKUP_TABLES as readonly string[]).includes(k)
  );
  for (const t of unknownTables) {
    warnings.push(`Unknown table "${t}" — it will be ignored.`);
  }
  const transactionRows = (backup.data as Record<string, unknown>).transactions;
  if (Array.isArray(transactionRows)) {
    try { validateSavingsRecords(transactionRows); }
    catch { errors.push('Invalid purchase savings or cashback associations.'); }
  }

  return { ok: errors.length === 0, errors, warnings, counts };
}

/**
 * Escapes a value for CSV: quotes it and doubles any inner quotes. Text a
 * spreadsheet would run as a formula is made text first (`spreadsheetSafe`).
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = typeof value === "string" ? spreadsheetSafe(value) : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  if (rows.length === 0) return columns ? columns.join(",") + "\n" : "";
  const cols = columns ?? Object.keys(rows[0]);
  const header = cols.join(",");
  const body = rows.map((r) => cols.map((c) => csvCell(r[c])).join(",")).join("\n");
  return `${header}\n${body}\n`;
}
