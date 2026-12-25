import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

const isolated = vi.hoisted(() => ({ db: null as unknown as PgliteDatabase<typeof schema>, reads: 0, actor: "owner" as string | null, headers: {} as Record<string, string> }));
vi.mock("@/db/client", () => ({ get db() { isolated.reads++; return isolated.db; } }));
// The real reader's contract: a restriction narrows the signed identity and never picks another.
vi.mock("@/actions/session", () => ({ currentUserId: async (required?: string) => (required !== undefined && isolated.actor !== required ? null : isolated.actor), hasSession: async () => isolated.actor !== null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(isolated.headers) }));
import { asUser } from "@/db/acting";
import { localDay } from "@/lib/calendar/localDay";
import * as banking from "../banking";
import { bankingAllowed } from "../bankingAccess";
import { ATTEMPT_MS } from "../bankingAttempts";

const DENIED = "Bank connections are not available.";
let engine: PGlite;
const shift = (days: number) => { const d = new Date(`${localDay()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - days); return d; };

beforeAll(async () => {
  engine = new PGlite(); isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  await engine.exec(`INSERT INTO users(id) VALUES('owner'),('other') ON CONFLICT DO NOTHING;
    INSERT INTO accounts(id,user_id,institution,name,account_type,currency,balance) VALUES
      ('mine','owner','Synthetic','Mine','bank','EUR','1000'),('dollars','owner','Synthetic','Dollars','bank','USD','5'),
      ('broker','owner','Synthetic','Broker','broker','EUR','5'),('theirs','other','Synthetic','Theirs','bank','EUR','7');`);
  for (const [id, user, account] of [["bought", "owner", "mine"], ["not-mine", "other", "theirs"]])
    await engine.query("INSERT INTO transactions(id,user_id,account_id,date,amount,currency,type,description,notes) VALUES($1,$2,$3,$4,'-12.50','EUR','expense','Groceries','keep me')", [id, user, account, shift(5)]);
  // Read-only on purpose: any write this feature attempted would fail here.
  await engine.exec(`CREATE ROLE banking_reader NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO banking_reader; GRANT SELECT ON ALL TABLES IN SCHEMA public TO banking_reader; SET ROLE banking_reader; SELECT set_config('app.user_id','owner',false);`);
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); vi.restoreAllMocks(); await engine?.close(); });
beforeEach(() => {
  vi.useRealTimers(); vi.unstubAllEnvs();
  for (const key of ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION", "OWNER_FULL_EDITION"]) vi.stubEnv(key, "");
  vi.stubEnv("BANKING_MODE", "owner"); vi.stubEnv("BANKING_PROVIDER", "fixture"); vi.stubEnv("BANKING_ENV", "test"); vi.stubEnv("BANKING_ORIGIN", "http://localhost:3000");
  isolated.actor = "owner"; isolated.reads = 0; isolated.headers = { host: "localhost:3000" };
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No provider calls allowed")).mockClear();
});

async function connect(scenario = "normal") {
  const started = await banking.startBankConsent(`fixture-${scenario}`);
  if (!started.ok) throw new Error(started.reason);
  const completed = await banking.completeBankConsent(started.attemptId, true);
  if (!completed.ok) throw new Error(completed.reason);
  return { attemptId: started.attemptId, ...completed };
}
const everyAction = (attemptId = "x", account = "y"): [string, () => Promise<unknown>][] => [
  ["list", () => banking.listBankInstitutions()],
  ["start", () => banking.startBankConsent("fixture-normal")],
  ["complete", () => banking.completeBankConsent(attemptId, true)],
  ["resume", () => banking.resumeBankConsent(attemptId)],
  ["read", () => banking.readBankAccount(attemptId, account, "mine")],
  ["import", () => banking.importBankMovements(attemptId, "r", "2026-12-01", {}, "quick-00000000-0000-4000-8000-000000000000")],
  ["undo import", () => banking.undoBankMovements("i")],
  ["connections", () => banking.listBankConnections()],
  ["history", () => banking.listBankHistory()],
  ["targets", () => banking.listBankTargets()],
  ["follow the balance", () => banking.followBankBalance("c", true)],
  ["open a connection", () => banking.openBankConnection("c")],
  ["disconnect", () => banking.disconnectBank("c")],
  ["end", () => banking.endBankConsent(attemptId)],
];

describe("who can reach a bank by calling the actions directly", () => {
  const refusals: [string, () => void][] = [
    ["nothing configured", () => vi.stubEnv("BANKING_MODE", "")],
    ["an unknown mode", () => vi.stubEnv("BANKING_MODE", "enabled")],
    ["a hosted copy", () => vi.stubEnv("VERCEL", "1")],
    ["nobody signed in, or a revoked session", () => { isolated.actor = null; }],
    ["a second person", () => { isolated.actor = "other"; }],
    ["a second person with the owner's full edition on", () => { isolated.actor = "other"; vi.stubEnv("OWNER_FULL_EDITION", "1"); }],
    ["a request at another address", () => { isolated.headers = { host: "192.168.1.10:3000" }; }],
    ["a request forwarded from another host", () => { isolated.headers = { host: "localhost:3000", "x-forwarded-host": "money.example" }; }],
  ];
  it.each(refusals)("%s gets the same refusal, before any data or provider", async (_name, arrange) => {
    const open = await connect();
    isolated.reads = 0; arrange();
    for (const [name, call] of everyAction(open.attemptId, open.accounts[0].id)) await expect(call(), name).rejects.toThrow(DENIED);
    expect(await bankingAllowed()).toBe(false);
    expect(isolated.reads).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("work done on the owner's behalf is refused too", async () => {
    for (const [name, call] of everyAction()) await expect(asUser("owner", call), name).rejects.toThrow(DENIED);
  });
  it("ignores an identity slipped in with the arguments", async () => {
    isolated.actor = "other";
    await expect((banking.startBankConsent as (...a: unknown[]) => Promise<unknown>)("fixture-normal", "owner", { userId: "owner" })).rejects.toThrow(DENIED);
  });
  it.each(["", "1"])("the owner is let in whatever OWNER_FULL_EDITION says (%j)", async value => {
    vi.stubEnv("OWNER_FULL_EDITION", value);
    expect(await bankingAllowed()).toBe(true);
    expect(await banking.listBankInstitutions()).toMatchObject({ ok: true, institutions: { length: 5 } });
  });
});

describe("one authorisation", () => {
  it("is answered once, even by two answers at the same time", async () => {
    const started = await banking.startBankConsent("fixture-normal");
    if (!started.ok) throw new Error();
    const answers = await Promise.all([banking.completeBankConsent(started.attemptId, true), banking.completeBankConsent(started.attemptId, true)]);
    expect(answers.map(a => a.ok).sort()).toEqual([false, true]);
  });
  it("a refusal connects nothing", async () => {
    const started = await banking.startBankConsent("fixture-normal");
    if (!started.ok) throw new Error();
    expect(await banking.completeBankConsent(started.attemptId, false)).toEqual({ ok: false, reason: "refused" });
    expect(await banking.completeBankConsent(started.attemptId, true)).toMatchObject({ ok: false });
  });
  it("does not mix up two tabs", async () => {
    const [a, b] = [await connect(), await connect()];
    expect(await banking.readBankAccount(a.attemptId, b.accounts[0].id)).toEqual({ ok: false, reason: "authentication_required" });
    await banking.endBankConsent(a.attemptId);
    expect(await banking.readBankAccount(b.attemptId, b.accounts[0].id)).toMatchObject({ ok: true });
  });
  it("is forgotten on disconnecting and when its time runs out", async () => {
    const closed = await connect();
    expect(await banking.endBankConsent(closed.attemptId)).toEqual({ revoked: true });
    expect(await banking.readBankAccount(closed.attemptId, closed.accounts[0].id)).toMatchObject({ ok: false });
    const old = await connect();
    vi.useFakeTimers({ now: Date.now() + ATTEMPT_MS + 1, toFake: ["Date"] });
    expect(await banking.readBankAccount(old.attemptId, old.accounts[0].id)).toMatchObject({ ok: false, reason: "authentication_required" });
  });
  it("gives the browser none of the bank's own identifiers", async () => {
    const open = await connect();
    const reading = await banking.readBankAccount(open.attemptId, open.accounts[0].id, "mine");
    expect(JSON.stringify([open, reading])).not.toMatch(/fixture-(uid|consent|request)|entry-/);
  });
});

describe("reading and comparing", () => {
  it("shows the worked example and offers the recorded purchase to both equal debits", async () => {
    const open = await connect();
    const result = await banking.readBankAccount(open.attemptId, open.accounts[0].id, "mine");
    if (!result.ok) throw new Error(result.reason);
    const { reading } = result;
    expect(reading.totals).toEqual({ count: 3, debits: "25.00", credits: "100.00", net: "75.00" });
    expect([reading.bookedBalance?.amount, reading.unexplained, reading.pending.length]).toEqual(["1075.00", "0.00", 1]);
    if (reading.comparison?.status !== "compared") throw new Error();
    expect(Object.values(reading.comparison.candidates)).toEqual([["bought"], ["bought"]]);
    expect(reading.comparison.entries.map(e => e.id)).toEqual(["bought"]);
  });
  it("refuses another person's account, a broker account and one that does not exist alike", async () => {
    const open = await connect();
    for (const id of ["theirs", "broker", "missing"]) await expect(banking.readBankAccount(open.attemptId, open.accounts[0].id, id)).rejects.toThrow("Account not found");
  });
  it("does not compare across currencies", async () => {
    const open = await connect();
    const result = await banking.readBankAccount(open.attemptId, open.accounts[0].id, "dollars");
    expect(result).toMatchObject({ ok: true, reading: { comparison: { status: "other_currency" } } });
  });
  it("keeps a missing balance missing and a negative one negative", async () => {
    const open = await connect();
    const [, overdrawn, dollars] = await Promise.all(open.accounts.map(a => banking.readBankAccount(open.attemptId, a.id)));
    expect(overdrawn).toMatchObject({ reading: { bookedBalance: { amount: "-45.20" } } });
    expect(dollars).toMatchObject({ reading: { bookedBalance: null, availableBalance: null, review: [{ reason: "other_currency" }] } });
  });
  it("answers each kind of trouble as itself", async () => {
    expect((await connect("empty")).accounts).toEqual([]);
    const expired = await connect("expired");
    expect(await banking.readBankAccount(expired.attemptId, expired.accounts[0].id)).toEqual({ ok: false, reason: "expired" });
    const partial = await connect("partial");
    expect(await banking.readBankAccount(partial.attemptId, partial.accounts[0].id)).toMatchObject({ ok: true, reading: { incomplete: ["page_failed"], unexplained: null } });
    const interrupted = await connect("interrupted");
    expect(await banking.readBankAccount(interrupted.attemptId, interrupted.accounts[0].id)).toMatchObject({ ok: true });
    expect(await banking.readBankAccount(interrupted.attemptId, interrupted.accounts[0].id)).toEqual({ ok: false, reason: "unavailable" });
  });
  it("leaves the recorded entry and balance exactly as they were, and calls no provider", async () => {
    const open = await connect();
    await banking.readBankAccount(open.attemptId, open.accounts[0].id, "mine");
    const { rows } = await engine.query("SELECT t.notes, t.amount, a.balance FROM transactions t JOIN accounts a ON a.id=t.account_id");
    expect(rows).toEqual([{ notes: "keep me", amount: "-12.50", balance: "1000.00" }]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
