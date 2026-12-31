import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

/** Reading a bank account when the app is opened (F38, delivery D). The bank is a stand-in for `fetch`. */
const isolated = vi.hoisted(() => ({ db: null as unknown as PgliteDatabase<typeof schema>, actor: "owner" as string | null, host: "localhost:3000" }));
vi.mock("@/db/client", () => ({ get db() { return isolated.db; } }));
vi.mock("@/actions/session", () => ({ currentUserId: async (required?: string) => (required !== undefined && isolated.actor !== required ? null : isolated.actor), hasSession: async () => isolated.actor !== null, requireSession: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: isolated.host }), cookies: async () => ({ get: () => ({ value: "browser" }) }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (work: unknown) => work }));
import { GET } from "@/app/api/banking/callback/route";
import { POST } from "@/app/api/banking/open/route";
import * as banking from "../banking";
import { hasOpeningWork } from "../bankingOpening";
import { prepareBackup, replaceBackup } from "../backupService";
import { TABLES } from "../backupTables";
import { deleteTransaction, filterTransactionHistory, submitMovementEdit } from "../transactions";
import { listBudgets } from "../budgets";
import { answerTidy, askAgain, getTidy, getTidySummary } from "../tidy";
import { answerSubscriptionCharge, getDueSubscriptionCharges } from "../subscriptionCharges";
import { NO_TRANSACTION_FILTERS } from "@/lib/money/transactionFilter";

const { accounts, bankConnections, bankMovementLinks, transactions } = schema;
const APP = "11111111-2222-4333-8444-555555555555", ORIGIN = "http://localhost:3000";
const pem = () => generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }).privateKey;
const folder = mkdtempSync(join(tmpdir(), "bank-open-")), keyPath = join(folder, `${APP}.pem`), store = join(folder, "kept");
const key = pem();

let engine: PGlite;
let bookedBalance: string | null, rows: ReturnType<typeof tx>[], status: Record<string, string>, asked: string[], revoked: string[], sessions: number, up: number;
/** Runs while the bank is answering with movements. */
let meanwhile: (() => Promise<unknown>) | null;
let refuse: ((path: string, url: URL) => Response | null) | null;
const logged: string[] = [];

const tx = (reference: string, amount: string, day = "2026-12-18", name = `SYNTHETIC ${reference}`) => ({
  entry_reference: reference, transaction_amount: { amount: amount.replace("-", ""), currency: "EUR" }, credit_debit_indicator: amount.startsWith("-") ? "DBIT" : "CRDT",
  status: "BOOK", booking_date: day, value_date: day, remittance_information: [name],
});
const reply = (body: unknown, code = 200, headers = {}) => new Response(JSON.stringify(body), { status: code, headers });
async function answer(method: string, url: URL): Promise<Response> {
  const path = url.pathname, session = path.split("/")[2];
  const no = refuse?.(path, url);
  if (no) return no;
  if (path === "/application") return reply({ environment: "SANDBOX", active: true, redirect_urls: [`${ORIGIN}/api/banking/callback`] });
  if (path === "/aspsps") return reply({ aspsps: [{ name: "Mock ASPSP", country: "PT", psu_types: ["personal"], maximum_consent_validity: 7_776_000 }] });
  if (path === "/auth") return reply({ url: "https://auth.enablebanking.com/start" });
  if (method === "POST" && path === "/sessions") {
    const id = `bank-session-${++sessions}`; status[id] = "AUTHORIZED";
    return reply({ session_id: id, accounts: [["one", "steady"], ["two", "second"]].map(([uid, hash]) => ({ uid: `uid-${sessions}-${uid}`, identification_hash: hash, account_id: { iban: "PT50000000000000000001234" }, product: "Current", currency: "EUR" })) });
  }
  if (method === "DELETE") { revoked.push(session); status[session] = "REVOKED"; return reply({}); }
  if (path.startsWith("/sessions/")) return reply({ status: status[session], access: { valid_until: "2027-03-20T00:00:00Z" } });
  if (path.endsWith("/balances")) return reply({ balances: bookedBalance === null ? [] : [{ balance_type: "ITBD", balance_amount: { amount: bookedBalance, currency: "EUR" } }] });
  await meanwhile?.();
  const [from, to] = ["date_from", "date_to"].map(name => url.searchParams.get(name)!);
  return reply({ transactions: rows.filter(r => r.booking_date >= from && r.booking_date <= to), continuation_key: null });
}

const calls = (part: string) => asked.filter(a => a.includes(part)).length;
const open = async (origin = ORIGIN, body?: unknown) => { const response = await POST(new Request(`${ORIGIN}/api/banking/open`, { method: "POST", headers: { origin }, body: JSON.stringify(body) })); return response.ok ? response.json() : response.status; };
/** "Read now", for one connection. */
const readNow = async (connection?: string) => open(ORIGIN, { connection: connection ?? (await connections())[0].id });
/** The program closed and opened again, this long afterwards. */
const later = (minutes: number) => { vi.setSystemTime(Date.now() + minutes * 60_000); up = 0; };
const openLater = async (minutes = 5) => { later(minutes); asked = []; return open(); };
const entries = async () => (await isolated.db.select().from(transactions).where(eq(transactions.accountId, "mine")).orderBy(transactions.amount, transactions.id)).map(e => e.amount);
const balance = async (id = "mine") => (await isolated.db.select().from(accounts).where(eq(accounts.id, id)))[0].balance;
const connections = () => isolated.db.select().from(bankConnections);
/** Written an hour ago, so no attempt can still be about to use them. */
const ageSealed = () => { for (const file of sealed()) utimesSync(join(store, file), 0, Date.now() / 1000 - 3600); };
const sealed = () => { try { return readdirSync(store); } catch { return []; } };

