import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

/**
 * The owner's real accounts on a hosted copy (F38): no disk, and no memory that
 * the next request can count on. The bank is a stand-in for `fetch`.
 */
const isolated = vi.hoisted(() => ({ db: null as unknown as PgliteDatabase<typeof schema>, actor: "owner" as string | null, host: "money.example" }));
vi.mock("@/db/client", () => ({ get db() { return isolated.db; } }));
vi.mock("@/actions/session", () => ({ currentUserId: async (required?: string) => (required !== undefined && isolated.actor !== required ? null : isolated.actor), hasSession: async () => isolated.actor !== null, requireSession: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: isolated.host }), cookies: async () => ({ get: () => ({ value: "browser" }) }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (work: unknown) => work }));
import { GET } from "@/app/api/banking/callback/route";
import { POST } from "@/app/api/banking/open/route";
import * as banking from "../banking";
import { hasOpeningWork } from "../bankingOpening";

const { accounts, bankConnections, transactions } = schema;
const APP = "11111111-2222-4333-8444-555555555555", ORIGIN = "https://money.example";
const pem = () => generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }).privateKey;
const key = pem();

let engine: PGlite;
let bookedBalance: string | null, rows: ReturnType<typeof tx>[], status: Record<string, string>, asked: string[], revoked: string[], sessions: number, up: number, environment: string;
/** Runs while the bank is answering with movements. */
let meanwhile: (() => Promise<unknown>) | null;
let refuse: ((path: string, url: URL) => Response | null) | null;
const logged: string[] = [];

const tx = (reference: string, amount: string, day = "2026-12-18") => ({
  entry_reference: reference, transaction_amount: { amount: amount.replace("-", ""), currency: "EUR" }, credit_debit_indicator: amount.startsWith("-") ? "DBIT" : "CRDT",
  status: "BOOK", booking_date: day, value_date: day, remittance_information: [`SYNTHETIC ${reference}`],
});
const reply = (body: unknown, code = 200, headers = {}) => new Response(JSON.stringify(body), { status: code, headers });
async function answer(method: string, url: URL): Promise<Response> {
  const path = url.pathname, session = path.split("/")[2];
  const no = refuse?.(path, url);
  if (no) return no;
  if (path === "/application") return reply({ environment, active: true, redirect_urls: [`${ORIGIN}/api/banking/callback`] });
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

const open = async (origin = ORIGIN, body?: unknown) => { const response = await POST(new Request(`${ORIGIN}/api/banking/open`, { method: "POST", headers: { origin }, body: JSON.stringify(body) })); return response.ok ? response.json() : response.status; };
/** The program closed and opened again, this long afterwards. */
const later = (minutes: number) => { vi.setSystemTime(Date.now() + minutes * 60_000); up = 0; };
const openLater = async (minutes = 5) => { later(minutes); asked = []; return open(); };
const entries = async () => (await isolated.db.select().from(transactions).where(eq(transactions.accountId, "mine")).orderBy(transactions.amount, transactions.id)).map(e => e.amount);
const balance = async (id = "mine") => (await isolated.db.select().from(accounts).where(eq(accounts.id, id)))[0].balance;
const connections = () => isolated.db.select().from(bankConnections);
const sealed = () => isolated.db.select().from(schema.bankSealed);
const kinds = async () => (await sealed()).map(s => s.kind).sort();
/** Written an hour ago, so no attempt can still be about to use them. */
const age = () => isolated.db.update(schema.bankSealed).set({ createdAt: new Date(Date.now() - 3_600_000) });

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
  engine = new PGlite(); isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  await engine.exec(`CREATE FUNCTION public.current_database() RETURNS name LANGUAGE sql AS $$ SELECT current_setting('test.database')::name $$;
    SET search_path = public, pg_catalog; SELECT set_config('test.database','neondb',false);
    CREATE ROLE bank_app NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO bank_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bank_app;`);
}, 60_000);
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); await engine?.close(); });
beforeEach(async () => {
  vi.unstubAllEnvs(); vi.restoreAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-21T09:00:00Z") });
  Object.assign(isolated, { actor: "owner", host: "money.example" });
  bookedBalance = "500.00"; rows = [tx("a", "-12.50"), tx("b", "100.00")]; status = {}; asked = []; revoked = []; sessions = 0; up = 60; meanwhile = null; refuse = null; logged.length = 0;
  environment = "PRODUCTION";
  delete (globalThis as { moneyosBankingQuietUntil?: number }).moneyosBankingQuietUntil;
  (globalThis as { moneyosBankingAttempts?: Map<string, unknown> }).moneyosBankingAttempts?.clear();
  for (const name of ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION"]) vi.stubEnv(name, "");
  for (const [name, value] of Object.entries({ BANKING_MODE: "owner", BANKING_PROVIDER: "enable_banking", BANKING_ENV: "restricted", BANKING_ORIGIN: ORIGIN, ENABLE_BANKING_APP_ID: APP, ENABLE_BANKING_PRIVATE_KEY: key, VERCEL: "1" })) vi.stubEnv(name, value);
  vi.spyOn(process, "uptime").mockImplementation(() => up);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => { const url = new URL(String(input)); asked.push(`${init!.method} ${url.pathname} ${init!.body ?? ""}`); return answer(init!.method!, url); });
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args.join(" ")); });
  await engine.exec(`RESET ROLE; DELETE FROM users; INSERT INTO users(id) VALUES('owner'),('other');
    INSERT INTO accounts(id,user_id,institution,name,account_type,currency,balance) VALUES
      ('mine','owner','S','Mine','bank','EUR','1000'),('savings','owner','S','Savings','bank','EUR','50'),('theirs','other','S','Theirs','bank','EUR','7');
    SELECT set_config('test.database','neondb',false), set_config('app.user_id','owner',false); SET ROLE bank_app;`);
});

