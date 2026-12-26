/**
 * What this app needs from a bank-data provider, in this app's own words.
 *
 * Everything else in `lib/banking`, the actions and the screen read these types
 * and never a provider's. Changing provider means writing one more
 * `BankingProvider`; the checks on what it answers and the comparison with what
 * is already recorded stay as they are.
 *
 * Read only by construction: there is no operation here that moves money.
 */

declare const kind: unique symbol;
type Ref<K extends string> = string & { readonly [kind]: K };

/** Three different identifiers that are all text; mixing them up is a type error. */
export type InstitutionRef = Ref<"institution">;
export type ConsentRef = Ref<"consent">;
/** The bank's own id for an account. Stays on the server: the browser gets a random handle. */
export type BankAccountRef = Ref<"bank-account">;

/** What a simulated institution is there to show. Null for a real one. */
export type FixtureScenario = "normal" | "empty" | "expired" | "interrupted" | "partial";

export interface Institution {
  ref: InstitutionRef;
  name: string;
  country: string;
  scenario: FixtureScenario | null;
}

export interface Consent {
  ref: ConsentRef;
  /** ISO instant until which the bank allows reading. */
  validUntil: string;
}

export interface BankAccount {
  ref: BankAccountRef;
  name: string;
  /** Last characters of the account number. The full number is never asked for. */
  ending: string;
  currency: string;
  /**
   * The provider's word for "the same account as last time": `ref` may change
   * with each consent and this may not. Null when it gave none, and then
   * nothing from the account can be saved, because a repeat would go unseen.
   */
  identity: string | null;
}

/** As a provider answers it: unchecked, amounts still as written. */
export interface RawBalance {
  type: string;
  amount: string;
  currency: string;
  referenceDate: string | null;
}

export interface RawMovement {
  /** The provider's id for the movement; may be missing, shared or change. */
  transactionId: string | null;
  /** The bank's own reference for the entry. */
  entryReference: string | null;
  status: string;
  /** "debit" or "credit". The sign comes from here, never from the description. */
  direction: string;
  /** Unsigned decimal text. */
  amount: string;
  currency: string;
  bookingDate: string | null;
  valueDate: string | null;
  description: string;
}

export interface RawPage {
  movements: RawMovement[];
  /** Where the next page starts, or null at the end. */
  next: string | null;
}

export interface Period { from: string; to: string }

export interface BankingProvider {
  listInstitutions(): Promise<Institution[]>;
  /**
   * Begins an authorisation. The person signs in at the bank, never here: `url`
   * is where, and the answer comes back carrying `state`. A simulated bank has
   * no page of its own, so its `url` is null. `days` is how long reading is
   * wanted for; the bank may give less.
   */
  startConsent(institution: InstitutionRef, state: string, days: number): Promise<{ request: string; url: string | null }>;
  /** Exchanges what the bank sent back, once. */
  completeConsent(request: string, code: string): Promise<Consent>;
  /** Takes up an authorisation given earlier, or says why it no longer stands. */
  resumeConsent(consent: ConsentRef, accounts: BankAccount[]): Promise<Consent>;
  listAccounts(consent: ConsentRef): Promise<BankAccount[]>;
  balances(consent: ConsentRef, account: BankAccountRef): Promise<RawBalance[]>;
  movements(consent: ConsentRef, account: BankAccountRef, period: Period, cursor: string | null): Promise<RawPage>;
  revoke(consent: ConsentRef): Promise<void>;
}

/** The ways a bank says no that a person can do something about. */
export type BankingFailure =
  | "refused" | "expired" | "authentication_required" | "unavailable"
  /** Asked too often; asking again now makes it worse. */
  | "rate_limited"
  /** The bank does not give a period this long. */
  | "period"
  /** The answer to a one-time exchange was lost, so access may exist unseen. */
  | "uncertain"
  /** Something in this copy's own settings, each named so it can be put right. */
  | "setup_key" | "setup_secret" | "setup_application" | "setup_environment" | "setup_production" | "setup_redirect" | "setup_store";

export class BankingProviderError extends Error {
  constructor(public readonly reason: BankingFailure) {
    super(`Banking provider: ${reason}`);
  }
}
