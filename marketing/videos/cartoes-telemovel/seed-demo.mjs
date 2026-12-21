/**
 * Fills a new, throwaway local database with a year of money for "Rita", who
 * does not exist. Every name and figure here is invented.
 *
 *   DATABASE_ADMIN_URL=postgresql://...@127.0.0.1:5544/moneyos_demo node seed-demo.mjs
 *
 * It only adds rows. It refuses any database that is not on this computer or
 * whose name does not say it is a demo, and stops if Rita is already there:
 * for new figures, make another empty database.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

// `pg` comes from the app, wherever this is run from (APP_DIR or the current folder).
const pg = createRequire(join(process.env.APP_DIR ?? process.cwd(), "package.json"))("pg");

const url = new URL(process.env.DATABASE_ADMIN_URL ?? "");
if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.includes("demo")) {
  throw new Error("Only a local database with 'demo' in its name.");
}

const USER = "rita";
const db = new pg.Client({ connectionString: url.href });

// The same figures on every run: a fixed-seed generator, not Math.random.
let state = 20261221;
const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
const between = (low, high) => Math.round((low + random() * (high - low)) * 100) / 100;
const pick = (list) => list[Math.floor(random() * list.length)];

const today = new Date();
const at = (monthsAgo, day) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - monthsAgo, day, 12));
const cents = (n) => Math.round(n * 100) / 100;

let next = 0;
const id = (kind) => `rita-${kind}-${++next}`;
async function insert(table, row) {
  const full = { ...row, user_id: USER };
  const keys = Object.keys(full);
  const marks = keys.map((_, i) => `$${i + 1}`).join(",");
  await db.query(`insert into ${table} (${keys.join(",")}) values (${marks})`, Object.values(full));
}

await db.connect();
const existing = await db.query("select 1 from users where id = $1", [USER]);
if (existing.rowCount > 0) throw new Error("Rita is already in this database. Use a new, empty one.");

await db.query("begin");
await db.query("insert into users (id, email) values ($1, 'rita@example.com')", [USER]);
await insert("app_settings", { key: "base_currency", value: "EUR" });
await insert("exchange_rates", { id: id("fx"), base: "EUR", quote: "EUR", rate: 1, source: "synthetic" });

const cat = {};
for (const [name, kind, fixed] of [
  ["Salary", "income", false], ["Freelance", "income", false], ["Interest", "income", false],
  ["Rent", "expense", true], ["Utilities", "expense", true], ["Subscriptions", "expense", true],
  ["Groceries", "expense", false], ["Dining out", "expense", false], ["Transport", "expense", false],
  ["Entertainment", "expense", false], ["Shopping", "expense", false], ["Travel", "expense", false],
]) {
  cat[name] = id("cat");
  await insert("categories", { id: cat[name], name, kind, fixed });
}

const accounts = {
  main: { start: 1260, row: { id: id("acc"), institution: "Northbank", name: "Everyday", account_type: "bank" } },
  savings: { start: 4100, row: { id: id("acc"), institution: "Northbank", name: "Savings", account_type: "bank" } },
  cash: { start: 85, row: { id: id("acc"), institution: "Wallet", name: "Cash", account_type: "cash" } },
};

// --- a year of entries ---
const entries = [];
const add = (date, account, amount, type, category, merchant) => {
  if (date <= today) entries.push({ id: id("tx"), date, account, amount: cents(amount), type, category, merchant });
};
const transfers = [];
for (let m = 11; m >= 0; m--) {
  add(at(m, 1), "main", 2350, "income", "Salary", "Brightline Studio");
  add(at(m, 1), "main", -980, "expense", "Rent", "Rent");
  add(at(m, 2), "main", -40, "expense", "Transport", "Metro monthly pass");
  add(at(m, 4), "main", -between(48, 74), "expense", "Utilities", "Brightwave Energy");
  add(at(m, 6), "main", -29.99, "expense", "Utilities", "Phone plan");
  add(at(m, 7), "main", -29.9, "expense", "Subscriptions", "Pulse Gym");
  add(at(m, 12), "main", -12.99, "expense", "Subscriptions", "StreamBox");
  add(at(m, 15), "main", -10.99, "expense", "Subscriptions", "Tune Music");
  add(at(m, 18), "main", -2.99, "expense", "Subscriptions", "CloudVault");
  for (const day of [3, 8, 13, 17, 20, 26]) {
    add(at(m, day), "main", -between(34, 62), "expense", "Groceries", pick(["Green Basket", "FreshMart", "Corner Grocer"]));
  }
  for (const day of [5, 10, 16, 21, 27]) {
    add(at(m, day), "main", -between(11, 34), "expense", "Dining out", pick(["Olive Bistro", "Sakura Sushi", "The Daily Grind"]));
  }
  add(at(m, 14), "main", -between(16, 38), "expense", "Entertainment", pick(["Odeon Cinema", "Live at the Roxy"]));
  add(at(m, 19), "main", -between(28, 76), "expense", "Shopping", pick(["Urban Threads", "Paper & Co"]));
  if (m % 3 === 0) add(at(m, 11), "main", between(260, 420), "income", "Freelance", "Logo design");
  if (m === 5) add(at(m, 23), "main", -742.6, "expense", "Travel", "Coast holiday");
  if (m === 8) add(at(m, 22), "main", -468, "expense", "Transport", "Car repair");
  add(at(m, 28), "savings", between(9, 14), "income", "Interest", "Savings interest");
  if (at(m, 9) <= today) {
    add(at(m, 9), "main", -500, "transfer", null, "Monthly savings");
    add(at(m, 9), "savings", 500, "transfer", null, "Monthly savings");
    transfers.push(entries.slice(-2).map((e) => e.id));
  }
}
entries.sort((a, b) => a.date - b.date);

const balanceAt = (key, date) =>
  cents(entries.filter((e) => e.account === key && e.date <= date).reduce((sum, e) => sum + e.amount, accounts[key].start));

for (const [key, { row }] of Object.entries(accounts)) {
  await insert("accounts", { ...row, currency: "EUR", balance: balanceAt(key, today), balance_meaning: "cash_only", last_manual_update: today });
}
for (const e of entries) {
  await insert("transactions", {
    id: e.id, date: e.date, amount: e.amount, currency: "EUR", account_id: accounts[e.account].row.id, type: e.type,
    category_id: e.category ? cat[e.category] : null, merchant: e.type === "transfer" ? null : e.merchant,
    description: e.merchant, source: "manual", created_at: e.date,
  });
}
for (const [from, to] of transfers) {
  await insert("transfers", { id: id("trf"), from_transaction_id: from, to_transaction_id: to });
}
// Month-end readings, so the line on the first card is the year and not one week of it.
for (let m = 11; m >= 0; m--) {
  const when = m === 0 ? today : at(m - 1, 0);
  for (const [key, { row }] of Object.entries(accounts)) {
    const balance = balanceAt(key, when);
    await insert("account_snapshots", {
      id: id("snap"), account_id: row.id, timestamp: when, balance, currency: "EUR", base_currency: "EUR", rate: 1, value_in_base: balance,
    });
  }
}

// --- plans ---
for (const [name, limit, category] of [
  ["Groceries", 330, "Groceries"], ["Dining out", 160, "Dining out"], ["Fun", 60, "Entertainment"], ["Shopping", 120, "Shopping"],
]) {
  const budget = id("bud");
  await insert("budgets", { id: budget, name, limit_amount: limit, period: "monthly", anchor_date: at(11, 1) });
  await insert("budget_categories", { budget_id: budget, category_id: cat[category] });
}
for (const [i, [name, target, saved]] of [
  ["Emergency fund", 6000, 4500], ["Japan trip", 3000, 2160], ["New laptop", 1400, 910],
].entries()) {
  const bucket = id("bucket");
  await insert("buckets", { id: bucket, name, target_amount: target, priority: i + 1 });
  await insert("bucket_allocations", { id: id("ba"), account_id: accounts.savings.row.id, bucket_id: bucket, amount: saved });
}
for (const [name, amount, day, category] of [
  ["Pulse Gym", 29.9, 7, "Subscriptions"], ["StreamBox", 12.99, 12, "Subscriptions"], ["Tune Music", 10.99, 15, "Subscriptions"],
  ["CloudVault", 2.99, 18, "Subscriptions"], ["Phone plan", 29.99, 6, "Utilities"],
]) {
  await insert("subscriptions", {
    id: id("sub"), name, amount, currency: "EUR", cadence: "monthly", account_id: accounts.main.row.id,
    category_id: cat[category], next_charge_at: at(0, day) > today ? at(0, day) : at(-1, day),
  });
}
await insert("liabilities", { id: id("li"), name: "Student loan", kind: "student_loan", balance: 1850, currency: "EUR", apr: 2.5, monthly_payment: 75 });

await db.query("commit");
await db.end();
console.log(`Rita: ${entries.length} entries; ${Object.keys(accounts).map((k) => `${k} ${balanceAt(k, today)}`).join(", ")}`);
