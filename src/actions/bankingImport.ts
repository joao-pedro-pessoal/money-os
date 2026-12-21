// Internal: writes a confirmed bank reading to the ledger (F38). Never a Server Action.
import { createHash } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { and, eq, getTableColumns, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { accountConnections, accounts, auditLog, bankMovementLinks, billPayments, categories, expectedArrivals, imports, subscriptionCharges, transactions, transactionTags, transfers } from "@/db/schema";
import { decimalCents, type Movement } from "@/lib/banking/reading";
import { findCandidates, markKnown, movementStates, NEARBY_DAYS, planImport, type Choices, type Mark, type RecordedEntry } from "@/lib/banking/reconcile";
import { centsText } from "@/lib/csv/validation";

type Store = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type Transaction = typeof transactions.$inferSelect;

/** The mark on an `imports` row that says how to undo it. */
export const BANK_IMPORT = JSON.stringify({ source: "bank" });

export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/**
 * Whether this is the throwaway database of `scripts/bank-demo.mjs`.
 *
 * Every bank this version can reach is a test one, so what it reads is
 * fictional and must never sit among real money. The database itself is asked,
 * not a setting: settings are what gets copied to the wrong place. When real
 * accounts are authorised, this is the rule to replace, not to remove.
 */
export async function isTestLedger(store: Store = db): Promise<boolean> {
  const { rows } = await store.execute<{ name: string }>(sql`select current_database()::text as name`);
  return rows[0]?.name === "bank_demo";
}

/** What an import needs from a reading, kept on the server with the attempt. */
export interface Statement {
  id: string;
  institution: string;
  /** Digest of provider, institution and account; null when the bank gave no lasting identity. */
  bankAccount: string | null;
  /** The account of the person's that it was compared with. */
  accountId: string;
  complete: boolean;
  booked: Movement[];
  keys: Record<string, string>;
  bookedBalance: string | null;
  /** Digest of the comparison the person saw. */
  version: string;
}

/** Why a compared reading cannot be saved. */
export type ImportBlock = "real_ledger" | "incomplete" | "no_identity" | "account_kind" | "not_euro" | "other_sync";

export interface Comparison {
  entries: RecordedEntry[];
  candidates: Record<string, string[]>;
  marks: Record<string, Mark>;
  /** For a "transfer" mark: the entries in other accounts it may be the other side of. */
  mirrors: Record<string, string[]>;
}

type AccountRow = typeof accounts.$inferSelect;

export async function importBlock(store: Store, account: AccountRow, statement: Pick<Statement, "complete" | "bankAccount">): Promise<ImportBlock | null> {
  if (!(await isTestLedger(store))) return "real_ledger";
  if (account.accountType !== "bank" || account.balanceMeaning !== "cash_only") return "account_kind";
  if (account.currency !== "EUR") return "not_euro";
  const [connection] = await store.select({ id: accountConnections.id }).from(accountConnections).where(eq(accountConnections.accountId, account.id)).limit(1);
  if (connection) return "other_sync";
  if (!statement.complete) return "incomplete";
  return statement.bankAccount === null ? "no_identity" : null;
}

/** The booked movements beside what is recorded. Read again under lock before anything is written. */
export async function compare(store: Store, accountId: string, statement: Pick<Statement, "bankAccount" | "booked" | "keys">): Promise<Comparison> {
  const { booked, keys, bankAccount } = statement;
  const days = booked.flatMap(m => (m.day ? [m.day] : [])).sort();
  if (days.length === 0) return { entries: [], candidates: {}, marks: {}, mirrors: {} };

  const edge = (day: string, shift: number) => new Date(Date.parse(`${day}T00:00:00Z`) + shift * 86_400_000);
  const rows = await store
    .select({ id: transactions.id, accountId: transactions.accountId, date: transactions.date, amount: transactions.amount, currency: transactions.currency, description: transactions.description, merchant: transactions.merchant, category: categories.name, source: transactions.source })
    .from(transactions)
    .leftJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(gte(transactions.date, edge(days[0], -NEARBY_DAYS)), lt(transactions.date, edge(days[days.length - 1], NEARBY_DAYS + 1))))
    .orderBy(transactions.id);
  const legs = await store.select({ from: transfers.fromTransactionId, to: transfers.toTransactionId }).from(transfers);
  const inTransfer = new Set(legs.flatMap(l => [l.from, l.to]));
  const links = await store.select().from(bankMovementLinks);

  const known = new Map(links.filter(l => l.bankAccount === bankAccount).map(l => [l.reference, { entryId: l.transactionId, amount: l.amount, currency: l.currency }]));
  const marks = markKnown(booked, keys, known);
  // An entry already tied to a movement in this reading, or to another account
  // at a bank, is taken. One tied to a reference the bank no longer gives is
  // offered again: some banks change their references.
  const here = new Set(booked.map(m => keys[m.id]));
  const taken = new Set(links.filter(l => l.transactionId !== null && (l.bankAccount !== bankAccount || here.has(l.reference))).map(l => l.transactionId));

  const all = rows.filter(r => !taken.has(r.id)).map(r => ({
    id: r.id, day: r.date.toISOString().slice(0, 10), amount: r.amount, currency: r.currency,
    description: r.description || r.merchant || "", category: r.category, source: r.source, transfer: inTransfer.has(r.id),
  }));
  const mine = new Set(rows.filter(r => r.accountId === accountId).map(r => r.id));
  const open = booked.filter(m => marks[m.id] !== "imported" && marks[m.id] !== "changed");
  const candidates = findCandidates(open, all.filter(e => mine.has(e.id)));
  // Money that left one account and reached another is neither spending nor
  // income. A recorded transfer already has both sides, so only loose ones count.
  const opposite = open.map(m => ({ ...m, amount: centsText(-decimalCents(m.amount)!) }));
  const mirrors = findCandidates(opposite, all.filter(e => !mine.has(e.id) && !e.transfer));
  for (const id of Object.keys(mirrors)) marks[id] ??= "transfer";

  // Only what is offered leaves the server.
  const used = new Set([...Object.values(candidates), ...Object.values(mirrors)].flat());
  return { entries: all.filter(e => used.has(e.id)), candidates, marks, mirrors };
}