async function connect(lasting = true) {
  const started = await banking.startBankConsent("PT:Mock ASPSP", lasting);
  if (!started.ok) throw new Error(started.reason);
  const { state } = JSON.parse(asked.findLast(a => a.startsWith("POST /auth"))!.split(" ").slice(2).join(" "));
  await GET(new Request(`${ORIGIN}/api/banking/callback?state=${state}&code=one-time`));
  const back = await banking.resumeBankConsent(started.attemptId);
  if (!back.ok) throw new Error(back.reason);
  return { attemptId: started.attemptId, bankAccountId: back.accounts[0].id, other: back.accounts[1].id };
}
async function look(attemptId: string, bankAccountId: string, accountId = "mine") {
  const read = await banking.readBankAccount(attemptId, bankAccountId, accountId);
  if (!read.ok || read.reading.comparison?.status !== "compared") throw new Error(JSON.stringify(read));
  const { comparison, period, booked } = read.reading;
  return { comparison, period, booked, save: (choices = {}, from = comparison.startsOn ?? period.from, lasting = false, id = `quick-${randomUUID()}`, options = {}) => banking.importBankMovements(attemptId, comparison.readingId, from, choices, id, { lasting, ...options }) };
}
async function turnOn(from = "2026-12-01", options = {}) {
  const { attemptId, bankAccountId } = await connect();
  expect(await (await look(attemptId, bankAccountId)).save({}, from, true, undefined, options)).toMatchObject({ ok: true, connected: true });
  return attemptId;
}

beforeAll(async () => {
  writeFileSync(keyPath, key, { mode: 0o600 });
  engine = new PGlite(); isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  await engine.exec(`CREATE FUNCTION public.current_database() RETURNS name LANGUAGE sql AS $$ SELECT current_setting('test.database')::name $$;
    SET search_path = public, pg_catalog; SELECT set_config('test.database','bank_demo',false);
    CREATE ROLE bank_app NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO bank_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bank_app;`);
}, 60_000);
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(folder, { recursive: true }); await engine?.close(); });
beforeEach(async () => {
  vi.unstubAllEnvs(); vi.restoreAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-21T09:00:00Z") });
  Object.assign(isolated, { actor: "owner", host: "localhost:3000" });
  bookedBalance = "500.00"; rows = [tx("a", "-12.50"), tx("b", "100.00")]; status = {}; asked = []; revoked = []; sessions = 0; up = 60; meanwhile = null; refuse = null; logged.length = 0;
  rmSync(store, { recursive: true, force: true }); writeFileSync(keyPath, key, { mode: 0o600 });
  delete (globalThis as { moneyosBankingQuietUntil?: number }).moneyosBankingQuietUntil;
  (globalThis as { moneyosBankingAttempts?: Map<string, unknown> }).moneyosBankingAttempts?.clear();
  for (const name of ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION"]) vi.stubEnv(name, "");
  for (const [name, value] of Object.entries({ BANKING_MODE: "owner", BANKING_PROVIDER: "enable_banking", BANKING_ENV: "sandbox", BANKING_ORIGIN: ORIGIN, ENABLE_BANKING_APP_ID: APP, ENABLE_BANKING_PRIVATE_KEY_PATH: keyPath, BANKING_STORE_PATH: store })) vi.stubEnv(name, value);
  vi.spyOn(process, "uptime").mockImplementation(() => up);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => { const url = new URL(String(input)); asked.push(`${init!.method} ${url.pathname} ${init!.body ?? ""}`); return answer(init!.method!, url); });
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args.join(" ")); });
  await engine.exec(`RESET ROLE; DELETE FROM users; INSERT INTO users(id) VALUES('owner'),('other');
    INSERT INTO accounts(id,user_id,institution,name,account_type,currency,balance) VALUES
      ('mine','owner','S','Mine','bank','EUR','1000'),('savings','owner','S','Savings','bank','EUR','50'),('theirs','other','S','Theirs','bank','EUR','7');
    SELECT set_config('test.database','bank_demo',false), set_config('app.user_id','owner',false); SET ROLE bank_app;`);
});

describe("turning it on", () => {
  it("asks the bank for longer only when it is to be read again", async () => {
    const days = () => (Date.parse(JSON.parse(asked.findLast(a => a.startsWith("POST /auth"))!.split(" ").slice(2).join(" ")).access.valid_until) - Date.now()) / 86_400_000;
    await connect(false); expect(days()).toBe(1);
    await connect(true); expect(days()).toBe(90);
  });
  it("keeps the authorisation sealed here, and only a name for it in the database", async () => {
    const attemptId = await turnOn();
    const [row] = await connections();
    expect(row).toMatchObject({ institution: "Mock ASPSP", accountId: "mine", startsOn: "2026-12-01", readThrough: "2026-12-21", waiting: 0, problem: null, ending: "1234", bankBalance: "500.00", keepBalance: false });
    const [file] = sealed();
    expect(sealed()).toEqual([`${row.consent}.sealed`]);
    expect(statSync(join(store, file)).mode & 0o777).toBe(0o600);
    const everything = [JSON.stringify(row), readFileSync(join(store, file), "latin1"), JSON.stringify(await banking.listBankConnections()), JSON.stringify(await isolated.db.select().from(schema.auditLog)), ...logged].join("\n");
    // The last four digits are kept, to tell two accounts apart; never more of the number.
    expect(everything).not.toMatch(/bank-session|uid-1|steady|PT50|\d1234|PRIVATE KEY|one-time/);
    // Closing the page no longer ends the access.
    expect(await banking.endBankConsent(attemptId)).toEqual({ revoked: true });
    expect(revoked).toEqual([]);
  });
  it("without it nothing is kept, and the access is given back as before", async () => {
    const { attemptId, bankAccountId } = await connect(false);
    const reading = await look(attemptId, bankAccountId);
    await expect(reading.save({}, "2026-12-01", true)).rejects.toThrow("Invalid import request.");
    expect(await reading.save()).toMatchObject({ ok: true, created: 2, connected: false });
    await banking.endBankConsent(attemptId);
    expect([revoked, sealed(), await connections()]).toEqual([["bank-session-1"], [], []]);
  });
  it("can be turned on with nothing to import yet, and repeats a lost answer", async () => {
    rows = [];
    const { attemptId, bankAccountId } = await connect(), reading = await look(attemptId, bankAccountId), id = `quick-${randomUUID()}`;
    const first = await reading.save({}, "2026-12-01", true, id);
    expect(first).toMatchObject({ ok: true, importId: null, created: 0, connected: true });
    expect(await reading.save({}, "2026-12-01", true, id)).toEqual(first);
    await banking.endBankConsent(attemptId);
    expect(await reading.save({}, "2026-12-01", true, id)).toEqual(first);
    expect([await connections(), sealed()].map(l => l.length)).toEqual([1, 1]);
  });
  it("goes to no bank when there is nowhere to keep it", async () => {
    writeFileSync(join(folder, "file"), "");
    for (const place of ["", "relative/folder", join(folder, "file", "inside")]) {
      vi.stubEnv("BANKING_STORE_PATH", place);
      expect(await banking.startBankConsent("PT:Mock ASPSP", true), place).toEqual({ ok: false, reason: "setup_store" });
    }
    expect(asked).toEqual([]);
  });
  it("gives back an access that was sealed and never used", async () => {
    const { attemptId, bankAccountId } = await connect(), reading = await look(attemptId, bankAccountId);
    await isolated.db.update(accounts).set({ active: false }).where(eq(accounts.id, "mine"));
    expect(await reading.save({}, "2026-12-01", true)).toEqual({ ok: false, reason: "changed" });
    expect([sealed().length, (await connections()).length]).toEqual([1, 0]);
    expect(await banking.endBankConsent(attemptId)).toEqual({ revoked: true });
    expect([revoked, sealed()]).toEqual([["bank-session-1"], []]);
  });
});

