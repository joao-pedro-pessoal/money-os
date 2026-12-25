import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Money that has not arrived is in no total.
 *
 * The whole value of "Coming in" is saying *1 240 EUR is on its way* beside
 * what you have rather than inside it. A total that includes money you cannot
 * spend is worse than no total, because it gets acted on — and it would be an
 * easy mistake to make, since the rows look exactly like income.
 *
 * A comment saying so is not enough. This fails if the table is read anywhere
 * that computes a balance, a net worth, or a spending or income figure.
 *
 * Same shape of guard as `budgets`, which moves no money, and `subscriptions`,
 * which forecasts charges without counting them — both of which state the rule
 * in prose and neither of which has a test holding them to it.
 */

const SRC = join(process.cwd(), "src");

/** Its feature and lossless backup; neither backup path computes totals. */
const OWNERS = [
  join("src", "actions", "expected.ts"),
  join("src", "lib", "accounting", "expected.ts"),
  // Expects money again when the income it became is deleted; adds nothing up.
  join("src", "actions", "movementOrigin.ts"),
  join("src", "app", "(app)", "expected", "page.tsx"),
  join("src", "db", "schema.ts"),
  join("src", "actions", "export.ts"),
  join("src", "actions", "backupTables.ts"),
  join("src", "lib", "backup", "index.ts"),
  // The examples only write it, for a person who does not exist.
  join("src", "actions", "demoData.ts"),
  join("src", "lib", "demo", "data.ts"),
];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry) && !path.includes("__tests__")) out.push(path);
  }
  return out;
}

describe("expected money reaches no total", () => {
  it("is read only by its feature and the personal backup", () => {
    const offenders: string[] = [];

    for (const file of sourceFiles(SRC)) {
      const relative = file.replace(process.cwd() + "\\", "").replace(process.cwd() + "/", "");
      if (OWNERS.some((owner) => relative === owner)) continue;

      const source = readFileSync(file, "utf8");
      // Movements may write a forecast or update an arrival's linked account.
      // Every other reference, including a read in that file, still fails.
      const checked = relative === join("src", "actions", "transactions.ts")
        ? source.replace(/import\s*\{[^}]*\}\s+from "@\/db\/schema";/, imports => imports.replace(/\bexpected(Money|Arrivals)\b/g, ""))
          .replace(/\.insert\(expectedMoney\)\.values\(/, ".insertForecast(")
          .replace(".update(expectedArrivals).set({ accountId }).where(inArray(expectedArrivals.transactionId, movedIds))", ".updateArrivalAccount()")
          .replace(".update(expectedArrivals).set({ accountId: target }).where(eq(expectedArrivals.transactionId, id))", ".updateArrivalAccount()")
        // Undoing a bank import asks whether an entry is some arrival's, to keep it.
        // It reads the entry's id and nothing about the money expected.
        : relative === join("src", "actions", "bankingImport.ts")
          ? source.replace("expectedArrivals, imports,", "imports,").replace("expectedArrivals.transactionId, transactions.cashbackForId]", "transactions.cashbackForId]")
          : source;
      if (/\bexpected(Money|Arrivals)\b/.test(checked)) {
        offenders.push(relative);
      }
    }

    expect(
      offenders,
      "expected_money is being read outside its own feature — if that is a total, it is counting money that has not arrived"
    ).toEqual([]);
  });

  /**
   * The arbiters by name. If one of them ever imports the feature's action,
   * the rule is gone whatever the table check above says.
   */
  it("is imported by no arbiter of a real figure", () => {
    const arbiters = [
      join(SRC, "actions", "networth.ts"),
      join(SRC, "actions", "accounts.ts"),
      join(SRC, "actions", "dashboard.ts"),
      join(SRC, "actions", "spending.ts"),
      join(SRC, "lib", "accounting", "networth.ts"),
      join(SRC, "lib", "accounting", "unallocated.ts"),
    ];

    for (const file of arbiters) {
      const source = readFileSync(file, "utf8");
      expect(source, `${file} reads expected money`).not.toMatch(/expectedMoney|actions\/expected/);
    }
  });
});
