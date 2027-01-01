// Internal: writes a confirmed bank reading to the ledger (F38). Never a Server Action.
import { createHash } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { and, desc, eq, getTableColumns, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { accountConnections, accounts, auditLog, bankConnections, bankMovementLinks, billPayments, categories, expectedArrivals, imports, subscriptionCharges, subscriptions, transactions, transactionTags, transfers } from "@/db/schema";
import { bankingConfig } from "@/lib/banking/config";
import { kindOf, usualCategories } from "@/lib/banking/categories";
import { decimalCents, type Movement } from "@/lib/banking/reading";
import { dayDistance, findCandidates, markKnown, movementStates, NEARBY_DAYS, planImport, toDecide, type Choices, type ImportPlan, type Mark, type MovementState, type RecordedEntry } from "@/lib/banking/reconcile";
import { usualAnswer, type UsualAnswer } from "@/lib/banking/tidy";
import { isRefund } from "@/lib/money/refund";
import { MATCH_DAYS, NEAR_DAYS } from "@/lib/accounting/subscriptionCharges";
import { isCadence } from "@/lib/accounting/subscriptions";
import { localDay } from "@/lib/calendar/localDay";
import { centsText } from "@/lib/csv/validation";
import { replaceAutomatic } from "./chargeLedger";
import { writeSnapshot } from "./snapshots";

export type Store = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type Transaction = typeof transactions.$inferSelect;

/** The mark on an `imports` row that says how to undo it. */
export const BANK_IMPORT = JSON.stringify({ source: "bank" });

export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/**
 * Whether this is the test database of `scripts/bank-demo.mjs`, or the real one,
 * matches the banks this copy reads.
 *
 * What a test bank says is fictional and must never sit among real money, and
 * the other way round. The database itself is asked, not only a setting:
 * settings are what gets copied to the wrong place.
 */
export async function ledgerAccepts(store: Store = db): Promise<boolean> {
  const { rows } = await store.execute<{ name: string }>(sql`select current_database()::text as name`);
  const testLedger = rows[0]?.name === "bank_demo", realBanks = bankingConfig(process.env)?.environment === "restricted";
  return rows.length > 0 && testLedger !== realBanks;
}

/** What an import needs from a reading, kept on the server with the attempt. */
export interface Statement {
  id: string;
  institution: string;
  /** Digest of provider, institution and account; null when the bank gave no lasting identity. */
  bankAccount: string | null;
  /** The bank's name for the account, and its last characters. */
  name: string;
  ending: string;
  /** The account of the person's that it was compared with; null when saving makes one for it. */
  accountId: string | null;
  complete: boolean;
  currency: string;
  /** Last day asked for. */
  through: string;
  booked: Movement[];
  keys: Record<string, string>;
  bookedBalance: string | null;
  /** Digest of the comparison the person saw. */
  version: string;
}

/** Why a compared reading cannot be saved. */
export type ImportBlock = "real_ledger" | "incomplete" | "no_identity" | "account_kind" | "not_euro" | "other_sync"
  /** An account made here starts at the bank's balance, and an unknown one is not zero. */
  | "no_balance";

export interface Comparison {
  entries: RecordedEntry[];
  candidates: Record<string, string[]>;
  marks: Record<string, Mark>;
  /** For a "transfer" mark: the entries in other accounts it may be the other side of. */
  mirrors: Record<string, string[]>;
}

type AccountRow = typeof accounts.$inferSelect;
/** What an account made for a bank account is, before it exists. */
export const NEW_ACCOUNT = { id: "", accountType: "bank", balanceMeaning: "cash_only" } as const;

export async function importBlock(store: Store, account: Pick<AccountRow, "id" | "accountType" | "balanceMeaning" | "currency">, statement: Pick<Statement, "complete" | "bankAccount">): Promise<ImportBlock | null> {
  if (!(await ledgerAccepts(store))) return "real_ledger";
  if (account.accountType !== "bank" || account.balanceMeaning !== "cash_only") return "account_kind";
  if (account.currency !== "EUR") return "not_euro";
  const [connection] = await store.select({ id: accountConnections.id }).from(accountConnections).where(eq(accountConnections.accountId, account.id)).limit(1);
  if (connection) return "other_sync";
  if (!statement.complete) return "incomplete";
  return statement.bankAccount === null ? "no_identity" : null;
}

/** The booked movements beside what is recorded. Read again under lock before anything is written. */
export async function compare(store: Store, accountId: string | null, statement: Pick<Statement, "bankAccount" | "booked" | "keys">): Promise<Comparison> {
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

/** The category the person last gave to an entry with the same description, for each movement that has one. */
export async function suggestCategories(store: Store, movements: Movement[]): Promise<Record<string, string>> {
  const words = [...new Set(movements.map(m => m.description.toLowerCase()).filter(Boolean))];
  if (words.length === 0) return {};
  const filed = await store
    .select({ description: sql<string>`${transactions.description}`, categoryId: categories.id, kind: categories.kind, refund: sql<boolean>`${transactions.type} = 'expense' and ${transactions.amount} > 0` })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .where(inArray(sql`lower(trim(${transactions.description}))`, words))
    .orderBy(desc(transactions.date), desc(transactions.id));
  return usualCategories(movements, filed);
}

/** What the person last said about each of these names: their own money, or a subscription. */
async function answersBefore(store: Store, movements: Movement[]): Promise<Map<string, UsualAnswer>> {
  const words = [...new Set(movements.map(m => m.description.toLowerCase()).filter(Boolean))];
  if (words.length === 0) return new Map();
  const rows = await store
    .select({ description: transactions.description, amount: transactions.amount, type: transactions.type, source: transactions.source, id: subscriptions.id, price: subscriptions.amount, currency: subscriptions.currency, categoryId: subscriptions.categoryId, filedAs: transactions.categoryId })
    .from(transactions)
    .leftJoin(subscriptionCharges, eq(subscriptionCharges.transactionId, transactions.id))
    .leftJoin(subscriptions, and(eq(subscriptions.id, subscriptionCharges.subscriptionId), eq(subscriptions.active, true), eq(subscriptions.isBill, false)))
    .where(inArray(sql`lower(trim(${transactions.description}))`, words))
    .orderBy(desc(transactions.date), desc(transactions.id));
  const earlier = rows.map(r => ({
    description: r.description ?? "", amount: Number(r.amount), own: r.type === "transfer" && r.source === "bank",
    refund: isRefund({ type: r.type, amount: Number(r.amount) }) ? { categoryId: r.filedAs } : null,
    subscription: r.id === null ? null : { id: r.id, amount: Number(r.price), currency: r.currency!, categoryId: r.categoryId },
  }));
  return new Map(movements.map(m => [m.id, usualAnswer({ ...m, amount: Number(m.amount) }, earlier)]));
}

/**
 * Says that these expenses, held locked by the caller, are charges of a
 * subscription. A charge already answered near that day keeps its answer: two
 * expenses for one charge would hide the next one. Only an expense recorded by
 * itself gives way to the bank's.
 */
export async function claimCharges(store: Store, subscriptionId: string, expenses: { id: string; day: string }[]): Promise<void> {
  const [subscription] = await store.select({ cadence: subscriptions.cadence }).from(subscriptions).where(eq(subscriptions.id, subscriptionId)).for("update");
  if (!subscription) return;
  const near = NEAR_DAYS[isCadence(subscription.cadence) ? subscription.cadence : "monthly"];
  const charges = await store.select({ id: subscriptionCharges.id, dueOn: subscriptionCharges.dueOn, status: subscriptionCharges.status }).from(subscriptionCharges).where(eq(subscriptionCharges.subscriptionId, subscriptionId));
  const answered = charges.map(c => c.dueOn);
  for (const { id, day } of expenses) {
    if (answered.some(dueOn => dayDistance(dueOn, day) < near)) {
      const automatic = charges.find(c => c.status === "automatic" && dayDistance(c.dueOn, day) <= MATCH_DAYS);
      if (automatic) await replaceAutomatic(store, automatic.id, id);
      continue;
    }
    await store.insert(subscriptionCharges).values({ subscriptionId, dueOn: day, status: "matched", transactionId: id });
    answered.push(day);
  }
}

export type ImportRequest = {
  requestId: string; readingId: string; from: string; choices: Choices;
  /** What was on screen beside each new movement. A movement not named here goes in without one. */
  filed: Record<string, string>;
  /** Set the balance here to the bank's, now and at every reading that follows. */
  balance: boolean;
  /** The person asked for this account to be read again on opening. */
  lasting: boolean;
  /** The sealed authorisation for that; null to import once, or when it is no longer held. */
  keep: { consent: string; validUntil: string } | null;
};
export type ImportOutcome =
  /** `importId` is null when no entry was involved, so there is nothing to undo. */
  | { ok: true; importId: string | null; accountId: string; created: number; linked: number; waiting: number; connected: boolean }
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
  importId: string | null;
  created: number;
  waiting: number;
  /** Both balances after the reading; null when the bank did not say its own. */
  balances: { bank: string; here: string; currency: string } | null;
}

/** Sets the account to the bank's booked balance: a correction, never a movement. Says whether it moved. */
export async function followBalance(store: Store, account: Pick<AccountRow, "id" | "balance">, bank: string | null): Promise<boolean> {
  if (bank === null) return false;
  const at = new Date(), moved = decimalCents(bank) !== decimalCents(account.balance);
  await store.update(accounts).set({ balance: bank, lastManualUpdate: at, updatedAt: at }).where(eq(accounts.id, account.id));
  if (moved) await store.insert(auditLog).values({ entityType: "account", entityId: account.id, action: "balance_updated", details: JSON.stringify({ oldBalance: Number(account.balance), newBalance: Number(bank), classification: "bank" }) });
  return moved;
}

/** Entries, links and import record for one plan, under the account's lock. */
async function write(store: Store, account: AccountRow, statement: Statement, { create, link, skip }: ImportPlan, filed: Record<string, string>): Promise<string | null> {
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
  const before = await answersBefore(store, create);
  const entries = create.map(m => {
    // A category chosen on screen is newer than what was said before.
    const usual = before.get(m.id), out = decimalCents(m.amount)! < BigInt(0), refund = filed[m.id] ? null : usual?.refund;
    return {
    id: createId(), accountId: account.id, currency: m.currency, amount: m.amount,
    type: usual?.own && !filed[m.id] ? "transfer" as const : out || refund ? "expense" as const : "income" as const,
    date: new Date(`${m.day}T00:00:00Z`), description: m.description, categoryId: filed[m.id] || refund?.categoryId || usual?.subscription?.categoryId || null,
    isRecurring: Boolean(usual?.subscription), source: "bank" as const, importId: record.id,
    };
  });
  const written = new Map<string, string>();
  for (let i = 0; i < entries.length; i += 500)
    for (const row of await store.insert(transactions).values(entries.slice(i, i + 500)).returning()) written.set(row.id, writtenDigest(row));

  const charges = new Map<string, { id: string; day: string }[]>();
  create.forEach((m, i) => { const s = before.get(m.id)?.subscription; if (s) charges.set(s.id, [...(charges.get(s.id) ?? []), { id: entries[i].id, day: m.day! }]); });
  for (const [subscriptionId, expenses] of charges) await claimCharges(store, subscriptionId, expenses);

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
  return { readThrough: statement.through, waiting: open.length, waitingFrom: open.map(m => m.day!).sort()[0] ?? null, bankBalance: statement.bookedBalance, lastReadAt: at, lastAttemptAt: at, problem: null };
}

/** The account a new bank account is kept in, at the balance the bank states. */
async function openAccount(store: Store, statement: Statement): Promise<AccountRow> {
  if (statement.bookedBalance === null) throw new Refusal("no_balance");
  const [account] = await store.insert(accounts).values({ institution: statement.institution, name: statement.name || statement.institution, accountType: NEW_ACCOUNT.accountType, balanceMeaning: NEW_ACCOUNT.balanceMeaning, currency: "EUR", balance: statement.bookedBalance, lastManualUpdate: new Date() }).returning();
  await store.insert(auditLog).values({ entityType: "account", entityId: account.id, action: "account_created", details: JSON.stringify({ institution: account.institution, name: account.name, balance: account.balance }) });
  return account;
}

/** Categories that are the person's own and fit the direction of the money. */
async function checkFiled(store: Store, movements: Movement[], filed: Record<string, string>): Promise<void> {
  const asked = movements.filter(m => filed[m.id]);
  if (asked.length === 0) return;
  const known = new Map((await store.select({ id: categories.id, kind: categories.kind }).from(categories)).map(c => [c.id, c.kind]));
  if (asked.some(m => known.get(filed[m.id]) !== kindOf(m))) throw new Refusal("changed");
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
export async function commitBankImport(request: ImportRequest, current: (store: Store) => Promise<Statement | null>): Promise<ImportOutcome> {
  const { requestId, readingId, from, choices, filed, balance, lasting, keep } = request;
  const sorted = (given: Record<string, string>) => Object.entries(given).sort(([a], [b]) => a.localeCompare(b));
  const fingerprint = digest([readingId, from, lasting, balance, sorted(choices), sorted(filed)]);
  const receiptId = `bank-${digest(requestId)}`;
  // A repeat is answered even after the reading was forgotten.
  const earlier = await receiptOf(db, receiptId, fingerprint);
  if (earlier) return earlier;
  const asked = await current(db);
  if (!asked) return { ok: false, reason: "changed" };
  const { accountId } = asked;

  /** The balance as this left it, when it moved: a point on the account's history. */
  let moved: { id: string; balance: string; currency: string } | null = null;
  try {
    const done = await db.transaction(async store => {
      const [existing] = accountId === null ? [] : await store.select().from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.active, true))).for("update");
      const repeated = await receiptOf(store, receiptId, fingerprint);
      if (repeated) return repeated;
      const statement = await current(store);
      if (!statement || statement.accountId !== accountId || (accountId !== null && !existing)) throw new Refusal("changed");
      const block = await importBlock(store, existing ?? { ...NEW_ACCOUNT, currency: statement.currency }, statement);
      if (block) throw new Refusal(block);
      const comparison = await compare(store, accountId, statement);
      if (digest(comparison) !== statement.version) throw new Refusal("changed");

      const states = movementStates(statement.booked, comparison.candidates, choices, comparison.marks);
      const plan = planImport(statement.booked, states, from);
      if (!keep && plan.create.length + plan.link.length + plan.skip.length === 0) throw new Refusal("nothing");
      await checkFiled(store, plan.create, filed);

      const account = existing ?? await openAccount(store, statement);
      const importId = await write(store, account, statement, plan, filed);
      const at = new Date(), reached = { ...progress(statement, plan, states, at), startsOn: from };
      const bankAccount = statement.bankAccount!;
      const [connected] = keep ? [] : await store.select({ keepBalance: bankConnections.keepBalance }).from(bankConnections).where(and(eq(bankConnections.bankAccount, bankAccount), eq(bankConnections.accountId, account.id)));
      // Going back to a connection, what was asked for when it was made still stands.
      const followed = (connected?.keepBalance ?? balance) && await followBalance(store, account, statement.bookedBalance);
      if (followed || !existing) moved = { id: account.id, balance: statement.bookedBalance!, currency: account.currency };
      if (keep) {
        // One connection for each account, on either side: connecting again replaces it.
        await store.delete(bankConnections).where(or(eq(bankConnections.bankAccount, bankAccount), eq(bankConnections.accountId, account.id)));
        await store.insert(bankConnections).values({ ...reached, consent: keep.consent, validUntil: new Date(keep.validUntil), institution: statement.institution, bankAccount, ending: statement.ending, accountId: account.id, keepBalance: balance, attemptDay: localDay(at), attempts: 1 });
      } else await store.update(bankConnections).set(reached).where(and(eq(bankConnections.bankAccount, bankAccount), eq(bankConnections.accountId, account.id)));

      const result: ImportOutcome = { ok: true, importId, accountId: account.id, created: plan.create.length, linked: plan.link.length, waiting: plan.waiting.length, connected: keep !== null };
      await store.insert(auditLog).values({ id: receiptId, entityType: "import", entityId: importId ?? account.id, action: "bank_imported", details: JSON.stringify({ fingerprint, result }) });
      return result;
    });
    await recordMoved(moved);
    return done;
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.reason };
    if (overtaken(error)) return { ok: false, reason: "changed" };
    throw error;
  }
}

