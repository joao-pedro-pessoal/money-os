import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";

// Subscription charges recorded by themselves, and every way the same charge can
// arrive a second time. Real migrations and row rules, in memory, invented data.
const isolated = vi.hoisted(() => ({ db: null as unknown as PgliteDatabase<typeof schema>, fallback: null as string | null, demo: false }));
vi.mock("@/db/client", () => ({ get db() { return isolated.db; } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/actions/session", () => ({ hasSession: async () => true }));
vi.mock("@/actions/demoState", () => ({ demoState: async () => (isolated.demo ? { signedIn: false } : null) }));
vi.mock("@/actions/fx", () => ({ getRates: async () => ({ EUR: 1, USD: 1.25 }) }));
vi.mock("@/actions/settings", () => ({ getBaseCurrency: async () => "EUR", getDefaultAccountId: async () => isolated.fallback }));
import { replaceArrived } from "../automaticCharges";
import { claimCharges } from "../bankingImport";
import { commitImport, undoImport } from "../imports";
import { getMonthAhead } from "../monthAhead";
import { answerSubscriptionCharge, getAutomaticCharges, getDueSubscriptionCharges, saveAutomaticCharges, settleSubscriptionCharges } from "../subscriptionCharges";
import { deleteTransaction } from "../transactions";

let engine: PGlite;
const form = (data: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(data)) f.set(k, v); return f; };
const on = (day: string) => vi.setSystemTime(new Date(`${day}T10:00:00Z`));
const entries = () => isolated.db.select().from(schema.transactions).orderBy(schema.transactions.date, schema.transactions.id);
const charges = async () => (await isolated.db.select().from(schema.subscriptionCharges)).map(c => [c.dueOn, c.status]).sort();
const balance = async (id = "a") => Number((await isolated.db.select().from(schema.accounts).where(eq(schema.accounts.id, id)))[0].balance);
const asked = async () => (await getDueSubscriptionCharges()).charges.map(c => c.dueOn);
const subscribe = (values: Partial<typeof schema.subscriptions.$inferInsert> = {}) => isolated.db.insert(schema.subscriptions)
  .values({ id: "music", name: "Music", amount: "9.99", currency: "EUR", cadence: "monthly", accountId: "a", categoryId: "fun", nextChargeAt: new Date(2026, 11, 5), createdAt: new Date(2026, 10, 1), ...values });
const spend = (id: string, values: Partial<typeof schema.transactions.$inferInsert> = {}) => isolated.db.insert(schema.transactions)
  .values({ id, accountId: "a", type: "expense", amount: "-9.99", currency: "EUR", date: new Date("2026-12-06T00:00:00Z"), description: "MUSIC AB", source: "bank", ...values });
const connect = (values: Partial<typeof schema.bankConnections.$inferInsert> = {}) => isolated.db.insert(schema.bankConnections)
  .values({ id: "c", consent: "x", validUntil: new Date("2027-05-01T00:00:00Z"), institution: "Synthetic", bankAccount: "d", accountId: "a", startsOn: "2026-11-01", readThrough: "2026-12-05", ...values });
const statement = (amount: number, description: string, adjust: boolean, day = "2026-12-06") => commitImport("a", "synthetic.csv", [{ date: `${day}T00:00:00.000Z`, amount, description }], "{}", adjust);
/** Already in use before the charge fell due. */
const started = async () => { on("2026-12-01"); await settleSubscriptionCharges(); on("2026-12-05"); };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T10:00:00Z") });
  vi.stubEnv("APP_SECRET", "synthetic-automatic-charges-quota-test-only");
  engine = new PGlite();
  isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  await engine.exec(`CREATE ROLE automatic_test NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO automatic_test;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO automatic_test;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO automatic_test;`);
}, 60_000);
beforeEach(async () => {
  isolated.fallback = null; isolated.demo = false;
  await engine.exec(`RESET ROLE; DELETE FROM work_gates; DELETE FROM users;
    INSERT INTO users(id) VALUES ('person');
    SET ROLE automatic_test;
    SELECT set_config('app.user_id','person',false);`);
  await isolated.db.insert(schema.accounts).values([
    { id: "a", name: "A", institution: "Synthetic", accountType: "bank", balance: "1000", currency: "EUR" },
    { id: "b", name: "B", institution: "Synthetic", accountType: "bank", balance: "200", currency: "EUR" },
    { id: "usd", name: "USD", institution: "Synthetic", accountType: "bank", balance: "300", currency: "USD" },
  ]);
  await isolated.db.insert(schema.categories).values([{ id: "fun", name: "Fun", kind: "expense" }, { id: "food", name: "Food", kind: "expense" }]);
});
afterAll(async () => { await engine?.close(); vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("a charge nothing else will bring", () => {
  it("is recorded once on its day, however many windows ask", async () => {
    await subscribe(); await started();
    const answers = await Promise.all([settleSubscriptionCharges(), settleSubscriptionCharges()]);
    expect(answers.flatMap(a => a ?? [])).toMatchObject([{ name: "Music", amount: 9.99, currency: "EUR", accountName: "A", dueOn: "2026-12-05" }]);
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await entries()).toMatchObject([{ amount: "-9.99", type: "expense", categoryId: "fun", accountId: "a", merchant: "Music", isRecurring: true }]);
    expect(await charges()).toEqual([["2026-12-05", "automatic"]]);
    expect(await balance()).toBe(990.01);
    expect(await asked()).toEqual([]);
  });
  it("is recorded with its own date when the app is opened later", async () => {
    await subscribe({ cadence: "weekly" }); await started(); on("2026-12-20");
    expect((await settleSubscriptionCharges())!.map(c => c.dueOn)).toEqual(["2026-12-05", "2026-12-12", "2026-12-19"]);
    expect(await balance()).toBe(970.03);
  });
  it("is no longer part of what is still to leave this month", async () => {
    await subscribe(); await started();
    expect((await getMonthAhead()).subscriptions).toMatchObject({ total: 9.99, count: 1 });
    await settleSubscriptionCharges();
    expect((await getMonthAhead()).subscriptions).toMatchObject({ total: 0, count: 0 });
  });
  it("goes to the default account only when no bank could bring it", async () => {
    await subscribe({ accountId: null }); await started();
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await asked()).toEqual(["2026-12-05"]);
    isolated.fallback = "b";
    expect(await settleSubscriptionCharges()).toMatchObject([{ accountName: "B" }]);
    expect(await balance("b")).toBe(190.01);
  });
});