export type ImportRequest = { requestId: string; readingId: string; from: string; choices: Choices };
export type ImportOutcome =
  | { ok: true; importId: string; created: number; linked: number; waiting: number }
  /** "changed": something here moved since the reading. "undone": this same request was undone. */
  | { ok: false; reason: "changed" | "undone" | "nothing" | ImportBlock };

class Refusal extends Error {
  constructor(readonly reason: Extract<ImportOutcome, { ok: false }>["reason"]) { super(reason); }
}

/** An entry exactly as it stands, less what identifies it rather than describes it. */
function writtenDigest(row: Transaction): string {
  return digest(Object.keys(getTableColumns(transactions)).filter(c => !["userId", "importId", "createdAt"].includes(c)).sort().map(c => row[c as keyof Transaction]));
}

async function receiptOf(store: Store, receiptId: string, fingerprint: string): Promise<ImportOutcome | null> {
  const [receipt] = await store.select().from(auditLog).where(eq(auditLog.id, receiptId));
  if (!receipt) return null;
  const details = JSON.parse(receipt.details ?? "{}");
  if (details.fingerprint !== fingerprint) throw new Error("This import request was already used with different details.");
  const [undone] = await store.select({ id: auditLog.id }).from(auditLog).where(and(eq(auditLog.entityId, receipt.entityId), eq(auditLog.action, "bank_import_undone")));
  return undone ? { ok: false, reason: "undone" } : details.result;
}

/**
 * Entries, links, import record and receipt, all or nothing.
 *
 * `current` answers with the reading while its authorisation is still held. It
 * is asked again once the account is locked, so disconnecting while this waits
 * means nothing is written.
 */