/** The day's point on the account's history. The balance is already saved, so failing here loses only the point. */
async function recordMoved(moved: { id: string; balance: string; currency: string } | null): Promise<void> {
  if (moved) await writeSnapshot(moved.id, Number(moved.balance), moved.currency).catch(() => console.error("banking_snapshot_failed"));
}

/**
 * The same for a reading nobody is looking at: only what needs no decision.
 *
 * The connection is read again under lock and has to be the one the reading
 * started from. Disconnecting, connecting again or deleting the account while
 * the bank was answering therefore means nothing is written, and that it is "gone".
 */
export async function commitOpeningReading(connection: { id: string; consent: string }, statement: Statement, validUntil: string): Promise<OpeningResult | "gone" | "changed"> {
  let moved: Parameters<typeof recordMoved>[0] = null;
  try {
    const done = await db.transaction(async store => {
      const [account] = await store.select().from(accounts).where(and(eq(accounts.id, statement.accountId ?? ""), eq(accounts.active, true))).for("update");
      const [row] = await store.select().from(bankConnections).where(and(eq(bankConnections.id, connection.id), eq(bankConnections.consent, connection.consent))).for("update");
      if (!account || !row || (await importBlock(store, account, statement)) !== null) return "gone";
      const comparison = await compare(store, account.id, statement);
      const states = movementStates(statement.booked, comparison.candidates, {}, comparison.marks);
      const plan = planImport(statement.booked, states, row.startsOn);
      const importId = await write(store, account, statement, plan, await suggestCategories(store, plan.create));
      const bank = statement.bookedBalance, { currency } = account;
      if (row.keepBalance && await followBalance(store, account, bank)) moved = { id: account.id, balance: bank!, currency };
      const reached = progress(statement, plan, states, new Date());
      await store.update(bankConnections).set({ ...reached, validUntil: new Date(validUntil) }).where(eq(bankConnections.id, row.id));
      if (importId) await store.insert(auditLog).values({ entityType: "import", entityId: importId, action: "bank_imported", details: JSON.stringify({ onOpening: true, created: plan.create.length }) });
      return { importId, created: plan.create.length, waiting: reached.waiting, balances: bank === null ? null : { bank, here: row.keepBalance ? bank : account.balance, currency } };
    });
    await recordMoved(moved);
    return done;
  } catch (error) {
    if (overtaken(error)) return "changed";
    throw error;
  }
}

