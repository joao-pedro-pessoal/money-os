// Internal: one reading of one bank account, for the page and for the opening. Never a Server Action.
import { localDay } from "@/lib/calendar/localDay";
import type { BankingConfig } from "@/lib/banking/config";
import { enableBankingProvider } from "@/lib/banking/enableBanking";
import { fixtureProvider } from "@/lib/banking/fixture";
import { buildStatement, collectPages, type Reading } from "@/lib/banking/reading";
import { BankingProviderError, type BankAccount, type BankingProvider, type ConsentRef, type Institution, type Period } from "@/lib/banking/types";
import { digest, type Statement } from "./bankingImport";
import { enableBankingCall } from "./bankingTransport";

const COUNTRY = "PT";
export const PERIOD_DAYS = 90;
/** Some banks refuse ninety days. */
export const SHORT_PERIOD_DAYS = 30;

/** `known` are the accounts of an authorisation already given. */
export function bankProvider(config: BankingConfig | null, known: BankAccount[] = []): BankingProvider {
  if (config?.provider === "enable_banking") return enableBankingProvider(enableBankingCall(config.applicationId, config.key), config, COUNTRY, known);
  return fixtureProvider(localDay());
}

/** How this app names an account at a bank, the same after every authorisation. Null when the bank gave nothing lasting. */
export const bankAccountDigest = (provider: BankingConfig["provider"], institution: Institution, account: BankAccount) =>
  account.identity === null ? null : digest([provider, institution.ref, account.identity]);

export type FoundReading = { reading: Reading; keys: Record<string, string>; period: Period };

/** Balances and movements for `period`, or for `shorter` when the bank refuses the first. Null when it refuses and there is no shorter one. */
export async function readPeriod(provider: BankingProvider, consent: ConsentRef, account: BankAccount, period: Period, shorter: Period | null): Promise<FoundReading | null> {
  const balances = await provider.balances(consent, account.ref);
  const pages = (asked: Period) => collectPages(cursor => provider.movements(consent, account.ref, asked, cursor));
  const refused = (error: unknown) => { if (!(error instanceof BankingProviderError) || error.reason !== "period") throw error; return null; };
  const first = await pages(period).catch(refused);
  if (first) return { ...buildStatement(account.currency, balances, first), period };
  return shorter && { ...buildStatement(account.currency, balances, await pages(shorter)), period: shorter };
}

/** What an import needs from a reading. `version` is filled in by whoever shows a comparison. */
export function statementFrom(id: string, institution: string, bankAccount: string | null, { name, ending }: Pick<BankAccount, "name" | "ending">, accountId: string | null, { reading, keys, period }: FoundReading): Statement {
  return {
    id, institution, bankAccount, name, ending, accountId, complete: reading.incomplete.length === 0, currency: reading.currency, through: period.to,
    booked: reading.booked, bookedBalance: reading.bookedBalance?.amount ?? null,
    keys: Object.fromEntries(Object.entries(keys).map(([movement, key]) => [movement, digest(key)])), version: "",
  };
}