const inMemory = () => (globalThis as { moneyosBankingAttempts?: Map<string, unknown> }).moneyosBankingAttempts?.size ?? 0;

describe("the owner's real accounts on a hosted copy", () => {
  it("connects, saves into the real ledger and reads again on opening, holding nothing in memory", async () => {
    await turnOn("2026-12-01", { balance: true });
    expect([inMemory(), await kinds(), await balance()]).toEqual([0, ["attempt", "kept"], "500.00"]);
    rows.push(tx("c", "-7.00", "2026-12-21")); bookedBalance = "493.00";
    expect(await openLater(90)).toMatchObject([{ created: 1, waiting: 0, problem: null }]);
    expect([await entries(), await balance()]).toEqual([["-12.50", "-7.00", "100.00"], "493.00"]);
    // The attempt ran out of time, and its access is the one that was kept.
    expect([await kinds(), revoked]).toEqual([["kept"], []]);
  });
  it("leaves nothing readable in the database", async () => {
    await turnOn();
    const everything = JSON.stringify([await sealed(), await connections(), await isolated.db.select().from(schema.auditLog), logged]);
    expect(everything).not.toMatch(/bank-session|uid-1|steady|PT50|\d1234|PRIVATE KEY|one-time/);
    expect((await sealed()).map(s => Buffer.from(s.sealed, "base64").toString("latin1")).join()).not.toMatch(/bank-session|SYNTHETIC|PT50/);
  });
  it("a server that has just started does not count as opening the app again", async () => {
    await turnOn();
    expect(await openLater(5)).toEqual([]);
    expect(asked).toEqual([]);
    for (let i = 0; i < 5; i++) await openLater(61);
    expect((await connections())[0].attempts).toBe(4);
  });
  it("uses the bank's answer once, for two returns at the same time", async () => {
    const started = await banking.startBankConsent("PT:Mock ASPSP", true);
    if (!started.ok) throw new Error(started.reason);
    const { state } = JSON.parse(asked.findLast(a => a.startsWith("POST /auth"))!.split(" ").slice(2).join(" "));
    const back = () => GET(new Request(`${ORIGIN}/api/banking/callback?state=${state}&code=one-time`));
    await Promise.all([back(), back()]); await back();
    expect(asked.filter(a => a.startsWith("POST /sessions"))).toHaveLength(1);
    expect(await banking.resumeBankConsent(started.attemptId)).toMatchObject({ ok: true });
  });
  it("gives back an access that arrives after cancelling, and one nobody came back for", async () => {
    const started = await banking.startBankConsent("PT:Mock ASPSP", true);
    if (!started.ok) throw new Error(started.reason);
    const { state } = JSON.parse(asked.findLast(a => a.startsWith("POST /auth"))!.split(" ").slice(2).join(" "));
    let cancelled: Promise<unknown> | null = null;
    refuse = path => { if (path.startsWith("/sessions/") && !cancelled) cancelled = banking.endBankConsent(started.attemptId); return null; };
    await GET(new Request(`${ORIGIN}/api/banking/callback?state=${state}&code=one-time`));
    await cancelled;
    expect(revoked).toEqual(["bank-session-1"]);
    refuse = null;
    await connect(); later(20);
    expect(await hasOpeningWork()).toBe(true);
    refuse = path => (path.startsWith("/sessions/") ? reply({}, 503) : null);
    await open(); expect(await kinds()).toEqual(["attempt"]);
    refuse = null; await open();
    expect([await kinds(), revoked, await hasOpeningWork()]).toEqual([[], ["bank-session-1", "bank-session-2"], false]);
  });
  it("an attempt out of time cannot be used, and disconnecting ends the access and erases it", async () => {
    const { attemptId, bankAccountId } = await connect(); later(16);
    expect(await banking.readBankAccount(attemptId, bankAccountId, "mine")).toEqual({ ok: false, reason: "authentication_required" });
    await turnOn(); await age();
    expect(await banking.disconnectBank((await connections())[0].id)).toEqual({ revoked: true });
    expect(revoked).toContain("bank-session-2");
    expect(await kinds()).not.toContain("kept");
  });
  it("disconnecting while a save waits means nothing is written", async () => {
    const { attemptId, bankAccountId } = await connect(), reading = await look(attemptId, bankAccountId);
    await banking.endBankConsent(attemptId);
    expect(await reading.save()).toEqual({ ok: false, reason: "changed" });
    expect(await entries()).toEqual([]);
  });
  it("another key means connecting again, and one that is not a key says so", async () => {
    await turnOn();
    vi.stubEnv("ENABLE_BANKING_PRIVATE_KEY", pem());
    expect(await openLater(61)).toMatchObject([{ problem: "authentication_required" }]);
    vi.stubEnv("ENABLE_BANKING_PRIVATE_KEY", "not a key");
    expect(await banking.listBankInstitutions()).toEqual({ ok: false, reason: "setup_secret" });
    for (const pasted of [key.replace(/\n/g, "\\n"), key.replace(/\n/g, " ")]) {
      vi.stubEnv("ENABLE_BANKING_PRIVATE_KEY", pasted);
      expect(await banking.listBankInstitutions()).toMatchObject({ ok: true });
    }
  });
  it("refuses a test application, and a test ledger", async () => {
    environment = "SANDBOX";
    expect(await banking.listBankInstitutions()).toEqual({ ok: false, reason: "setup_production" });
    environment = "PRODUCTION";
    await engine.exec("SELECT set_config('test.database','bank_demo',false)");
    const { attemptId, bankAccountId } = await connect();
    expect((await look(attemptId, bankAccountId)).comparison.blocked).toBe("real_ledger");
  });
  it.each([
    ["another person", () => { isolated.actor = "other"; }], ["nobody signed in", () => { isolated.actor = null; }],
    ["another address, such as a preview", () => { isolated.host = "money-preview.example"; }], ["banks off", () => vi.stubEnv("BANKING_MODE", "")],
  ])("does not exist for %s", async (_name, change) => {
    await turnOn(); later(61); asked = []; change();
    expect(await open()).toBe(404);
    expect(await hasOpeningWork()).toBe(false);
    await expect(banking.listBankInstitutions()).rejects.toThrow("Bank connections are not available.");
    expect(asked).toEqual([]);
  });
  it("keeps each person's sealed rows to themselves", async () => {
    await turnOn();
    await engine.query("SELECT set_config('app.user_id','other',false)");
    expect(await sealed()).toEqual([]);
  });
});