/** Everything else that can point at an entry. One that is pointed at has been used, so it stays. */
export const ENTRY_USES = [transactionTags.transactionId, transfers.fromTransactionId, transfers.toTransactionId, subscriptionCharges.transactionId, billPayments.transactionId, expectedArrivals.transactionId, transactions.cashbackForId];

/**
 * Takes back a bank import the caller holds locked, inside its transaction.
 *
 * Entries go only if nobody touched them since; the rest stay, as the person
 * left them. Entries that were here before the import are only let go of.
 * The balance is left alone: the import never moved it by these entries, only
 * to what the bank says it is, if the person asked for that.
 */
export async function removeBankImport(store: Store, importId: string): Promise<{ removed: number; kept: number }> {
  const rows = await store.select().from(transactions).where(eq(transactions.importId, importId)).orderBy(transactions.id).for("update");
  const links = await store.select().from(bankMovementLinks).where(eq(bankMovementLinks.importId, importId));
  const written = new Map(links.map(l => [l.transactionId, l.writtenAs]));
  const untouched = rows.filter(r => written.get(r.id) === writtenDigest(r)).map(r => r.id);
  // A charge answered by the import itself, in its own transaction, was not
  // touched by anyone: it goes with its entry and is asked about again.
  const createdAt = new Map(rows.map(r => [r.id, r.createdAt.getTime()]));
  const own = (untouched.length === 0 ? [] : await store.select().from(subscriptionCharges).where(inArray(subscriptionCharges.transactionId, untouched)))
    .filter(c => c.createdAt.getTime() === createdAt.get(c.transactionId!));
  if (own.length > 0) await store.delete(subscriptionCharges).where(inArray(subscriptionCharges.id, own.map(c => c.id)));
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