describe("what it leaves for the person", () => {
  it("what fell due before it started, and what falls due while it is off", async () => {
    await subscribe(); on("2026-12-06");
    expect(await settleSubscriptionCharges()).toEqual([]);
    expect(await asked()).toEqual(["2026-12-05"]);
    expect(await getAutomaticCharges()).toBe(true);
    await saveAutomaticCharges(false);
    on("2027-01-05");
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await asked()).toEqual(["2026-12-05", "2027-01-05"]);
    on("2027-01-06"); await saveAutomaticCharges(true);
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await entries()).toEqual([]);
  });
  it("another currency, a closed account and one that looks alike without saying so", async () => {
    await subscribe({ accountId: "usd" });
    await isolated.db.insert(schema.accounts).values({ id: "old", name: "Old", institution: "Synthetic", accountType: "bank", balance: "5", currency: "EUR", active: false });
    isolated.fallback = "b";
    await subscribe({ id: "closed", name: "Closed", accountId: "old", amount: "4" });
    await subscribe({ id: "alike", name: "Streaming", amount: "20" });
    await spend("other", { amount: "-20.00", description: "Shoes", source: "manual" });
    await started();
    expect(await settleSubscriptionCharges()).toBeNull();
    expect((await getDueSubscriptionCharges()).charges.map(c => [c.name, c.match?.id ?? null]).sort()).toEqual([["Closed", null], ["Music", null], ["Streaming", "other"]]);
  });
  it("one whose expense was deleted: it is never written again by itself", async () => {
    await subscribe(); await started(); await settleSubscriptionCharges();
    await deleteTransaction(form({ id: (await entries())[0].id }));
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await balance()).toBe(1000);
    expect(await asked()).toEqual(["2026-12-05"]);
    expect(await answerSubscriptionCharge(form({ subscriptionId: "music", dueOn: "2026-12-05", answer: "skipped" }))).toEqual({ ok: true });
    on("2027-01-05");
    expect(await settleSubscriptionCharges()).toMatchObject([{ dueOn: "2027-01-05" }]);
  });
  it("everything, in the examples", async () => {
    await subscribe(); await started(); isolated.demo = true;
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await entries()).toEqual([]);
  });
});

describe("an expense already there", () => {
  it("answers the charge when it says whose it is, in whatever account", async () => {
    await subscribe(); await spend("early", { accountId: "b", amount: "-10.49", date: new Date("2026-12-04T00:00:00Z"), source: "manual" }); await started();
    expect(await settleSubscriptionCharges()).toEqual([]);
    expect(await entries()).toMatchObject([{ id: "early", categoryId: "fun", isRecurring: true }]);
    expect(await charges()).toEqual([["2026-12-05", "matched"]]);
    expect([await balance(), await balance("b")]).toEqual([1000, 200]);
  });
});

