import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { eq, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

/** Saving a bank reading (F38, delivery C). Every movement here is invented. */
const isolated = vi.hoisted(() => ({ db: null as unknown as PgliteDatabase<typeof schema>, actor: "owner" as string | null }));
vi.mock("@/db/client", () => ({ get db() { return isolated.db; } }));
vi.mock("@/actions/session", () => ({ currentUserId: async (required?: string) => (required !== undefined && isolated.actor !== required ? null : isolated.actor), hasSession: async () => isolated.actor !== null, requireSession: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (work: unknown) => work }));
import { fixtureProvider } from "@/lib/banking/fixture";
import type { BankAccountRef, BankingProvider, ConsentRef, InstitutionRef, RawBalance, RawMovement } from "@/lib/banking/types";
import { localDay } from "@/lib/calendar/localDay";
import * as banking from "../banking";
import { answerAttempt, findAttempt, openAttempt } from "../bankingAttempts";
import { ENTRY_USES } from "../bankingImport";
import { prepareBackup, replaceBackup } from "../backupService";
import { TABLES } from "../backupTables";
import { deleteTransaction, updateTransaction } from "../transactions";
import { undoImport } from "../imports";

const { accounts, auditLog, bankMovementLinks, imports, transactions } = schema;
let engine: PGlite;
const day = (ago: number) => { const d = new Date(`${localDay()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ago); return d.toISOString().slice(0, 10); };
const row = (reference: string | null, amount: string, over: Partial<RawMovement> = {}): RawMovement =>
  ({ transactionId: null, entryReference: reference, status: "booked", direction: amount.startsWith("-") ? "debit" : "credit", amount: amount.replace("-", ""), currency: "EUR", bookingDate: day(5), valueDate: day(5), description: "SYNTHETIC SHOP", ...over });
const asActor = (id: string) => engine.query("SELECT set_config('app.user_id',$1,false)", [id]);
const request = () => `quick-${randomUUID()}`;

/** A bank that answers with exactly these movements. */
async function connect(movements: RawMovement[], { identity = "steady" as string | null, uid = randomUUID() as string, broken = false, balances = [{ type: "booked", amount: "500.25", currency: "EUR", referenceDate: day(0) }] as RawBalance[] } = {}) {
  let asked = 0;
  const institution = { ref: "test-bank" as InstitutionRef, name: "Banco Exemplo", country: "PT", scenario: null };
  const provider: BankingProvider = {
    ...fixtureProvider(localDay()),
    completeConsent: async () => ({ ref: "c" as ConsentRef, validUntil: `${day(-1)}T00:00:00.000Z` }),
    listAccounts: async () => [{ ref: uid as BankAccountRef, name: "Current", ending: "0001", currency: "EUR", identity }],
    balances: async () => balances,
    movements: async () => { asked++; return { movements, next: broken ? "" : null }; },
    revoke: async () => {},
  };
  const attemptId = await openAttempt({ userId: "owner", institution, provider, state: "s", browser: null, request: "r" });
  await answerAttempt(attemptId, (await findAttempt(attemptId, "owner"))!, "yes");
  const [bankAccountId] = (await findAttempt(attemptId, "owner"))!.accounts.keys();
  const read = async (accountId = "mine") => {
    const result = await banking.readBankAccount(attemptId, bankAccountId, accountId);
    if (!result.ok || result.reading.comparison?.status !== "compared") throw new Error(JSON.stringify(result));
    const { comparison } = result.reading;
    return {
      ...result.reading, comparison,
      save: (choices = {}, from = result.reading.period.from, id = request(), options = {}) => banking.importBankMovements(attemptId, comparison.readingId, from, choices, id, options),
    };
  };
  return { attemptId, read, asked: () => asked };
}
const entries = () => isolated.db.select().from(transactions).where(eq(transactions.accountId, "mine")).orderBy(transactions.amount, transactions.id);
const balance = async (id = "mine") => (await isolated.db.select().from(accounts).where(eq(accounts.id, id)))[0].balance;
const links = () => isolated.db.select().from(bankMovementLinks);
const record = (id: string, amount: string, over: Partial<typeof transactions.$inferInsert> = {}) =>
  isolated.db.insert(transactions).values({ id, accountId: "mine", amount, currency: "EUR", type: amount.startsWith("-") ? "expense" : "income", date: new Date(`${day(5)}T12:00:00Z`), description: "Groceries", notes: "keep me", ...over });
const form = (values: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(values)) f.set(k, v); return f; };

beforeAll(async () => {
  engine = new PGlite(); isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  // The engine has one database with a fixed name; the name asked for is what is under test.
  await engine.exec(`CREATE FUNCTION public.current_database() RETURNS name LANGUAGE sql AS $$ SELECT current_setting('test.database')::name $$;
    SET search_path = public, pg_catalog; SELECT set_config('test.database','bank_demo',false);
    CREATE ROLE bank_app NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO bank_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bank_app;`);
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); vi.restoreAllMocks(); await engine?.close(); });
beforeEach(async () => {
  vi.unstubAllEnvs(); isolated.actor = "owner";
  for (const key of ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION"]) vi.stubEnv(key, "");
  for (const [key, value] of Object.entries({ BANKING_MODE: "owner", BANKING_PROVIDER: "fixture", BANKING_ENV: "test", BANKING_ORIGIN: "http://localhost:3000" })) vi.stubEnv(key, value);
  await engine.exec(`RESET ROLE; DROP TRIGGER IF EXISTS fail_receipt ON audit_log; DELETE FROM users; INSERT INTO users(id) VALUES('owner'),('other');
    INSERT INTO accounts(id,user_id,institution,name,account_type,currency,balance) VALUES
      ('mine','owner','S','Mine','bank','EUR','1000'),('savings','owner','S','Savings','bank','EUR','50'),('theirs','other','S','Theirs','bank','EUR','7');
    SELECT set_config('test.database','bank_demo',false), set_config('app.user_id','owner',false); SET ROLE bank_app;`);
});

describe("what an import writes", () => {
  it("records new movements with the bank's figures and leaves the balance alone", async () => {
    const bank = await connect([row("a", "-12.50"), row("b", "-12.50"), row("c", "100.10"), row("p", "-30.00", { status: "pending" }), row("x", "-9.00", { status: "odd" })]);
    expect(await (await bank.read()).save()).toMatchObject({ ok: true, created: 3, linked: 0, waiting: 0 });
    expect((await entries()).map(e => [e.amount, e.type, e.source, e.date.toISOString().slice(0, 10), e.description, e.externalId])).toEqual([
      ["-12.50", "expense", "bank", day(5), "SYNTHETIC SHOP", null], ["-12.50", "expense", "bank", day(5), "SYNTHETIC SHOP", null], ["100.10", "income", "bank", day(5), "SYNTHETIC SHOP", null]]);
    expect(await balance()).toBe("1000.00");
  });
  it("matches an entry already here without touching its category or notes", async () => {
    await isolated.db.insert(schema.categories).values({ id: "food", name: "Food", kind: "expense" });
    await record("bought", "-12.50", { categoryId: "food" });
    const reading = await (await connect([row("a", "-12.50"), row("b", "-12.50")])).read();
    // Nobody decided: neither is written.
    expect(await reading.save()).toEqual({ ok: false, reason: "nothing" });
    expect(await reading.save({ m1: "bought" })).toMatchObject({ ok: true, created: 1, linked: 1 });
    const all = await entries();
    expect(all).toHaveLength(2);
    expect(all.find(e => e.id === "bought")).toMatchObject({ categoryId: "food", notes: "keep me", source: "manual", importId: null });
  });
  it("starts on the chosen day, included", async () => {
    const reading = await (await connect([row("old", "-1.00", { bookingDate: day(9) }), row("edge", "-2.00", { bookingDate: day(6) }), row("new", "-3.00")])).read();
    expect(await reading.save({}, day(6))).toMatchObject({ created: 2 });
    expect((await entries()).map(e => e.amount)).toEqual(["-3.00", "-2.00"]);
  });
  it("asks before recording what may be a transfer between two of the person's accounts", async () => {
    await record("arrived", "40.00", { accountId: "savings" });
    const reading = await (await connect([row("a", "-40.00")])).read();
    expect(reading.comparison.marks).toEqual({ m1: "transfer" });
    expect(await reading.save()).toEqual({ ok: false, reason: "nothing" });
    expect(await reading.save({ m1: "new" })).toMatchObject({ created: 1 });
  });
  it("respects a side of a recorded transfer, once it is matched", async () => {
    await record("out", "-40.00", { type: "transfer" }); await record("in", "40.00", { accountId: "savings", type: "transfer" });
    await isolated.db.insert(schema.transfers).values({ id: "t", fromTransactionId: "out", toTransactionId: "in" });
    const reading = await (await connect([row("a", "-40.00")])).read();
    expect(reading.comparison.candidates).toEqual({ m1: ["out"] });
    expect(await reading.save({ m1: "out" })).toMatchObject({ created: 0, linked: 1 });
    expect((await isolated.db.select().from(schema.transfers))).toHaveLength(1);
  });
  it("keeps no reference, account identity or session of the bank's in the clear", async () => {
    await (await (await connect([row("SECRET-REF", "-1.00")], { identity: "SECRET-ID", uid: "SECRET-UID" })).read()).save();
    expect(JSON.stringify([await links(), await isolated.db.select().from(imports), await isolated.db.select().from(auditLog), await entries()])).not.toContain("SECRET");
  });
});

describe("reading the same bank again", () => {
  it("knows what it recorded, in any order and after a new authorisation", async () => {
    const both = [row("a", "-12.50"), row("b", "-12.50")];
    await (await (await connect(both)).read()).save();
    const again = await (await connect([row("late", "-7.00"), ...both.reverse()])).read();
    expect(again.comparison.marks).toEqual({ m2: "imported", m3: "imported" });
    expect(await again.save()).toMatchObject({ created: 1 });
    expect(await entries()).toHaveLength(3);
  });
  it("counts equal movements that have no reference", async () => {
    const one = row(null, "-2.00");
    await (await (await connect([one, one])).read()).save();
    const reading = await (await connect([one, one, one])).read();
    // The third looks like the two already here, and they are both taken.
    expect(await reading.save()).toMatchObject({ created: 1 });
    expect(await entries()).toHaveLength(3);
  });
  it("offers the entry again when the bank changed the reference, and does not duplicate it", async () => {
    const first = await (await (await connect([row("old", "-12.50")])).read()).save();
    const reading = await (await connect([row("fresh", "-12.50")])).read();
    const [entry] = await entries();
    expect(await reading.save()).toEqual({ ok: false, reason: "nothing" });
    expect(await reading.save({ m1: entry.id })).toMatchObject({ created: 0, linked: 1 });
    expect(await links()).toHaveLength(1);
    // Still the first import's own entry, so undoing that one still removes it.
    if (!first.ok) throw new Error();
    expect(await banking.undoBankMovements(first.importId!)).toEqual({ removed: 1, kept: 0 });
  });
  it("never writes over a movement whose amount changed at the bank", async () => {
    await (await (await connect([row("a", "-12.50")])).read()).save();
    const reading = await (await connect([row("a", "-13.50")])).read();
    expect(reading.comparison.marks).toEqual({ m1: "changed" });
    expect(await reading.save({ m1: "new" })).toEqual({ ok: false, reason: "nothing" });
    expect((await entries()).map(e => e.amount)).toEqual(["-12.50"]);
  });
  it("recognises it from another of the person's accounts too", async () => {
    const bank = await connect([row("a", "-12.50")]);
    await (await bank.read()).save();
    expect((await bank.read("savings")).comparison.marks).toEqual({ m1: "imported" });
  });
  it("records a pending movement only once it is booked", async () => {
    expect(await (await (await connect([row("a", "-5.00", { status: "pending" })])).read()).save()).toEqual({ ok: false, reason: "nothing" });
    expect(await (await (await connect([row("a", "-5.00")])).read()).save()).toMatchObject({ created: 1 });
  });
  it("asks before bringing back an entry that was deleted here", async () => {
    await (await (await connect([row("a", "-12.50")])).read()).save();
    await deleteTransaction(form({ id: (await entries())[0].id }));
    expect(await balance()).toBe("1000.00");
    const reading = await (await connect([row("a", "-12.50")])).read();
    expect(reading.comparison.marks).toEqual({ m1: "removed" });
    expect(await reading.save()).toEqual({ ok: false, reason: "nothing" });
    expect(await reading.save({ m1: "new" })).toMatchObject({ created: 1 });
    expect([(await entries()).length, (await links()).length]).toEqual([1, 1]);
  });
});

describe("one request, one effect", () => {
  it("answers a repeated or simultaneous request with the same receipt", async () => {
    const bank = await connect([row("a", "-12.50")]);
    const reading = await bank.read(), id = request(), from = day(30);
    const [one, two] = await Promise.all([reading.save({}, from, id), reading.save({}, from, id)]);
    expect(one).toMatchObject({ ok: true, created: 1 });
    expect(two).toEqual(one);
    await banking.endBankConsent(bank.attemptId);
    expect(await reading.save({}, from, id)).toEqual(one);
    expect(await entries()).toHaveLength(1);
    await expect(reading.save({}, day(2), id)).rejects.toThrow("different details");
  });
  it("lets only one of two windows record the same reading", async () => {
    const [a, b] = [await (await connect([row("a", "-12.50")])).read(), await (await connect([row("a", "-12.50")])).read()];
    const results = await Promise.all([a.save(), b.save()]);
    expect(results.map(r => r.ok).sort()).toEqual([false, true]);
    expect(await entries()).toHaveLength(1);
  });
  it("refuses when something here changed after the page was shown", async () => {
    const reading = await (await connect([row("a", "-12.50")])).read();
    await record("typed-meanwhile", "-12.50");
    expect(await reading.save()).toEqual({ ok: false, reason: "changed" });
    expect(await entries()).toHaveLength(1);
  });
  it("writes nothing after disconnecting, or from a reading that was replaced", async () => {
    const bank = await connect([row("a", "-12.50")]);
    const old = await bank.read(); const reading = await bank.read();
    expect(await old.save()).toEqual({ ok: false, reason: "changed" });
    await banking.endBankConsent(bank.attemptId);
    expect(await reading.save()).toEqual({ ok: false, reason: "changed" });
    expect(await entries()).toEqual([]);
  });
  it("leaves nothing behind when it fails at the last step", async () => {
    await engine.exec(`RESET ROLE; CREATE OR REPLACE FUNCTION fail_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'bank_imported' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fail_receipt BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION fail_receipt(); SET ROLE bank_app;`);
    const reading = await (await connect([row("a", "-12.50")])).read(), id = request();
    await expect(reading.save({}, day(30), id)).rejects.toThrow();
    expect([await entries(), await links(), await isolated.db.select().from(imports)]).toEqual([[], [], []]);
    await engine.exec("RESET ROLE; DROP TRIGGER fail_receipt ON audit_log; SET ROLE bank_app;");
    expect(await reading.save({}, day(30), id)).toMatchObject({ ok: true, created: 1 });
  });
});

describe("where it may write", () => {
  it.each(["neondb", "postgres", "bank_demo2", "BANK_DEMO"])("refuses a database called %s", async name => {
    await engine.query("SELECT set_config('test.database',$1,false)", [name]);
    const reading = await (await connect([row("a", "-12.50")])).read();
    expect(reading.comparison.blocked).toBe("real_ledger");
    expect(await reading.save()).toEqual({ ok: false, reason: "real_ledger" });
    expect(await reading.save({}, day(30), request(), { balance: true })).toEqual({ ok: false, reason: "real_ledger" });
    expect([await entries(), await balance()]).toEqual([[], "1000.00"]);
  });
  it.each([
    ["account_kind", "UPDATE accounts SET balance_meaning='bank_and_broker' WHERE id='mine'"],
    ["other_sync", "INSERT INTO account_connections(id,account_id,platform,external_id) VALUES('k','mine','kraken','x')"],
    ["changed", "UPDATE accounts SET active=false WHERE id='mine'"],
  ])("checks the account again when writing: %s", async (reason, change) => {
    const reading = await (await connect([row("a", "-12.50")])).read();
    expect(reading.comparison.blocked).toBeNull();
    await engine.exec(change);
    expect(await reading.save()).toEqual({ ok: false, reason });
  });
  it("refuses an incomplete reading and an account the bank does not identify", async () => {
    expect(await (await (await connect([row("a", "-1.00")], { broken: true })).read()).save()).toEqual({ ok: false, reason: "incomplete" });
    expect(await (await (await connect([row("a", "-1.00")], { identity: null })).read()).save()).toEqual({ ok: false, reason: "no_identity" });
  });
  it("is closed to anyone else, and to figures sent by the browser", async () => {
    const bank = await connect([row("a", "-12.50")]); const reading = await bank.read();
    isolated.actor = "other"; await asActor("other");
    await expect(reading.save()).rejects.toThrow("not available");
    await expect(banking.undoBankMovements("x")).rejects.toThrow("not available");
    await expect(bank.read("theirs")).rejects.toThrow();
    isolated.actor = "owner"; await asActor("owner");
    await expect(bank.read("theirs")).rejects.toThrow("Account not found");
    for (const choices of [[], null, { m1: { amount: "999" } }]) await expect(reading.save(choices as never)).rejects.toThrow("Invalid import request");
  });
  it("keeps one person's links from another", async () => {
    await (await (await connect([row("a", "-12.50")])).read()).save();
    await asActor("other");
    expect(await links()).toEqual([]);
    await expect(isolated.db.insert(bankMovementLinks).values({ userId: "owner", bankAccount: "b", reference: "r", amount: "1", currency: "EUR", accountId: "theirs" })).rejects.toThrow();
  });
});

describe("undoing", () => {
  it("removes what it wrote, lets go of what it matched and keeps what was changed since", async () => {
    await record("bought", "-12.50");
    const done = await (await (await connect([row("a", "-12.50"), row("b", "-3.00"), row("c", "-4.00"), row("d", "-5.00")])).read()).save({ m1: "bought" });
    if (!done.ok) throw new Error(done.reason);
    const all = await entries();
    const [edited, tagged] = [all.find(e => e.amount === "-3.00")!, all.find(e => e.amount === "-4.00")!];
    await updateTransaction(form({ id: edited.id, amount: "3.20", date: day(5), description: "Mine now" }));
    expect(await balance()).toBe("1000.00");
    await isolated.db.insert(schema.tags).values({ id: "tag", name: "Trip" }); await isolated.db.insert(schema.transactionTags).values({ transactionId: tagged.id, tagId: "tag" });
    expect(await banking.undoBankMovements(done.importId!)).toEqual({ removed: 1, kept: 2 });
    expect(await banking.undoBankMovements(done.importId!)).toBeNull();
    expect((await entries()).map(e => [e.amount, e.notes])).toEqual([["-12.50", "keep me"], ["-3.20", null], ["-4.00", null]].sort((a, b) => Number(a[0]) - Number(b[0])));
    expect(await balance()).toBe("1000.00");
    const marks = (await (await connect([row("a", "-12.50"), row("b", "-3.00"), row("d", "-5.00")])).read()).comparison;
    expect(marks.marks).toEqual({ m2: "imported", m3: "removed" });
    expect(marks.candidates).toEqual({ m1: ["bought"] });
  });
  it("a late retry of an undone import does not bring it back", async () => {
    const reading = await (await connect([row("a", "-12.50")])).read(), id = request();
    const done = await reading.save({}, day(30), id);
    if (!done.ok) throw new Error();
    await undoImport(form({ importId: done.importId! })); // From the list of past imports.
    expect(await reading.save({}, day(30), id)).toEqual({ ok: false, reason: "undone" });
    expect(await entries()).toEqual([]);
  });
  it("does not undo a file import from the bank page", async () => {
    await isolated.db.insert(imports).values({ id: "file", accountId: "mine", fileName: "f.csv", columnMapping: "{}" });
    await expect(banking.undoBankMovements("file")).rejects.toThrow("Import not found");
  });
  it("knows every table that can point at an entry", () => {
    const pointing = (Object.values(schema) as unknown[]).filter((v): v is PgTable => is(v, PgTable)).flatMap(table =>
      getTableConfig(table).foreignKeys.flatMap(key => { const { foreignTable, columns } = key.reference(); return foreignTable === transactions ? columns.map(c => `${getTableConfig(table).name}.${c.name}`) : []; }));
    const known = ENTRY_USES.map(c => `${getTableConfig(c.table).name}.${c.name}`);
    expect(pointing.filter(name => name !== "bank_movement_links.transaction_id").sort()).toEqual(known.sort());
  });
});

/** What the account's history and its log say about a balance. */
const points = async () => (await isolated.db.select().from(schema.accountSnapshots)).map(p => [p.accountId, p.balance]);
const moves = async () => (await isolated.db.select().from(auditLog)).filter(l => l.action === "balance_updated").map(l => JSON.parse(l.details!));

describe("the balance", () => {
  it("becomes the bank's when asked, as a correction and not a movement", async () => {
    const reading = await (await connect([row("a", "-12.50")])).read();
    expect(await reading.save({}, day(30), request(), { balance: true })).toMatchObject({ ok: true, created: 1, connected: false });
    expect([await balance(), (await entries()).length, await points()]).toEqual(["500.25", 1, [["mine", "500.25"]]]);
    expect(await moves()).toEqual([{ oldBalance: 1000, newBalance: 500.25, classification: "bank" }]);
    // The same answer again moves nothing, and undoing the movements leaves what the bank says.
    const again = await (await connect([row("a", "-12.50"), row("b", "-1.00")])).read();
    const done = await again.save({}, day(30), request(), { balance: true });
    if (!done.ok) throw new Error(done.reason);
    await banking.undoBankMovements(done.importId!);
    expect([await balance(), (await moves()).length]).toEqual(["500.25", 1]);
  });
  it("stays when the bank gives no booked balance", async () => {
    const reading = await (await connect([row("a", "-12.50")], { balances: [] })).read();
    expect(reading.comparison.blocked).toBeNull();
    expect(await reading.save({}, day(30), request(), { balance: true })).toMatchObject({ ok: true, created: 1 });
    expect([await balance(), await points()]).toEqual(["1000.00", []]);
  });
  it("is not moved by deleting or changing what came from the bank, even after its import was undone", async () => {
    const done = await (await (await connect([row("a", "-12.50"), row("b", "-3.00")])).read()).save({}, day(30), request(), { balance: true });
    if (!done.ok) throw new Error(done.reason);
    const kept = (await entries()).find(e => e.amount === "-3.00")!;
    await updateTransaction(form({ id: kept.id, amount: "4.00", date: day(5), description: "Mine now" }));
    expect(await banking.undoBankMovements(done.importId!)).toEqual({ removed: 1, kept: 1 });
    await deleteTransaction(form({ id: kept.id }));
    expect([await balance(), await entries()]).toEqual(["500.25", []]);
  });
});

describe("an account that is not here yet", () => {
  it("is made with the bank's name and balance, together with its movements", async () => {
    const reading = await (await connect([row("a", "-12.50"), row("b", "40.00")])).read("new");
    const id = request(), done = await reading.save({}, day(30), id);
    if (!done.ok) throw new Error(done.reason);
    const [made] = (await isolated.db.select().from(accounts)).filter(a => !["mine", "savings", "theirs"].includes(a.id));
    expect(made).toMatchObject({ id: done.accountId, institution: "Banco Exemplo", name: "Current", accountType: "bank", balanceMeaning: "cash_only", currency: "EUR", balance: "500.25", active: true });
    expect((await isolated.db.select().from(transactions)).map(t => t.accountId)).toEqual([made.id, made.id]);
    expect(await points()).toEqual([[made.id, "500.25"]]);
    // A lost answer asked for again does not make a second one.
    expect(await reading.save({}, day(30), id)).toEqual(done);
    expect(await isolated.db.select().from(accounts)).toHaveLength(3);
  });
  it("is offered back the next time, instead of another", async () => {
    const done = await (await (await connect([row("a", "-12.50")])).read("new")).save();
    if (!done.ok) throw new Error(done.reason);
    const { attemptId } = await connect([row("a", "-12.50")]);
    expect(await banking.resumeBankConsent(attemptId)).toMatchObject({ accounts: [{ home: done.accountId, blocked: null }] });
    // Archived, it is no longer a home.
    await isolated.db.update(accounts).set({ active: false }).where(eq(accounts.id, done.accountId));
    expect(await banking.resumeBankConsent(attemptId)).toMatchObject({ accounts: [{ home: null }] });
  });
  it("is not made without a balance to start from, nor without anything to record", async () => {
    const unknown = await (await connect([row("a", "-12.50")], { balances: [] })).read("new");
    expect(unknown.comparison.blocked).toBe("no_balance");
    expect(await unknown.save()).toEqual({ ok: false, reason: "no_balance" });
    expect(await (await (await connect([])).read("new")).save()).toEqual({ ok: false, reason: "nothing" });
    expect(await isolated.db.select().from(accounts)).toHaveLength(2);
  });
  it("still asks about what may be the other side of a transfer", async () => {
    await record("arrived", "40.00");
    const reading = await (await connect([row("a", "-40.00")])).read("new");
    expect([reading.comparison.marks, reading.comparison.mirrors]).toEqual([{ m1: "transfer" }, { m1: ["arrived"] }]);
  });
});

describe("categories", () => {
  beforeEach(async () => { await isolated.db.insert(schema.categories).values([{ id: "food", name: "Food", kind: "expense" }, { id: "pay", name: "Pay", kind: "income" }]); });
  it("repeats the last answer given to the same words, whatever their capitals and spaces", async () => {
    await record("older", "-1.00", { description: "synthetic  shop", categoryId: null, date: new Date(`${day(60)}T12:00:00Z`) });
    await record("newer", "-1.00", { description: " Synthetic Shop ", categoryId: "food", date: new Date(`${day(50)}T12:00:00Z`) });
    const reading = await (await connect([row("a", "-12.50"), row("b", "9.00"), row("c", "-3.00", { description: "ELSEWHERE" })])).read();
    // Money in, with the same words, is another matter.
    expect(reading.comparison.categories).toEqual({ m1: "food" });
    await reading.save({}, day(30), request(), { categories: { m1: "food" } });
    expect((await entries()).filter(e => e.source === "bank").map(e => [e.amount, e.categoryId])).toEqual([["-12.50", "food"], ["-3.00", null], ["9.00", null]].sort((x, y) => Number(x[0]) - Number(y[0])));
  });
  it("takes only one that exists and fits the direction of the money", async () => {
    const reading = await (await connect([row("a", "-12.50")])).read();
    for (const categoryId of ["pay", "gone"]) expect(await reading.save({}, day(30), request(), { categories: { m1: categoryId } })).toEqual({ ok: false, reason: "changed" });
    for (const given of [[], "food", { m1: 7 }, { m1: { id: "food" } }]) await expect(reading.save({}, day(30), request(), { categories: given })).rejects.toThrow("Invalid import request");
    // One for a movement that is not in the reading files nothing.
    expect(await reading.save({}, day(30), request(), { categories: { m9: "food", m1: "" } })).toMatchObject({ ok: true, created: 1 });
    expect((await entries())[0].categoryId).toBeNull();
  });
  it("is part of the request: the same one with another category is refused", async () => {
    const reading = await (await connect([row("a", "-12.50")])).read(), id = request();
    await reading.save({}, day(30), id, { categories: { m1: "food" } });
    await expect(reading.save({}, day(30), id)).rejects.toThrow("different details");
  });
});

describe("the page of banks", () => {
  it("lists what came in, newest first, with what is still here", async () => {
    await record("bought", "-12.50");
    const first = await (await (await connect([row("a", "-12.50"), row("b", "-3.00"), row("c", "10.00")])).read()).save({ m1: "bought" });
    const second = await (await (await connect([row("d", "-1.00")])).read()).save();
    if (!first.ok || !second.ok) throw new Error();
    // Both were written in the same moment here; a person's are minutes apart.
    await isolated.db.update(imports).set({ createdAt: new Date(Date.now() - 60_000) }).where(eq(imports.id, first.importId!));
    await isolated.db.insert(imports).values({ id: "file", accountId: "mine", fileName: "f.csv", columnMapping: "{}" });
    await deleteTransaction(form({ id: (await entries()).find(e => e.amount === "-3.00")!.id }));
    expect(await banking.listBankHistory()).toMatchObject([
      { id: second.importId, institution: "Banco Exemplo", account: "Mine", entries: 1, net: "-1.00", currency: "EUR", matched: 0 },
      { id: first.importId, entries: 1, net: "10.00", matched: 1 }]);
  });
  it("offers as targets only plain euro accounts at a bank, and says which are taken", async () => {
    await isolated.db.insert(accounts).values([
      { id: "dollars", institution: "S", name: "Dollars", accountType: "bank", currency: "USD", balance: "1" },
      { id: "broker", institution: "S", name: "Broker", accountType: "broker", currency: "EUR", balance: "1" },
      { id: "both", institution: "S", name: "Both", accountType: "bank", balanceMeaning: "bank_and_broker", currency: "EUR", balance: "1" },
      { id: "old", institution: "S", name: "Old", accountType: "bank", currency: "EUR", balance: "1", active: false }]);
    await engine.exec("INSERT INTO account_connections(id,account_id,platform,external_id) VALUES('k','savings','kraken','x')");
    expect((await banking.listBankTargets()).accounts.map(a => [a.id, a.taken]).sort()).toEqual([["mine", false], ["savings", true]]);
  });
  it("asks the bank once when a reading already on screen is compared with another account", async () => {
    const bank = await connect([row("a", "-12.50")]);
    const [bankAccountId] = (await findAttempt(bank.attemptId, "owner"))!.accounts.keys();
    // Nothing held yet: asked for all the same.
    const first = await banking.readBankAccount(bank.attemptId, bankAccountId, "mine", true);
    const second = await banking.readBankAccount(bank.attemptId, bankAccountId, "savings", true);
    if (!first.ok || !second.ok) throw new Error();
    expect(bank.asked()).toBe(1);
    expect(second.reading.readAt).toBe(first.reading.readAt);
    await banking.readBankAccount(bank.attemptId, bankAccountId, "mine");
    expect(bank.asked()).toBe(2);
  });
});

describe("a personal backup", () => {
  it("brings the links back, so the same movements are not recorded twice", async () => {
    await (await (await connect([row("a", "-12.50"), row("b", "-12.50")])).read()).save();
    const data: Record<string, unknown[]> = {};
    for (const [name, table] of Object.entries(TABLES)) data[name] = await isolated.db.select().from(table);
    const json = JSON.stringify({ version: 1, data });
    expect(prepareBackup(json).check.ok).toBe(true);
    await replaceBackup(json);
    const reading = await (await connect([row("a", "-12.50"), row("b", "-12.50")])).read();
    expect(reading.comparison.marks).toEqual({ m1: "imported", m2: "imported" });
    const [record] = await isolated.db.select().from(imports);
    expect(await banking.undoBankMovements(record.id)).toEqual({ removed: 2, kept: 0 });
  });
});