describe("opening the app", () => {
  it("imports what is new, once, and leaves the balance alone", async () => {
    await turnOn(); rows.push(tx("c", "-7.00", "2026-12-21"));
    expect(await openLater()).toEqual([{ id: (await connections())[0].id, institution: "Mock ASPSP", importId: expect.any(String), created: 1, waiting: 0, balances: { bank: "500.00", here: "1000.00", currency: "EUR" }, problem: null, endsOn: null }]);
    expect(await entries()).toEqual(["-12.50", "-7.00", "100.00"]);
    expect(await balance()).toBe("1000.00");
    asked = []; rows.push(tx("d", "-1.00", "2026-12-21"));
    expect(await open()).toEqual([]);
    expect(asked).toEqual([]);
    bookedBalance = null;
    expect(await openLater()).toMatchObject([{ created: 1, balances: null }]);
  });
  it("two windows at once make one reading", async () => {
    await turnOn(); rows.push(tx("c", "-7.00")); later(5); asked = [];
    const [one, two] = await Promise.all([open(), open()]);
    expect([one.length, two.length].sort()).toEqual([0, 1]);
    expect(calls("/transactions")).toBe(1);
    expect(await entries()).toHaveLength(3);
  });
  it("leaves what may be a duplicate or a transfer for the person, and reaches it again until decided", async () => {
    await turnOn();
    await isolated.db.insert(transactions).values([
      { id: "typed", accountId: "mine", amount: "-7.00", currency: "EUR", type: "expense", date: new Date("2026-12-19T12:00:00Z"), description: "Typed" },
      { id: "arrived", accountId: "savings", amount: "40.00", currency: "EUR", type: "income", date: new Date("2026-12-19T12:00:00Z"), description: "Arrived" }]);
    rows.push(tx("c", "-7.00"), tx("d", "-40.00"), tx("e", "-3.00"));
    expect(await openLater()).toMatchObject([{ created: 1, waiting: 2 }]);
    expect((await connections())[0]).toMatchObject({ waiting: 2, waitingFrom: "2026-12-18" });
    // Three weeks on, still offered. Decided on the page, from the saved connection.
    expect(await openLater(21 * 24 * 60)).toMatchObject([{ created: 0, waiting: 2 }]);
    const [{ id }] = await connections(), saved = await banking.openBankConnection(id);
    if (!saved.ok) throw new Error(saved.reason);
    expect(saved.accountId).toBe("mine");
    const reading = await look(saved.attemptId, saved.bankAccountId);
    const of = (amount: string) => reading.booked.find(m => m.amount === amount)!.id;
    expect(await reading.save({ [of("-7.00")]: "typed", [of("-40.00")]: "skip" })).toMatchObject({ ok: true, created: 0, linked: 1, waiting: 0 });
    expect((await connections())[0]).toMatchObject({ waiting: 0, waitingFrom: null, startsOn: "2026-12-01" });
    await banking.endBankConsent(saved.attemptId);
    expect(revoked).toEqual([]);
    expect(await openLater()).toMatchObject([{ created: 0, waiting: 0 }]);
    expect(await entries()).toHaveLength(4);
  });
  it("does not bring back or ask about an entry the person deleted", async () => {
    await turnOn();
    const [bought] = await isolated.db.select().from(transactions).where(eq(transactions.amount, "-12.50"));
    const form = new FormData(); form.set("id", bought.id); await deleteTransaction(form);
    expect(await openLater()).toMatchObject([{ created: 0, waiting: 0 }]);
    expect(await entries()).toEqual(["100.00"]);
  });
  it("keeps an answer to leave a movement out through undoing an import", async () => {
    await isolated.db.insert(transactions).values({ id: "typed", accountId: "mine", amount: "-12.50", currency: "EUR", type: "expense", date: new Date("2026-12-18T12:00:00Z") });
    const { attemptId, bankAccountId } = await connect(), reading = await look(attemptId, bankAccountId);
    const done = await reading.save({ [reading.booked.find(m => m.amount === "-12.50")!.id]: "skip" }, "2026-12-01", true);
    if (!done.ok) throw new Error(done.reason);
    await banking.undoBankMovements(done.importId!);
    expect(await openLater()).toMatchObject([{ created: 0, waiting: 0 }]);
    expect(await entries()).toEqual(["-12.50"]);
  });
  it("asks once about an amount the bank changed, and writes over nothing", async () => {
    await turnOn(); rows[0] = tx("a", "-13.50");
    expect(await openLater()).toMatchObject([{ created: 0, waiting: 1 }]);
    const saved = await banking.openBankConnection((await connections())[0].id);
    if (!saved.ok) throw new Error(saved.reason);
    const reading = await look(saved.attemptId, saved.bankAccountId);
    expect(await reading.save({ [reading.booked.find(m => m.amount === "-13.50")!.id]: "skip" })).toMatchObject({ ok: true, importId: null, created: 0 });
    expect(await openLater()).toMatchObject([{ created: 0, waiting: 0 }]);
    expect(await entries()).toEqual(["-12.50", "100.00"]);
    expect((await isolated.db.select().from(bankMovementLinks)).every(l => l.transactionId !== null && !l.ignored)).toBe(true);
  });
  it("starts on the first day chosen", async () => {
    rows.push(tx("old", "-9.00", "2026-12-10"));
    await turnOn("2026-12-15");
    expect(await openLater()).toMatchObject([{ created: 0, waiting: 0 }]);
    expect(await entries()).toEqual(["-12.50", "100.00"]);
  });
  it("reads two accounts under one authorisation, and gives it back only after the second", async () => {
    const { attemptId, bankAccountId, other } = await connect();
    await (await look(attemptId, bankAccountId)).save({}, "2026-12-01", true);
    rows = [];
    await (await look(attemptId, other, "savings")).save({}, "2026-12-01", true);
    const [one, two] = await connections();
    expect([one.consent === two.consent, sealed().length]).toEqual([true, 1]);
    expect(await banking.disconnectBank(one.id)).toEqual({ revoked: true });
    expect([revoked, sealed().length]).toEqual([[], 1]);
    expect(await banking.disconnectBank(two.id)).toEqual({ revoked: true });
    expect([revoked, sealed()]).toEqual([["bank-session-1"], []]);
  });
});