describe("an account read from a bank", () => {
  it("waits for the bank, takes what it brings, and asks when nothing comes", async () => {
    await subscribe(); await connect(); await started();
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await getDueSubscriptionCharges()).toMatchObject({ charges: [], waiting: ["Music"] });
    on("2026-12-11");
    expect(await asked()).toEqual(["2026-12-05"]);
    await spend("late");
    expect(await settleSubscriptionCharges()).toEqual([]);
    expect(await charges()).toEqual([["2026-12-05", "matched"]]);
    expect(await entries()).toHaveLength(1);
  });
  it("is asked about, not recorded, when the bank's permission ended", async () => {
    await subscribe(); await connect({ problem: "expired" }); await started();
    expect(await settleSubscriptionCharges()).toBeNull();
    expect(await asked()).toEqual(["2026-12-05"]);
  });
  it("is waited for when the bank paid it last time, though another account is written down", async () => {
    await subscribe({ accountId: "b" }); await connect(); await spend("before", { date: new Date("2026-11-05T00:00:00Z") });
    await isolated.db.insert(schema.subscriptionCharges).values({ subscriptionId: "music", dueOn: "2026-11-05", status: "matched", transactionId: "before" });
    await started();
    expect(await settleSubscriptionCharges()).toBeNull();
    expect((await getDueSubscriptionCharges()).waiting).toEqual(["Music"]);
  });
});

describe("the same charge arriving after it was recorded", () => {
  beforeEach(async () => { await subscribe(); await started(); await settleSubscriptionCharges(); on("2026-12-08"); });

  it.each([["by name at another price", -10.49, "Music AB", 989.51], ["by the same cents without the name", -9.99, "MSC*9912", 990.01]])("in a statement, %s: counts once", async (_, amount, description, left) => {
    const { importId } = await statement(amount, description, true);
    expect(await entries()).toMatchObject([{ description, source: "csv", categoryId: "fun", isRecurring: true }]);
    expect(await balance()).toBe(left);
    expect(await charges()).toEqual([["2026-12-05", "matched"]]);
    // The same file again brings nothing, and undoing it asks instead of recording.
    await commitImport("a", "again.csv", [{ date: "2026-12-06T00:00:00.000Z", amount, description }], "{}", true);
    expect(await entries()).toHaveLength(1);
    await undoImport(form({ importId }));
    expect(await settleSubscriptionCharges()).toBeNull();
    expect([await balance(), await asked()]).toEqual([1000, ["2026-12-05"]]);
  });
  it("in a statement the balance already had: the account still paid once", async () => {
    await statement(-10.49, "Music AB", false);
    expect(await entries()).toHaveLength(1);
    expect(await balance()).toBe(989.51);
  });
  it("leaves an expense of another price or another day alone", async () => {
    await statement(-9.5, "Lunch", true); await statement(-9.99, "Lunch", true, "2026-12-20");
    expect(await entries()).toHaveLength(3);
    expect(await charges()).toEqual([["2026-12-05", "automatic"]]);
  });
  it("from a bank into another account: the one written down gets its money back", async () => {
    await spend("real", { accountId: "b" });
    expect(await replaceArrived()).toBe(1);
    expect((await entries()).map(e => e.id)).toEqual(["real"]);
    expect([await balance(), await balance("b")]).toEqual([1000, 200]);
  });
  it("from a bank whose balance is followed: the balance stays the bank's", async () => {
    await connect({ keepBalance: true }); await isolated.db.update(schema.accounts).set({ balance: "989.51" }).where(eq(schema.accounts.id, "a"));
    await spend("real", { amount: "-10.49" });
    expect(await settleSubscriptionCharges()).toEqual([]);
    expect(await balance()).toBe(989.51);
    expect(await entries()).toHaveLength(1);
  });
  it("under a name only the person knew, when they say which subscription it is", async () => {
    await spend("real", { description: "MSC*9912", amount: "-10.20" });
    expect(await replaceArrived()).toBe(0);
    await isolated.db.transaction(store => claimCharges(store as never, "music", [{ id: "real", day: "2026-12-06" }]));
    expect((await entries()).map(e => e.id)).toEqual(["real"]);
    expect(await balance()).toBe(989.8);
  });
  it("keeps both when the recorded one was put to use", async () => {
    await isolated.db.insert(schema.tags).values({ id: "t", name: "shared" });
    await isolated.db.insert(schema.transactionTags).values({ transactionId: (await entries())[0].id, tagId: "t" });
    await spend("real");
    expect(await replaceArrived()).toBe(0);
    expect(await entries()).toHaveLength(2);
  });
});
