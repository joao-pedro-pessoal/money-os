import { describe, expect, it } from "vitest";
import { demoData } from "../data";
import { changesDemo, demoLanguage, demoUserFor, isDemoUser, needsAccount } from "../identity";

describe("who the examples belong to", () => {
  it("leads only to the two invented people, whatever the cookie says", () => {
    expect(demoUserFor("pt")).toBe("demopt");
    expect(demoUserFor("en")).toBe("demoen");
    for (const forged of [undefined, null, "", "owner", "demopt", "PT", "toString", "__proto__"]) expect(demoUserFor(forged)).toBeNull();
    expect(isDemoUser("owner")).toBe(false);
    expect(demoLanguage("ja")).toBe("en");
  });
  it("asks for an account on every page about one", () => {
    for (const path of ["/settings", "/settings/data", "/service", "/feedback"]) expect(needsAccount(path)).toBe(true);
    for (const path of ["/", "/transactions", "/settingsx"]) expect(needsAccount(path)).toBe(false);
  });
});

describe("a visitor changes nothing", () => {
  it.each([
    'insert into "transactions" ("id") values ($1)',
    'update "accounts" set "balance" = $1 where "id" = $2',
    'UPDATE accounts a SET balance = 1',
    'delete from "users" where "id" = $1',
    'with gone as (delete from "transactions" returning id) select * from gone',
    'insert into "audit_log" ("id") values ($1)',
    'truncate table "accounts"', 'drop table accounts',
    'select 1; delete from accounts',
  ])("refuses %s", statement => expect(changesDemo(statement)).toBe(true));
  it.each([
    'select "id", "updated_at" from "accounts" where "deleted" = false',
    'select "id" from "accounts" where "id" = $1 for update',
    'begin', 'commit', "select set_config('app.user_id', $1, false)",
    'insert into "work_gates" ("key") values ($1) on conflict ("key") do update set "count" = 1',
    'delete from "private_snapshots" where "expires_at" < now()',
  ])("allows %s", statement => expect(changesDemo(statement)).toBe(false));
});

describe("the invented year", () => {
  const days = ["2026-12-23T11:00:00Z", "2026-03-01T00:30:00Z", "2024-02-29T23:30:00Z", "2027-01-31T12:00:00Z", "2026-07-09T09:00:00Z"].map(day => new Date(day));
  const sum = (rows: { amount: string }[]) => Math.round(rows.reduce((total, r) => total + Number(r.amount) * 100, 0));

  it.each(days)("holds together on %s", today => {
    const made = demoData("pt", today);
    const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 23, 59));
    expect(made.transactions.length).toBeGreaterThan(200);
    expect(made.transactions.every(t => t.date <= end)).toBe(true);
    // The year starts from three stated balances and nothing else moves them.
    const openings = [126000, 410000, 8500];
    made.accounts.forEach((account, i) => {
      expect(Math.round(Number(account.balance) * 100)).toBe(openings[i] + sum(made.transactions.filter(t => t.accountId === account.id)));
      expect(Number(account.balance)).toBeGreaterThan(0);
    });
    const byId = new Map(made.transactions.map(t => [t.id, t]));
    for (const pair of made.transfers) expect(Number(byId.get(pair.fromTransactionId)!.amount) + Number(byId.get(pair.toTransactionId)!.amount)).toBe(0);
    // Set aside for goals never exceeds what the account holds.
    expect(sum(made.bucketAllocations)).toBeLessThanOrEqual(Math.round(Number(made.accounts[1].balance) * 100));
    expect(made.subscriptions.every(plan => plan.nextChargeAt > end)).toBe(true);
    expect(made.expectedMoney.every(money => money.expectedAt > end)).toBe(true);
    const ids = Object.values(made).flat().flatMap(r => "id" in r ? [r.id] : []);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("tells both languages the same story and shares no id between them", () => {
    const [pt, en] = [demoData("pt", days[0]), demoData("en", days[0])];
    expect(en.transactions.map(t => t.amount)).toEqual(pt.transactions.map(t => t.amount));
    const ids = new Set(pt.transactions.map(t => t.id));
    expect(en.transactions.some(t => ids.has(t.id))).toBe(false);
  });
  it("is the same all day", () => {
    expect(demoData("en", days[0]).transactions).toEqual(demoData("en", new Date("2026-12-23T18:00:00Z")).transactions);
  });
});