describe("a balance that follows the bank", () => {
  const points = async () => (await isolated.db.select().from(schema.accountSnapshots)).map(p => p.balance);
  it("moves with every reading, the first included, and never by the movements", async () => {
    await turnOn("2026-12-01", { balance: true });
    expect([await balance(), (await connections())[0].keepBalance]).toEqual(["500.00", true]);
    rows.push(tx("c", "-7.00", "2026-12-21")); bookedBalance = "493.00";
    expect(await openLater()).toMatchObject([{ created: 1, balances: { bank: "493.00", here: "493.00" } }]);
    expect([await balance(), (await points()).at(-1)]).toEqual(["493.00", "493.00"]);
    // A reading with nothing new still says what the balance is.
    bookedBalance = "480.00";
    expect(await openLater()).toMatchObject([{ importId: null, created: 0 }]);
    expect(await balance()).toBe("480.00");
    // A bank that says nothing changes nothing.
    bookedBalance = null;
    expect(await openLater()).toMatchObject([{ balances: null, problem: null }]);
    expect(await balance()).toBe("480.00");
  });
  it("is left alone by a reading that was not whole", async () => {
    await turnOn("2026-12-01", { balance: true }); bookedBalance = "1.00";
    refuse = path => (path.endsWith("/transactions") ? reply({ transactions: rows, continuation_key: "next" }) : null);
    expect(await openLater()).toMatchObject([{ problem: "incomplete" }]);
    expect(await balance()).toBe("500.00");
  });
  it("can be turned on and off afterwards, starting from what the bank last said", async () => {
    await turnOn(); const [{ id }] = await connections();
    await banking.followBankBalance(id, true);
    expect([await balance(), await points()]).toEqual(["500.00", ["500.00"]]);
    await banking.followBankBalance(id, false);
    expect(await balance()).toBe("500.00");
    bookedBalance = "400.00";
    expect(await openLater()).toMatchObject([{ balances: { bank: "400.00", here: "500.00" } }]);
    expect(await banking.listBankConnections()).toMatchObject([{ keepBalance: false, balance: "500.00", bankBalance: "400.00" }]);
    for (const wrong of ["gone", 7 as never]) await expect(banking.followBankBalance(wrong, true)).rejects.toThrow("Connection not found");
    await expect(banking.followBankBalance(id, "yes" as never)).rejects.toThrow("Connection not found");
  });
  it("is not turned on outside the test database", async () => {
    await turnOn(); await engine.exec("SELECT set_config('test.database','moneyos',false)");
    await expect(banking.followBankBalance((await connections())[0].id, true)).rejects.toThrow("Connection not found");
    expect([await balance(), (await connections())[0].keepBalance]).toEqual(["1000.00", false]);
  });
  it("goes on as chosen when the person comes back to decide something", async () => {
    await turnOn("2026-12-01", { balance: true }); bookedBalance = "450.00"; rows.push(tx("c", "-7.00"));
    const saved = await banking.openBankConnection((await connections())[0].id);
    if (!saved.ok) throw new Error(saved.reason);
    expect(await (await look(saved.attemptId, saved.bankAccountId)).save()).toMatchObject({ ok: true, created: 1 });
    expect([await balance(), (await connections())[0].keepBalance]).toEqual(["450.00", true]);
  });
});

describe("a reading the person asked for", () => {
  it("does not spend the day's own, and is made even once they are spent", async () => {
    await turnOn(); // The first of the day.
    for (let i = 0; i < 5; i++) { later(1); expect(await readNow(), String(i)).toMatchObject([{ problem: null }]); }
    expect((await connections())[0].attempts).toBe(1);
    for (let i = 0; i < 3; i++) expect(await openLater(), String(i)).toHaveLength(1);
    expect(await openLater()).toEqual([]);
    rows.push(tx("c", "-7.00"));
    expect(await readNow()).toMatchObject([{ created: 1 }]);
  });
  it("asks nothing of a bank whose permission ended", async () => {
    await turnOn(); await isolated.db.update(bankConnections).set({ problem: "authentication_required" }); asked = [];
    expect(await readNow()).toMatchObject([{ created: 0, problem: "authentication_required" }]);
    expect(asked).toEqual([]);
  });
  it("reads that connection and no other", async () => {
    const { attemptId, bankAccountId, other } = await connect();
    await (await look(attemptId, bankAccountId)).save({}, "2026-12-01", true);
    rows = [];
    await (await look(attemptId, other, "savings")).save({}, "2026-12-01", true);
    later(5); asked = [];
    const [, two] = await connections();
    expect(await readNow(two.id)).toMatchObject([{ id: two.id }]);
    expect(calls("/transactions")).toBe(1);
    expect(await readNow("gone")).toEqual([]);
  });
  it("made twice at once is one reading", async () => {
    await turnOn(); rows.push(tx("c", "-7.00")); later(5); asked = [];
    expect((await Promise.all([readNow(), readNow()])).map(n => n.length).sort()).toEqual([0, 1]);
    expect(await entries()).toHaveLength(3);
  });
});

