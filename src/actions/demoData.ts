// Internal server helper, deliberately not a callable "use server" module.
import { and, eq, sql } from "drizzle-orm";
import { asUser, db } from "@/db/client";
import {
  accounts, accountSnapshots, appSettings, bucketAllocations, buckets, budgetCategories, budgets, categories,
  exchangeRates, expectedMoney, liabilities, subscriptions, transactions, transfers, users,
} from "@/db/schema";
import { localDay } from "@/lib/calendar/localDay";
import { demoData } from "@/lib/demo/data";
import { DEMO_USERS, type DemoLanguage } from "@/lib/demo/identity";

const BUILT_ON = "demo_built_on";

/**
 * The examples, rebuilt by the first visitor of each day so that they always
 * end today. Everything the invented person had goes with their row, and one
 * transaction puts the new rows in, so anyone already looking never sees half.
 */
export async function ensureDemoData(language: DemoLanguage, today = new Date()): Promise<void> {
  const userId = DEMO_USERS[language];
  const day = localDay(today);
  await asUser(userId, () => db.transaction(async tx => {
    // One builder at a time; the rest wait here and find it done.
    await tx.execute(sql`select pg_advisory_xact_lock(1297040207, ${language === "pt" ? 21 : 22})`);
    const [built] = await tx.select({ day: appSettings.value }).from(appSettings).where(and(eq(appSettings.key, BUILT_ON), eq(appSettings.value, day)));
    if (built) return;
    const made = demoData(language, today);
    await tx.delete(users).where(eq(users.id, userId));
    await tx.insert(users).values({ id: userId });
    await tx.insert(appSettings).values([{ key: "base_currency", value: "EUR" }, { key: BUILT_ON, value: day }]);
    await tx.insert(exchangeRates).values({ base: "EUR", quote: "EUR", rate: "1", source: "examples" });
    await tx.insert(categories).values(made.categories);
    await tx.insert(accounts).values(made.accounts);
    await tx.insert(transactions).values(made.transactions);
    await tx.insert(transfers).values(made.transfers);
    await tx.insert(accountSnapshots).values(made.snapshots);
    await tx.insert(budgets).values(made.budgets);
    await tx.insert(budgetCategories).values(made.budgetCategories);
    await tx.insert(buckets).values(made.buckets);
    await tx.insert(bucketAllocations).values(made.bucketAllocations);
    await tx.insert(subscriptions).values(made.subscriptions);
    await tx.insert(expectedMoney).values(made.expectedMoney);
    await tx.insert(liabilities).values(made.liabilities);
  }));
}
