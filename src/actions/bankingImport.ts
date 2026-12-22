// Internal: writes a confirmed bank reading to the ledger (F38). Never a Server Action.
import { createHash } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { and, eq, getTableColumns, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { accountConnections, accounts, auditLog, bankConnections, bankMovementLinks, billPayments, categories, expectedArrivals, imports, subscriptionCharges, transactions, transactionTags, transfers } from "@/db/schema";
import { decimalCents, type Movement } from "@/lib/banking/reading";
import { findCandidates, markKnown, movementStates, NEARBY_DAYS, planImport, toDecide, type Choices, type ImportPlan, type Mark, type MovementState, type RecordedEntry } from "@/lib/banking/reconcile";
import { localDay } from "@/lib/calendar/localDay";
import { centsText } from "@/lib/csv/validation";

type Store = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type Transaction = typeof transactions.$inferSelect;

/** The mark on an `imports` row that says how to undo it. */
export const BANK_IMPORT = JSON.stringify({ source: "bank" });

export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/**
 * Whether this is the test database of `scripts/bank-demo.mjs`.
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
  /** Last day asked for. */
  through: string;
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

  const known = new Map(links.filter(l => l.bankAccount === bankAccount).map(l => [l.reference, { entryId: l.transactionId, ignored: l.ignored, amount: l.amount, currency: l.currency }]));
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

export type ImportRequest = {
  requestId: string; readingId: string; from: string; choices: Choices;
  /** The person asked for this account to be read again on opening. */
  lasting: boolean;
  /** The sealed authorisation for that; null to import once, or when it is no longer held. */
  keep: { consent: string; validUntil: string } | null;
};
export type ImportOutcome =
  /** `importId` is null when no entry was involved, so there is nothing to undo. */
  | { ok: true; importId: string | null; created: number; linked: number; waiting: number; connected: boolean }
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

/** What a reading made on opening brought. */
export interface OpeningResult {
  created: number;
  waiting: number;
  /** Both balances when they differ. Said, never settled: importing does not move the one here. */
  balances: { bank: string; here: string; currency: string } | null;
}

/** Entries, links and import record for one plan, under the account's lock. */
async function write(store: Store, account: AccountRow, statement: Statement, { create, link, skip }: ImportPlan): Promise<string | null> {
  const bankAccount = statement.bankAccount!;
  const target = [bankMovementLinks.userId, bankMovementLinks.bankAccount, bankMovementLinks.reference];
  const incoming = (...keys: ("accountId" | "transactionId" | "importId" | "writtenAs" | "ignored" | "amount" | "currency")[]) =>
    Object.fromEntries(keys.map(key => [key, sql.raw(`excluded."${bankMovementLinks[key].name}"`)]));
  const about = (movement: Movement) => ({ bankAccount, reference: statement.keys[movement.id], amount: movement.amount, currency: movement.currency, accountId: account.id });

  // An answer about a movement, not part of any import: undoing one leaves it.
  // Over an entry that is here it only means the bank's new figure was seen.
  for (let i = 0; i < skip.length; i += 500)
    await store.insert(bankMovementLinks).values(skip.slice(i, i + 500).map(movement => ({ ...about(movement), ignored: true })))
      .onConflictDoUpdate({ target, set: { ...incoming("amount", "currency"), ignored: sql`${bankMovementLinks.transactionId} is null` } });
  if (create.length + link.length === 0) return null;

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
    await store.delete(bankMovementLinks).where(and(eq(bankMovementLinks.bankAccount, bankAccount), eq(bankMovementLinks.reference, reference), isNull(bankMovementLinks.transactionId)));
    await store.update(bankMovementLinks).set({ reference }).where(eq(bankMovementLinks.id, old.id));
  }
  for (let i = 0; i < tied.length; i += 500)
    await store.insert(bankMovementLinks).values(tied.slice(i, i + 500).map(({ movement, entryId }) => ({
      ...about(movement), transactionId: entryId, importId: record.id, writtenAs: written.get(entryId) ?? null,
    }))).onConflictDoUpdate({
      // Only an entry removed or left out here gets this far with a link: `compare`, under this lock, said so.
      target, set: incoming("accountId", "transactionId", "importId", "writtenAs", "ignored"),
      setWhere: sql`${bankMovementLinks.transactionId} is null`,
    });
  return record.id;
}