export async function commitBankImport(request: ImportRequest, current: () => Statement | null): Promise<ImportOutcome> {
  const { requestId, readingId, from, choices } = request;
  const fingerprint = digest([readingId, from, Object.entries(choices).sort(([a], [b]) => a.localeCompare(b))]);
  const receiptId = `bank-${digest(requestId)}`;
  // A repeat is answered even after the reading was forgotten.
  const earlier = await receiptOf(db, receiptId, fingerprint);
  if (earlier) return earlier;
  const accountId = current()?.accountId;
  if (!accountId) return { ok: false, reason: "changed" };

  try {
    return await db.transaction(async store => {
      const [account] = await store.select().from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.active, true))).for("update");
      const repeated = await receiptOf(store, receiptId, fingerprint);
      if (repeated) return repeated;
      const statement = current();
      if (!account || !statement) throw new Refusal("changed");
      const block = await importBlock(store, account, statement);
      if (block) throw new Refusal(block);
      const comparison = await compare(store, account.id, statement);
      if (digest(comparison) !== statement.version) throw new Refusal("changed");

      const { create, link, waiting } = planImport(statement.booked, movementStates(statement.booked, comparison.candidates, choices, comparison.marks), from);
      if (create.length + link.length === 0) throw new Refusal("nothing");

      const [record] = await store.insert(imports).values({ accountId: account.id, fileName: statement.institution, columnMapping: BANK_IMPORT, rowsImported: String(create.length), rowsDuplicated: String(link.length) }).returning();
      const entries = create.map(m => ({
        id: createId(), accountId: account.id, currency: m.currency, amount: m.amount,
        type: decimalCents(m.amount)! > BigInt(0) ? "income" as const : "expense" as const,
        date: new Date(`${m.day}T00:00:00Z`), description: m.description, source: "bank" as const, importId: record.id,
      }));
      const written = new Map<string, string>();
      for (let i = 0; i < entries.length; i += 500)
        for (const row of await store.insert(transactions).values(entries.slice(i, i + 500)).returning()) written.set(row.id, writtenDigest(row));

      const tied = create.map((movement, i) => ({ movement, entryId: entries[i].id }));
      for (const { movement, entryId } of link) {
        // An entry tied to a reference the bank dropped moves to the new one, and
        // stays part of the import that wrote it.
        const [old] = await store.select({ id: bankMovementLinks.id }).from(bankMovementLinks).where(eq(bankMovementLinks.transactionId, entryId));
        if (!old) { tied.push({ movement, entryId }); continue; }
        const reference = statement.keys[movement.id];
        await store.delete(bankMovementLinks).where(and(eq(bankMovementLinks.bankAccount, statement.bankAccount!), eq(bankMovementLinks.reference, reference), isNull(bankMovementLinks.transactionId)));
        await store.update(bankMovementLinks).set({ reference }).where(eq(bankMovementLinks.id, old.id));
      }
      for (let i = 0; i < tied.length; i += 500)
        await store.insert(bankMovementLinks).values(tied.slice(i, i + 500).map(({ movement, entryId }) => ({
          bankAccount: statement.bankAccount!, reference: statement.keys[movement.id], amount: movement.amount, currency: movement.currency,
          accountId: account.id, transactionId: entryId, importId: record.id, writtenAs: written.get(entryId) ?? null,
        }))).onConflictDoUpdate({
          // Only an entry removed here gets this far with a link: `compare`, under this lock, said so.
          target: [bankMovementLinks.userId, bankMovementLinks.bankAccount, bankMovementLinks.reference],
          set: Object.fromEntries((["accountId", "transactionId", "importId", "writtenAs"] as const).map(key => [key, sql.raw(`excluded."${bankMovementLinks[key].name}"`)])),
          setWhere: sql`${bankMovementLinks.transactionId} is null`,
        });

      const result: ImportOutcome = { ok: true, importId: record.id, created: create.length, linked: link.length, waiting };
      await store.insert(auditLog).values({ id: receiptId, entityType: "import", entityId: record.id, action: "bank_imported", details: JSON.stringify({ fingerprint, result }) });
      return result;
    });
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    // Another window got there first: the same movement (unique), or an entry
    // deleted while this one waited for it (foreign key, deadlock).
    const code = (error as { cause?: { code?: string } }).cause?.code ?? (error as { code?: string }).code;
    if (code === "23505" || code === "23503" || code === "40P01") return { ok: false, reason: "changed" };
    throw error;
  }
}

/** Everything else that can point at an entry. One that is pointed at has been used, so it stays. */
export const ENTRY_USES = [transactionTags.transactionId, transfers.fromTransactionId, transfers.toTransactionId, subscriptionCharges.transactionId, billPayments.transactionId, expectedArrivals.transactionId, transactions.cashbackForId];

/**
 * Takes back a bank import, inside the caller's transaction and lock.
 *
 * Entries go only if nobody touched them since; the rest stay, as the person
 * left them. Entries that were here before the import are only let go of.
 * The balance is left alone because the import never moved it.
 */
export async function removeBankImport(store: Store, importId: string): Promise<{ removed: number; kept: number }> {
  const rows = await store.select().from(transactions).where(eq(transactions.importId, importId)).orderBy(transactions.id).for("update");
  const links = await store.select().from(bankMovementLinks).where(eq(bankMovementLinks.importId, importId));
  const written = new Map(links.map(l => [l.transactionId, l.writtenAs]));
  const untouched = rows.filter(r => written.get(r.id) === writtenDigest(r)).map(r => r.id);
  const used = new Set<unknown>();
  if (untouched.length > 0) for (const column of ENTRY_USES)
    for (const row of await store.select({ id: column }).from(column.table).where(inArray(column, untouched))) used.add(row.id);
  const remove = untouched.filter(id => !used.has(id));

  await store.delete(bankMovementLinks).where(and(eq(bankMovementLinks.importId, importId), sql`${bankMovementLinks.writtenAs} is null`));
  if (remove.length > 0) await store.delete(transactions).where(inArray(transactions.id, remove));
  await store.update(transactions).set({ importId: null }).where(eq(transactions.importId, importId));
  await store.delete(imports).where(eq(imports.id, importId));
  const outcome = { removed: remove.length, kept: rows.length - remove.length };
  await store.insert(auditLog).values({ entityType: "import", entityId: importId, action: "bank_import_undone", details: JSON.stringify(outcome) });
  return outcome;
}
