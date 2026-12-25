// Internal authorization helper; deliberately not a callable "use server" module.
import { headers } from "next/headers";
import { OWNER_USER_ID } from "@/db/schema";
import { actingAs } from "@/db/acting";
import { bankingConfig, requestAtOrigin, type BankingConfig } from "@/lib/banking/config";
import { currentUserId } from "./session";

/** Says the same to everyone refused: not whether banks are off, or for whom. */
export class BankingUnavailableError extends Error {
  constructor() { super("Bank connections are not available."); }
}

/**
 * Bank access: this installation is a private one that turned it on, the
 * request came in at its own address, and the signed session is the owner's.
 *
 * Separate from the product edition on purpose: seeing investments has never
 * meant being allowed to read a bank. Work done "as" somebody (the scheduler,
 * scripts) is refused even for the owner, because nobody is there to ask.
 */
export async function bankingAllowed(): Promise<boolean> {
  const config = await bankingHere();
  return config !== null && (await currentUserId(OWNER_USER_ID)) === OWNER_USER_ID;
}

/** The installation's half of the question: turned on, and asked at its own address. */
export async function bankingHere(): Promise<BankingConfig | null> {
  const config = bankingConfig(process.env);
  if (!config || actingAs() !== undefined) return null;
  const requestHeaders = await headers();
  if (!requestAtOrigin(config, requestHeaders.get("host"), requestHeaders.get("x-forwarded-host"))) return null;
  return config;
}

export async function requireBanking(): Promise<string> {
  if (!(await bankingAllowed())) throw new BankingUnavailableError();
  return OWNER_USER_ID;
}