describe("what the page of banks says", () => {
  it("counts what came in this month, and what the bank last said", async () => {
    rows.push(tx("last", "-1.00", "2026-11-29"));
    await isolated.db.insert(transactions).values({ id: "typed", accountId: "mine", amount: "-12.50", currency: "EUR", type: "expense", date: new Date("2026-12-18T12:00:00Z") });
    const { attemptId, bankAccountId } = await connect(), reading = await look(attemptId, bankAccountId);
    await reading.save({ [reading.booked.find(m => m.amount === "-12.50")!.id]: "typed" }, "2026-11-01", true);
    expect(await banking.listBankConnections()).toMatchObject([{ institution: "Mock ASPSP", ending: "1234", account: "Mine", balance: "1000.00", bankBalance: "500.00", currency: "EUR", thisMonth: 1, resting: false, endsSoon: false, problem: null }]);
  });
  it("warns in the last week, there and on opening, and not after", async () => {
    await turnOn(); // Until 20 March 2027.
    vi.setSystemTime(new Date("2027-03-12T23:59:00Z"));
    expect((await banking.listBankConnections())[0].endsSoon).toBe(false);
    await isolated.db.update(bankConnections).set({ readThrough: "2027-03-12" });
    vi.setSystemTime(new Date("2027-03-14T09:00:00Z")); up = 0;
    expect((await banking.listBankConnections())[0].endsSoon).toBe(true);
    expect(await open()).toMatchObject([{ problem: null, endsOn: "2027-03-20T00:00:00.000Z" }]);
    vi.setSystemTime(new Date("2027-03-20T00:00:01Z")); up = 0;
    expect(await banking.listBankConnections()).toMatchObject([{ endsSoon: false, problem: "expired" }]);
    expect(await open()).toMatchObject([{ problem: "expired", endsOn: null }]);
  });
  it("knows which account a bank already feeds", async () => {
    await turnOn("2026-12-01");
    const { attemptId } = await connect();
    expect(await banking.resumeBankConsent(attemptId)).toMatchObject({ accounts: [{ home: "mine" }, { home: null }] });
    expect((await banking.listBankTargets()).accounts).toMatchObject([{ id: "mine", bank: "Mock ASPSP", taken: false }, { id: "savings", bank: null }]);
  });
  it("a category given once goes on by itself with the next one like it", async () => {
    await isolated.db.insert(schema.categories).values({ id: "food", name: "Food", kind: "expense" });
    rows = [{ ...tx("a", "-12.50"), remittance_information: ["CORNER SHOP"] }];
    const { attemptId, bankAccountId } = await connect(), reading = await look(attemptId, bankAccountId);
    await reading.save({}, "2026-12-01", true, undefined, { categories: { [reading.booked[0].id]: "food" } });
    rows.push({ ...tx("b", "-3.00"), remittance_information: ["Corner  shop"] }, tx("c", "-4.00"));
    await openLater();
    expect((await isolated.db.select().from(transactions).orderBy(transactions.amount)).map(t => [t.amount, t.categoryId])).toEqual([["-12.50", "food"], ["-4.00", null], ["-3.00", "food"]]);
  });
});

describe("what the bank limits or refuses", () => {
  it("reads four times a day at most, and again the next day", async () => {
    await turnOn(); // The first of the day.
    for (let i = 0; i < 3; i++) expect(await openLater(), String(i)).toHaveLength(1);
    expect(await openLater()).toEqual([]);
    expect(asked).toEqual([]);
    expect((await banking.listBankConnections())[0].resting).toBe(true);
    expect(await openLater(24 * 60)).toHaveLength(1);
  });
  it("rests until the next day when told to slow down", async () => {
    await turnOn();
    refuse = path => (path.endsWith("/transactions") ? reply({}, 429, { "retry-after": "60" }) : null);
    expect(await openLater()).toMatchObject([{ created: 0, problem: "rate_limited" }]);
    refuse = null;
    expect(await openLater(30)).toEqual([]);
    expect(asked).toEqual([]);
    expect(await openLater(24 * 60)).toMatchObject([{ problem: null }]);
  });
  it("writes nothing from a reading with a hole, and says when it last had a whole one", async () => {
    await turnOn(); const [before] = await connections();
    rows.push(tx("c", "-7.00"));
    refuse = path => (path.endsWith("/transactions") ? reply({ transactions: rows, continuation_key: "next" }) : null);
    expect(await openLater()).toMatchObject([{ created: 0, problem: "incomplete" }]);
    const [after] = await connections();
    expect([after.lastReadAt, after.readThrough]).toEqual([before.lastReadAt, before.readThrough]);
    expect(await entries()).toHaveLength(2);
    refuse = null;
    expect(await openLater()).toMatchObject([{ created: 1, problem: null }]);
  });
  it("says so when the bank does not answer, and tries again next time", async () => {
    await turnOn(); refuse = path => (path.endsWith("/balances") ? reply({}, 503) : null);
    expect(await openLater()).toMatchObject([{ problem: "unavailable" }]);
    refuse = null;
    expect(await openLater()).toMatchObject([{ problem: null }]);
  });
  it("takes the shorter period from a bank that gives no more, unless it leaves a hole", async () => {
    await turnOn(); await isolated.db.update(bankConnections).set({ waitingFrom: "2026-11-01", startsOn: "2026-10-01" });
    refuse = (path, url) => (path.endsWith("/transactions") && url.searchParams.get("date_from")! < "2026-11-22" ? reply({ error: "WRONG_TRANSACTIONS_PERIOD" }, 422) : null);
    rows.push(tx("c", "-7.00"));
    expect(await openLater()).toMatchObject([{ created: 1, problem: null }]);
    await isolated.db.update(bankConnections).set({ readThrough: "2026-11-10" });
    expect(await openLater()).toMatchObject([{ created: 0, problem: "gap" }]);
  });
  it("stops at a gap it cannot fill, and goes on once the person looked", async () => {
    await turnOn(); await isolated.db.update(bankConnections).set({ readThrough: "2026-09-01" });
    rows.push(tx("c", "-7.00"));
    expect(await openLater()).toMatchObject([{ created: 0, problem: "gap" }]);
    expect(calls("/accounts/")).toBe(0);
    const saved = await banking.openBankConnection((await connections())[0].id);
    if (!saved.ok) throw new Error(saved.reason);
    await (await look(saved.attemptId, saved.bankAccountId)).save();
    expect(await openLater()).toMatchObject([{ created: 0, problem: null }]);
  });
});