/** How far a whole reading got, for the connection that will go on from there. */
function progress(statement: Statement, plan: ImportPlan, states: Record<string, MovementState>, at: Date) {
  const open = toDecide(plan.waiting, states);
  return { readThrough: statement.through, waiting: open.length, waitingFrom: open.map(m => m.day!).sort()[0] ?? null, lastReadAt: at, lastAttemptAt: at, problem: null };
}

/**
 * Another window got there first: the same movement (unique), or an entry
 * deleted while this one waited for it (foreign key, deadlock).
 */
function overtaken(error: unknown): boolean {
  const code = (error as { cause?: { code?: string } }).cause?.code ?? (error as { code?: string }).code;
  return code === "23505" || code === "23503" || code === "40P01";
}

/**
 * Entries, links, import record and receipt, all or nothing.
 *
 * `current` answers with the reading while its authorisation is still held. It
 * is asked again once the account is locked, so disconnecting while this waits
 * means nothing is written.
 */
export async function commitBankImport(request: ImportRequest, current: () => Statement | null): Promise<ImportOutcome> {
  const { requestId, readingId, from, choices, lasting, keep } = request;
  const fingerprint = digest([readingId, from, lasting, Object.entries(choices).sort(([a], [b]) => a.localeCompare(b))]);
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

      const states = movementStates(statement.booked, comparison.candidates, choices, comparison.marks);
      const plan = planImport(statement.booked, states, from);
      if (!keep && plan.create.length + plan.link.length + plan.skip.length === 0) throw new Refusal("nothing");

      const importId = await write(store, account, statement, plan);
      const at = new Date(), reached = { ...progress(statement, plan, states, at), startsOn: from };
      const bankAccount = statement.bankAccount!;
      if (keep) {
        // One connection for each account, on either side: connecting again replaces it.
        await store.delete(bankConnections).where(or(eq(bankConnections.bankAccount, bankAccount), eq(bankConnections.accountId, account.id)));
        await store.insert(bankConnections).values({ ...reached, consent: keep.consent, validUntil: new Date(keep.validUntil), institution: statement.institution, bankAccount, accountId: account.id, attemptDay: localDay(at), attempts: 1 });
      } else await store.update(bankConnections).set(reached).where(and(eq(bankConnections.bankAccount, bankAccount), eq(bankConnections.accountId, account.id)));

      const result: ImportOutcome = { ok: true, importId, created: plan.create.length, linked: plan.link.length, waiting: plan.waiting.length, connected: keep !== null };
      await store.insert(auditLog).values({ id: receiptId, entityType: "import", entityId: importId ?? account.id, action: "bank_imported", details: JSON.stringify({ fingerprint, result }) });
      return result;
    });
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    if (overtaken(error)) return { ok: false, reason: "changed" };
    throw error;
  }
}

/**
 * The same for a reading nobody is looking at: only what needs no decision.
 *
 * The connection is read again under lock and has to be the one the reading
 * started from. Disconnecting, connecting again or deleting the account while
 * the bank was answering therefore means nothing is written, and that it is "gone".
 */
export async function commitOpeningReading(connection: { id: string; consent: string }, statement: Statement, validUntil: string): Promise<OpeningResult | "gone" | "changed"> {
  try {
    return await db.transaction(async store => {
      const [account] = await store.select().from(accounts).where(and(eq(accounts.id, statement.accountId), eq(accounts.active, true))).for("update");
      const [row] = await store.select().from(bankConnections).where(and(eq(bankConnections.id, connection.id), eq(bankConnections.consent, connection.consent))).for("update");
      if (!account || !row || (await importBlock(store, account, statement)) !== null) return "gone";
      const comparison = await compare(store, account.id, statement);
      const states = movementStates(statement.booked, comparison.candidates, {}, comparison.marks);
      const plan = planImport(statement.booked, states, row.startsOn);
      const importId = await write(store, account, statement, plan);
      const reached = progress(statement, plan, states, new Date());
      await store.update(bankConnections).set({ ...reached, validUntil: new Date(validUntil) }).where(eq(bankConnections.id, row.id));
      if (importId) await store.insert(auditLog).values({ entityType: "import", entityId: importId, action: "bank_imported", details: JSON.stringify({ onOpening: true, created: plan.create.length }) });
      const bank = statement.bookedBalance, { balance: here, currency } = account;
      return { created: plan.create.length, waiting: reached.waiting, balances: bank !== null && decimalCents(bank) !== decimalCents(here) ? { bank, here, currency } : null };
    });
  } catch (error) {
    if (overtaken(error)) return "changed";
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
