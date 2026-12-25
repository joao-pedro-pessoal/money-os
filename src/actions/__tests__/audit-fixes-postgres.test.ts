import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";

// The money errors found by the audit of 25 December 2026, each as it was
// reproduced: real migrations and row rules, in memory, with invented data.
const isolated = vi.hoisted(() => ({ db: null as unknown as PgliteDatabase<typeof schema> }));
vi.mock("@/db/client", () => ({ get db() { return isolated.db; } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/actions/session", () => ({ hasSession: async () => true }));
vi.mock("@/actions/fx", () => ({ getRates: async () => ({ EUR: 1, USD: 1.25 }) }));
vi.mock("@/actions/settings", () => ({ getBaseCurrency: async () => "EUR", getDefaultAccountId: async () => null }));
import { submitAccountBalance } from "../accounts";
import { submitBillCreation, submitBillPayment, submitBillSkip } from "../bills";
import { addToAllocation, createBucket, listBucketsWithTotals } from "../buckets";
import { getBudgetsLeft, listBudgets, submitBudgetCreation } from "../budgets";
import { commitImport, undoImport } from "../imports";
import { getMonthAhead } from "../monthAhead";
import { listPurposes } from "../purpose";
import { answerSubscriptionCharge, getDueSubscriptionCharges, recordSubscriptionCharge } from "../subscriptionCharges";
import { createInterestPayment, deleteCategory, deleteTransaction, submitMovementBatch, submitMovementEdit } from "../transactions";
import { RECONCILED_INTEREST } from "../movementInterest";

let engine: PGlite;
let sequence = 0;
const request = () => `quick-00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
const form = (data: Record<string, string>) => {
  const value = new FormData();
  for (const [key, item] of Object.entries(data)) value.append(key, item);
  if (!value.has("requestId")) value.set("requestId", request());
  return value;
};
const today = "2026-12-10";
const movements = () => isolated.db.select().from(schema.transactions);
const interest = () => isolated.db.select().from(schema.interestPayments);
const balances = async () => Object.fromEntries((await isolated.db.select().from(schema.accounts)).map(a => [a.id, Number(a.balance)]));
const row = (amount: number, description: string) => ({ date: "2026-01-05T00:00:00.000Z", amount, description });
const statement = (rows: ReturnType<typeof row>[], adjust: boolean) => commitImport("a", "synthetic.csv", rows, "{}", adjust);
const named = async (description: string) => (await movements()).find(t => t.description === description)!;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T10:00:00Z") });
  vi.stubEnv("APP_SECRET", "synthetic-audit-fixes-quota-test-only");
  engine = new PGlite();
  isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  await engine.exec(`CREATE ROLE audit_fixes_test NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO audit_fixes_test;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO audit_fixes_test;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO audit_fixes_test;`);
}, 60_000);
beforeEach(async () => {
  await engine.exec(`RESET ROLE; DELETE FROM work_gates; DELETE FROM users;
    INSERT INTO users(id) VALUES ('person');
    SET ROLE audit_fixes_test;
    SELECT set_config('app.user_id','person',false);`);
  await isolated.db.insert(schema.accounts).values([
    { id: "a", name: "A", institution: "Synthetic", accountType: "bank", balance: "1000", currency: "EUR" },
    { id: "b", name: "B", institution: "Synthetic", accountType: "bank", balance: "200", currency: "EUR" },
    { id: "usd", name: "USD", institution: "Synthetic", accountType: "bank", balance: "300", currency: "USD" },
  ]);
  await isolated.db.insert(schema.categories).values([{ id: "food", name: "Food", kind: "expense" }, { id: "salary", name: "Salary", kind: "income" }]);
});
afterAll(async () => { await engine?.close(); vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("a statement imported without touching the balance", () => {
  it("never touches it afterwards: editing, moving, deleting or undoing", async () => {
    const { importId } = await statement([row(-40, "one"), row(-60, "two"), row(-5, "three")], false);
    const start = { a: 1000, b: 200, usd: 300 };

    expect(await submitMovementEdit(form({ id: (await named("one")).id, amount: "45", date: today, description: "one" }))).toEqual({ saved: true });
    expect(await balances()).toEqual(start);
    expect(await submitMovementEdit(form({ id: (await named("one")).id, amount: "45", date: today, description: "one", accountId: "b" }))).toEqual({ saved: true });
    expect(await submitMovementBatch(form({ id: (await named("two")).id, operation: "account", value: "b" }))).toEqual({ saved: true });
    expect((await named("two")).accountId).toBe("b");
    expect(await balances()).toEqual(start);

    await deleteTransaction(form({ id: (await named("one")).id }));
    expect(await balances()).toEqual(start);
    await undoImport(form({ importId }));
    expect(await movements()).toEqual([]);
    expect(await balances()).toEqual(start);
  });

  it("does not stop the other movements selected with it from being given back", async () => {
    await statement([row(-40, "history")], false);
    await statement([row(-60, "counted")], true);
    const batch = form({ operation: "delete" });
    for (const t of await movements()) batch.append("id", t.id);
    expect((await balances()).a).toBe(940);
    expect(await submitMovementBatch(batch)).toEqual({ saved: true });
    expect((await balances()).a).toBe(1000);
  });
});

describe("a statement that did move the balance", () => {
  it("gives each account back its own when a movement was moved before undoing", async () => {
    const { importId } = await statement([row(-40, "one"), row(-60, "two")], true);
    await submitMovementBatch(form({ id: (await named("one")).id, operation: "account", value: "b" }));
    expect(await balances()).toMatchObject({ a: 940, b: 160 });
    await undoImport(form({ importId }));
    await undoImport(form({ importId }));
    expect(await balances()).toMatchObject({ a: 1000, b: 200 });
  });

  it("keeps two equal purchases and adds nothing when the same file comes again", async () => {
    const coffees = [row(-1.2, "coffee"), row(-1.2, "coffee")];
    expect(await statement(coffees, true)).toMatchObject({ created: 2, duplicated: 0, net: -2.4 });
    expect(await commitImport("a", "again.csv", coffees, "{}", true)).toMatchObject({ created: 0, duplicated: 2 });
    expect((await balances()).a).toBe(997.6);
  });
});

describe("correcting a balance", () => {
  it.each(["expense", "withdrawal"])("books a fall as %s in the account's own currency", async (classification) => {
    expect(await submitAccountBalance(form({ accountId: "usd", newBalance: "250", classification }))).toEqual({ saved: true });
    expect(await movements()).toMatchObject([{ amount: "-50.00", currency: "USD" }]);
  });
  it.each(["interest", "income", "deposit"])("books a rise as %s in the account's own currency", async (classification) => {
    await submitAccountBalance(form({ accountId: "usd", newBalance: "350", classification }));
    expect(await movements()).toMatchObject([{ amount: "50.00", currency: "USD" }]);
  });

  it("keeps the interest record and its movement the same thing", async () => {
    await submitAccountBalance(form({ accountId: "a", newBalance: "1010", classification: "interest" }));
    const [movement] = await movements();
    await submitMovementEdit(form({ id: movement.id, amount: "12", date: today, description: "x", accountId: "b" }));
    expect(await interest()).toMatchObject([{ accountId: "b", amount: "12.00" }]);
    await deleteTransaction(form({ id: movement.id }));
    expect(await interest()).toEqual([]);
    expect(await balances()).toMatchObject({ a: 1000, b: 200 });
  });

  it("finds the interest of a correction saved before the two shared an id, and only that one", async () => {
    await createInterestPayment(form({ accountId: "a", amount: "10", date: today }));
    const date = new Date();
    await isolated.db.insert(schema.interestPayments).values({ id: "old-interest", accountId: "a", amount: "10", date });
    await isolated.db.insert(schema.transactions).values({ id: "old-movement", accountId: "a", type: "income", amount: "10", date, description: RECONCILED_INTEREST });
    await deleteTransaction(form({ id: "old-movement" }));
    const left = await interest();
    expect(left).toHaveLength(1);
    expect(left[0].id).not.toBe("old-interest");
  });
});

describe("editing a movement", () => {
  it("answers with what to correct instead of throwing, and changes nothing", async () => {
    await statement([row(-40, "one")], true);
    const { id } = await named("one");
    expect((await submitMovementEdit(form({ id, amount: "0", date: today }))).error).toMatch(/positive amount/);
    expect((await submitMovementEdit(form({ id, amount: "40", date: today, categoryId: "salary" }))).error).toMatch(/category/);
    expect((await submitMovementEdit(form({ id, amount: "40", date: today, originalPrice: "30" }))).error).toMatch(/Original price/);
    expect((await submitMovementEdit(form({ id: "gone", amount: "40", date: today }))).error).toMatch(/no longer available/);
    expect((await balances()).a).toBe(960);
  });
});

describe("what is set aside", () => {
  it("leaves the money of an archived account out of its goals, on every page", async () => {
    await createBucket(form({ name: "Goal", targetAmount: "500" }));
    const [bucket] = await listBucketsWithTotals();
    await addToAllocation(form({ accountId: "a", bucketId: bucket.id, amount: "300" }));
    await addToAllocation(form({ accountId: "b", bucketId: bucket.id, amount: "50" }));
    const totals = async () => [(await listBucketsWithTotals())[0].total, (await listPurposes()).grandTotal];
    expect(await totals()).toEqual([350, 350]);
    await isolated.db.update(schema.accounts).set({ active: false }).where(eq(schema.accounts.id, "a"));
    expect(await totals()).toEqual([50, 50]);
    // Nothing is deleted: opening the account again brings it back.
    expect((await listBucketsWithTotals())[0].archived).toMatchObject([{ accountId: "a", amount: 300 }]);
  });

  it("stops holding money for a budget whose only category was deleted", async () => {
    await submitBudgetCreation(form({ name: "Food", period: "monthly", limitAmount: "200", categoryIds: "food", anchorDate: "2026-12-01" }));
    expect(await getBudgetsLeft()).toMatchObject({ total: 200, count: 1 });
    await deleteCategory(form({ id: "food" }));
    expect(await getBudgetsLeft()).toMatchObject({ total: 0, count: 0 });
    expect((await listBudgets()).items).toMatchObject([{ watching: false }]);
  });
});

describe("the rest of the month", () => {
  const bill = (data: Record<string, string>) => submitBillCreation(form({ cadence: "once", currency: "EUR", amount: "400", nextChargeAt: "2026-12-31", ...data }));
  it("counts what is still to pay of each bill, late ones included, and nothing of next month", async () => {
    await bill({ name: "Due" });
    await bill({ name: "Late", nextChargeAt: "2026-12-01", amount: "30" });
    await bill({ name: "In dollars", amount: "125", currency: "USD" });
    await bill({ name: "January", nextChargeAt: "2027-01-01", amount: "999" });
    await bill({ name: "Skipped", amount: "70" });
    const id = async (name: string) => (await isolated.db.select().from(schema.subscriptions).where(eq(schema.subscriptions.name, name)))[0].id;
    expect(await submitBillSkip(form({ billId: await id("Skipped"), dueOn: "2026-12-31" }))).toEqual({ saved: true });
    expect(await submitBillPayment(form({ billId: await id("Due"), dueOn: "2026-12-31", accountId: "a", amount: "150", date: today }))).toEqual({ saved: true });
    expect(await getMonthAhead()).toMatchObject({ bills: { total: 380, count: 3 }, subscriptions: { count: 0 }, net: -380 });
  });
});

describe("the expense of a subscription charge is deleted", () => {
  const due = async () => (await getDueSubscriptionCharges()).charges.map(c => c.dueOn);
  const charge = { subscriptionId: "music", dueOn: "2026-12-05" };
  beforeEach(async () => {
    await isolated.db.insert(schema.subscriptions).values({ id: "music", name: "Music", amount: "9.99", currency: "EUR", cadence: "monthly", accountId: "a", nextChargeAt: new Date(2026, 11, 5), createdAt: new Date(2026, 11, 1) });
  });

  it("asks again about a charge it had recorded, which can be recorded anew", async () => {
    expect(await due()).toEqual([charge.dueOn]);
    expect(await recordSubscriptionCharge(form({ ...charge, amount: "9.99", accountId: "a" }))).toEqual({ ok: true });
    expect(await due()).toEqual([]);
    await deleteTransaction(form({ id: (await movements())[0].id }));
    expect(await due()).toEqual([charge.dueOn]);
    expect((await balances()).a).toBe(1000);
    expect(await recordSubscriptionCharge(form({ ...charge, amount: "9.99", accountId: "a" }))).toEqual({ ok: true });
    expect((await balances()).a).toBe(990.01);
  });

  it("asks again when the expense it was matched to leaves with its import", async () => {
    const { importId } = await commitImport("a", "synthetic.csv", [{ ...row(-9.99, "Music"), date: "2026-12-05T00:00:00.000Z" }], "{}", true);
    const [expense] = await movements();
    expect(await answerSubscriptionCharge(form({ ...charge, answer: "matched", transactionId: expense.id }))).toEqual({ ok: true });
    expect(await due()).toEqual([]);
    await undoImport(form({ importId }));
    expect(await due()).toEqual([charge.dueOn]);
  });

  it("leaves a charge that was said not to have happened answered", async () => {
    await answerSubscriptionCharge(form({ ...charge, answer: "skipped" }));
    await statement([row(-5, "other")], true);
    await deleteTransaction(form({ id: (await movements())[0].id }));
    expect(await due()).toEqual([]);
  });
});