describe("an authorisation that ended", () => {
  it.each([["EXPIRED", "expired"], ["REVOKED", "authentication_required"]])("%s at the bank: says so, asks no more, and connecting again goes on without repeating", async (ended, problem) => {
    await turnOn(); status["bank-session-1"] = ended;
    expect(await openLater()).toMatchObject([{ created: 0, problem }]);
    expect(await openLater()).toMatchObject([{ problem }]);
    expect(asked).toEqual([]);
    rows.push(tx("c", "-7.00"));
    const { attemptId, bankAccountId } = await connect(), reading = await look(attemptId, bankAccountId);
    expect(reading.comparison.startsOn).toBe("2026-12-01");
    expect(await reading.save({}, undefined, true)).toMatchObject({ ok: true, created: 1 });
    expect(await connections()).toMatchObject([{ problem: null }]);
    ageSealed();
    expect(await openLater()).toMatchObject([{ created: 0, problem: null }]);
    expect([await entries(), sealed()].map(l => l.length)).toEqual([3, 1]);
  });
  it("past its date is not even asked about", async () => {
    await turnOn();
    expect(await openLater(100 * 24 * 60)).toMatchObject([{ problem: "expired" }]);
    expect(asked).toEqual([]);
    expect((await banking.listBankConnections())[0].problem).toBe("expired");
  });
  it.each([
    ["altered", () => { const file = join(store, sealed()[0]), bytes = readFileSync(file); bytes[bytes.length - 1] ^= 1; writeFileSync(file, bytes); }],
    ["lost", () => rmSync(store, { recursive: true })],
    ["sealed with another key", () => writeFileSync(keyPath, pem(), { mode: 0o600 })],
  ])("a saved authorisation that was %s means connecting again", async (_name, damage) => {
    await turnOn(); damage();
    expect(await openLater()).toMatchObject([{ problem: "authentication_required" }]);
    expect(asked).toEqual([]);
  });
  it("one file cannot stand in for another", async () => {
    await turnOn(); const [{ consent }] = await connections(), copy = `${"A".repeat(32)}.sealed`;
    writeFileSync(join(store, copy), readFileSync(join(store, `${consent}.sealed`)), { mode: 0o600 });
    await isolated.db.update(bankConnections).set({ consent: "A".repeat(32) });
    expect(await openLater()).toMatchObject([{ problem: "authentication_required" }]);
  });
  it("a key out of place is told apart, and does not use up the day", async () => {
    await turnOn(); rmSync(keyPath);
    for (let i = 0; i < 5; i++) expect(await openLater()).toMatchObject([{ problem: "setup_key" }]);
    writeFileSync(keyPath, key, { mode: 0o600 });
    expect(await openLater()).toMatchObject([{ problem: null }]);
  });
});

describe("disconnecting", () => {
  it("while the bank is answering means nothing is written", async () => {
    await turnOn(); rows.push(tx("c", "-7.00")); const [{ id }] = await connections();
    meanwhile = () => banking.disconnectBank(id);
    expect(await openLater()).toEqual([]);
    expect(await entries()).toEqual(["-12.50", "100.00"]);
    expect([await connections(), revoked, sealed()]).toEqual([[], ["bank-session-1"], []]);
  });
  it("is done here even if the bank does not confirm, and is told to it again later", async () => {
    await turnOn(); refuse = path => (path.startsWith("/sessions/") ? reply({}, 503) : null);
    expect(await banking.disconnectBank((await connections())[0].id)).toEqual({ revoked: false });
    expect([(await connections()).length, sealed().length, await hasOpeningWork()]).toEqual([0, 1, true]);
    refuse = null; ageSealed();
    expect(await openLater()).toEqual([]);
    expect([revoked, sealed(), await hasOpeningWork()]).toEqual([["bank-session-1"], [], false]);
  });
  it("happens by itself when the account is deleted, and is only paused when it is archived", async () => {
    await turnOn();
    await isolated.db.update(accounts).set({ active: false }).where(eq(accounts.id, "mine"));
    expect(await openLater()).toMatchObject([{ problem: "account" }]);
    expect(asked).toEqual([]);
    await isolated.db.delete(accounts).where(eq(accounts.id, "mine"));
    ageSealed();
    expect(await openLater()).toEqual([]);
    expect([revoked, sealed()]).toEqual([["bank-session-1"], []]);
  });
  it("a restored backup reads no bank until the person connects again", async () => {
    await turnOn();
    const data: Record<string, Record<string, unknown>[]> = {};
    for (const [name, table] of Object.entries(TABLES)) data[name] = await isolated.db.select().from(table);
    for (const link of data.bankMovementLinks) delete link.ignored; // As a backup from before that answer existed.
    const backup = JSON.stringify({ version: 1, data });
    expect(prepareBackup(backup).check).toMatchObject({ ok: true });
    expect(backup).not.toContain((await connections())[0].consent);
    await replaceBackup(backup);
    expect([(await connections()).length, (await entries()).length]).toEqual([0, 2]);
    ageSealed();
    expect(await openLater()).toEqual([]);
    expect([revoked, sealed()]).toEqual([["bank-session-1"], []]);
  });
});

describe("who and where", () => {
  it.each([
    ["another person", () => { isolated.actor = "other"; }], ["nobody signed in", () => { isolated.actor = null; }],
    ["another address", () => { isolated.host = "192.168.1.5:3000"; }], ["a hosted copy", () => vi.stubEnv("VERCEL", "1")],
    ["banks off", () => vi.stubEnv("BANKING_MODE", "")], ["nowhere to keep them", () => vi.stubEnv("BANKING_STORE_PATH", "")],
  ])("does not exist for %s", async (_name, change) => {
    await turnOn(); later(5); asked = []; change();
    expect(await open()).toBe(404);
    expect(await hasOpeningWork()).toBe(false);
    expect(asked).toEqual([]);
  });
  it("answers only this site's own page", async () => {
    await turnOn(); later(5); asked = [];
    for (const origin of ["https://elsewhere.example", "null", "http://localhost:3001"]) expect(await open(origin)).toBe(404);
    expect(asked).toEqual([]);
  });
  it("reads nothing into a database that is not the test one", async () => {
    await turnOn(); await engine.exec("SELECT set_config('test.database','moneyos',false)");
    expect(await openLater()).toMatchObject([{ problem: "account" }]);
    expect(asked).toEqual([]);
  });
  it("keeps each person's connections to themselves", async () => {
    await turnOn(); const [{ id }] = await connections();
    await engine.query("SELECT set_config('app.user_id','other',false)");
    expect(await connections()).toEqual([]);
    await expect(isolated.db.insert(bankConnections).values({ userId: "owner", consent: "c", validUntil: new Date(), institution: "i", bankAccount: "b", accountId: "theirs", startsOn: "2026-12-01", readThrough: "2026-12-01" })).rejects.toThrow();
    isolated.actor = "other";
    for (const work of [() => banking.listBankConnections(), () => banking.openBankConnection(id), () => banking.disconnectBank(id), () => banking.followBankBalance(id, true)]) await expect(work()).rejects.toThrow("Bank connections are not available.");
  });
});

describe("sorting what came in", () => {
  const all = () => isolated.db.select().from(transactions).where(eq(transactions.accountId, "mine"));
  const named = async (name: string) => (await all()).filter(e => e.description === name).sort((a, b) => a.date.getTime() - b.date.getTime());
  const group = async (name: string) => (await getTidy()).groups.find(g => g.description === name)!;
  const ids = async (name: string) => (await group(name)).entries.map(e => e.id);
  const totals = async () => (await filterTransactionHistory(NO_TRANSACTION_FILTERS)).totals;
  const undo = async () => { const [latest] = await banking.listBankHistory(); return banking.undoBankMovements(latest.id); };
  beforeEach(async () => {
    await isolated.db.insert(schema.categories).values([{ id: "food", name: "Food", kind: "expense" }, { id: "subs", name: "Subscriptions", kind: "expense" }, { id: "pay", name: "Salary", kind: "income" }]);
    rows = [
      tx("f1", "40.00", "2026-12-10", "From Funds"), tx("f2", "30.00", "2026-12-12", "From Funds"), tx("s", "900.00", "2026-12-01", "Employer"),
      tx("g1", "-29.90", "2026-11-15", "Gym"), tx("g2", "-29.90", "2026-12-15", "Gym"), tx("z", "0.00", "2026-12-14", "Card check"),
      tx("m", "-9.99", "2026-12-20", "Music AB"),
    ];
    await isolated.db.insert(schema.subscriptions).values({ id: "music", name: "Music", amount: "9.99", categoryId: "subs", nextChargeAt: new Date("2026-12-20T12:00:00Z"), createdAt: new Date("2026-10-01T00:00:00Z") });
  });

  it("does not bring a card check of 0.00, nor show one brought before", async () => {
    await turnOn("2026-11-01");
    expect(await named("Card check")).toEqual([]);
    await isolated.db.insert(transactions).values({ accountId: "mine", date: new Date("2026-12-14T00:00:00Z"), amount: "0", type: "expense", source: "bank", description: "Older check" });
    expect((await filterTransactionHistory(NO_TRANSACTION_FILTERS)).rows.map(r => r.description)).not.toContain("Older check");
    expect(await getTidySummary()).toMatchObject({ movements: 6, total: 4 });
  });
  it("own money stops being income, now and in what comes later, and can be asked again", async () => {
    await turnOn("2026-11-01", { balance: true });
    const kept = await balance();
    expect((await totals()).inflow).toBe(970);
    expect((await group("From Funds")).question.ask).toBe("own");
    expect(await answerTidy(await ids("From Funds"), "own")).toEqual({ saved: true });
    expect(await totals()).toMatchObject({ inflow: 900, transfers: 2 });
    expect(await balance()).toBe(kept);

    rows.push(tx("f3", "15.00", "2026-12-21", "FROM FUNDS"), tx("t1", "-15.00", "2026-12-21", "From Funds"));
    await openLater();
    expect((await all()).filter(e => e.amount === "15.00" || e.amount === "-15.00").map(e => [e.amount, e.type]).sort()).toEqual([["-15.00", "expense"], ["15.00", "transfer"]]);
    const [own] = (await getTidy()).own;
    expect(own.ids).toHaveLength(3);
    expect(await askAgain(own.ids)).toEqual({ saved: true });
    expect((await totals()).inflow).toBe(985);
    expect((await getTidy()).own).toEqual([]);
  });
  it("ties payments to a subscription with its category, answers the charge, and repeats it", async () => {
    await turnOn("2026-11-01");
    expect((await getDueSubscriptionCharges()).charges).toHaveLength(1);
    expect((await group("Music AB")).question).toEqual({ ask: "subscription", id: "music", name: "Music" });
    expect(await answerTidy(await ids("Music AB"), "subscription", "music")).toEqual({ saved: true });
    expect(await named("Music AB")).toMatchObject([{ categoryId: "subs", isRecurring: true }]);
    expect((await getDueSubscriptionCharges()).charges).toEqual([]);
    expect((await filterTransactionHistory(NO_TRANSACTION_FILTERS)).rows.find(r => r.description === "Music AB")!.subscriptionName).toBe("Music");

    vi.setSystemTime(new Date("2027-01-21T09:00:00Z")); up = 0;
    rows.push(tx("m2", "-10.49", "2027-01-20", "Music AB"), tx("m3", "-50.00", "2027-01-20", "Music AB"));
    await open();
    expect((await named("Music AB")).map(e => [e.amount, e.isRecurring, e.categoryId])).toEqual(expect.arrayContaining([["-10.49", true, "subs"]]));
    expect((await isolated.db.select().from(schema.subscriptionCharges)).map(c => c.dueOn).sort()).toEqual(["2026-12-20", "2027-01-20"]);
    // Undoing that reading takes the charge it answered with it; the person's own answer stays.
    await undo();
    expect((await named("Music AB")).map(e => e.amount)).toEqual(["-9.99"]);
    expect((await isolated.db.select().from(schema.subscriptionCharges)).map(c => c.dueOn)).toEqual(["2026-12-20"]);
  });
  it("creates the subscription once, however many times it is asked", async () => {
    await turnOn("2026-11-01");
    const asked = await ids("Gym");
    expect((await group("Gym")).question).toEqual({ ask: "create", cadence: "monthly" });
    expect(await Promise.all([answerTidy(asked, "create"), answerTidy(asked, "create")])).toEqual(expect.arrayContaining([{ saved: true }, { error: "Something here changed. Reload the page and try again." }]));
    const made = (await isolated.db.select().from(schema.subscriptions)).filter(s => s.name === "Gym");
    expect(made).toMatchObject([{ amount: "29.90", cadence: "monthly", categoryId: "subs", accountId: "mine", currency: "EUR" }]);
    expect((await isolated.db.select().from(schema.subscriptionCharges)).map(c => [c.dueOn, c.status]).sort()).toEqual([["2026-11-15", "matched"], ["2026-12-15", "matched"]]);
    expect((await getDueSubscriptionCharges()).charges.map(c => c.name)).toEqual(["Music"]);
  });
  it("files a name under a category of the right kind, and refuses the rest", async () => {
    await turnOn("2026-11-01");
    const asked = await ids("Employer"), GONE = { error: "Something here changed. Reload the page and try again." };
    expect(await answerTidy(asked, "category", "food")).toHaveProperty("error");
    expect(await answerTidy(asked, "subscription", "music")).toEqual(GONE);
    expect(await answerTidy([], "own")).toEqual(GONE);
    expect(await answerTidy([...asked, ...(await ids("Gym"))], "own")).toEqual(GONE);
    expect(await answerTidy(asked, "category", "pay")).toEqual({ saved: true });
    expect(await answerTidy(asked, "own")).toEqual(GONE);
    expect(await group("Employer")).toBeUndefined();
  });
  it("leaves a charge already answered as it was, and the payment sorted", async () => {
    await turnOn("2026-11-01");
    await isolated.db.insert(schema.subscriptionCharges).values({ subscriptionId: "music", dueOn: "2026-12-20", status: "recorded" });
    await answerTidy(await ids("Music AB"), "subscription", "music");
    expect(await isolated.db.select().from(schema.subscriptionCharges)).toMatchObject([{ status: "recorded", transactionId: null }]);
    expect(await group("Music AB")).toBeUndefined();
  });
  it("confirming a due charge files the payment too", async () => {
    await turnOn("2026-11-01");
    const [{ match, dueOn }] = (await getDueSubscriptionCharges()).charges, form = new FormData();
    for (const [key, value] of Object.entries({ subscriptionId: "music", dueOn, answer: "matched", transactionId: match!.id })) form.set(key, value);
    expect(await answerSubscriptionCharge(form)).toEqual({ ok: true });
    expect(await named("Music AB")).toMatchObject([{ categoryId: "subs", isRecurring: true }]);
  });
  it("a refund lowers its purchase's category instead of counting as income, now and in what comes later", async () => {
    rows.push(tx("b", "-59.90", "2026-12-16", "Shop"), tx("r", "20.00", "2026-12-18", "Shop"), tx("mr", "9.99", "2026-12-21", "Music AB"));
    await turnOn("2026-11-01", { balance: true });
    const kept = await balance(), before = await totals();
    await answerTidy((await named("Shop")).filter(e => Number(e.amount) < 0).map(e => e.id), "category", "food");
    await answerTidy((await named("Music AB")).filter(e => Number(e.amount) < 0).map(e => e.id), "subscription", "music");
    expect((await group("Shop")).question).toEqual({ ask: "refund", day: "2026-12-16", categoryId: "food", subscription: null });
    expect((await group("Music AB")).question).toEqual({ ask: "refund", day: "2026-12-20", categoryId: "subs", subscription: "Music" });
    const asked = await ids("Shop");
    expect(await answerTidy(asked, "refund", "pay")).toHaveProperty("error");
    expect(await answerTidy(asked, "refund", "food")).toEqual({ saved: true });
    expect(await answerTidy(await ids("Music AB"), "refund", "subs")).toEqual({ saved: true });

    const after = await totals();
    expect([after.inflow, after.outflow, after.net]).toEqual([before.inflow - 29.99, Number((before.outflow - 29.99).toFixed(2)), before.net]);
    expect(await balance()).toBe(kept);
    await isolated.db.insert(schema.budgets).values({ id: "b", name: "Food", period: "monthly", limitAmount: "100", anchorDate: new Date("2026-12-01T00:00:00Z") });
    await isolated.db.insert(schema.budgetCategories).values({ budgetId: "b", categoryId: "food" });
    expect((await listBudgets()).items[0]).toMatchObject({ spent: 39.9, remaining: 60.1 });

    rows.push(tx("r2", "5.00", "2026-12-21", "SHOP"));
    await openLater();
    expect((await all()).find(e => e.amount === "5.00")).toMatchObject({ type: "expense", categoryId: "food" });
    // Said by mistake: a category of income on the entry's page takes it back, and the amount stays money in.
    const edit = async (categoryId: string) => {
      const form = new FormData(), [entry] = (await all()).filter(e => e.amount === "5.00");
      for (const [key, value] of Object.entries({ id: entry.id, amount: "5", date: "2026-12-21", description: "SHOP", categoryId, requestId: randomUUID() })) form.set(key, value);
      expect(await submitMovementEdit(form)).toEqual({ saved: true });
      return (await all()).find(e => e.id === entry.id)!;
    };
    expect(await edit("pay")).toMatchObject({ type: "income", amount: "5.00" });
    expect(await edit("food")).toMatchObject({ type: "expense", amount: "5.00" });
    expect(await balance()).toBe(kept);
  });
  it("shows and changes nothing of another person's", async () => {
    await turnOn("2026-11-01"); const asked = await ids("Gym");
    await engine.query("SELECT set_config('app.user_id','other',false)");
    expect(await getTidy()).toEqual({ groups: [], own: [], categories: [] });
    expect(await answerTidy(asked, "own")).toHaveProperty("error");
  });
});
