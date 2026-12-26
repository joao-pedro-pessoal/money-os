/**
 * Enable Banking, in this app's words. Pure: `call` is what reaches the network
 * (`actions/bankingTransport.ts`), so everything here runs in a test.
 *
 * Read against https://enablebanking.com/docs/api/reference/ on 21 December 2026.
 * What it says that is easy to get wrong:
 *  - `transaction_id` only fetches one movement's details and may change between
 *    readings. `entry_reference` is the one that identifies a movement.
 *  - `transactions_extended_history` counts as true when left out.
 *  - An OPBD balance opens the *day*, not the period asked for, so it can never
 *    be checked against ninety days of movements and is not "opening" here.
 *  - `uid` belongs to one session. `identification_hash` is the one that says two
 *    sessions are looking at the same account.
 *  - An account without `uid` was authorised but cannot be read.
 */
import { BANK_RETURN_PATH, type BankingConfig } from "./config";
import { BankingProviderError, type BankAccount, type BankAccountRef, type BankingFailure, type BankingProvider, type ConsentRef, type Institution, type InstitutionRef, type RawBalance, type RawMovement } from "./types";

export interface ApiRequest {
  method: "GET" | "POST" | "DELETE";
  path: string;
  query?: Record<string, string>;
  body?: unknown;
}
export type ApiCall = (request: ApiRequest) => Promise<unknown>;

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (value !== null && typeof value === "object" && !Array.isArray(value) ? value as Json : {});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const orNull = (value: unknown): string | null => (value === undefined || value === null || value === "" ? null : String(value));

const unavailable = () => new BankingProviderError("unavailable");

/** What a refusal means, from its status and the provider's own code for it. */
export function failureFor(status: number, code: string, path: string): BankingFailure {
  if (status === 429 || code.includes("RATE_LIMIT")) return "rate_limited";
  if (code === "WRONG_TRANSACTIONS_PERIOD" || code === "PERIOD_INVALID") return "period";
  if (code.includes("EXPIRED")) return "expired";
  if (path === "/application" && (status === 401 || status === 403)) return "setup_application";
  if (status === 401 || status === 403 || /SESSION|AUTHORIZATION/.test(code)) return "authentication_required";
  return "unavailable";
}

/** The bank's page may only be one the provider itself serves, over https. */
export function authorizationUrl(value: unknown): string {
  try {
    const url = new URL(text(value));
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && url.hostname.endsWith(".enablebanking.com")) return url.href;
  } catch { /* not an address */ }
  throw unavailable();
}

/** The first type the bank gave; two under one name are left for the reading to refuse. */
const BALANCE_TYPES = { booked: ["ITBD", "CLBD"], available: ["ITAV", "CLAV"] } as const;

export function balancesFrom(answer: unknown): RawBalance[] {
  const rows = object(answer).balances;
  if (!Array.isArray(rows)) throw unavailable();
  const all = list(rows);
  return Object.entries(BALANCE_TYPES).flatMap(([type, codes]) => {
    const code = codes.find(c => all.some(b => b.balance_type === c));
    return all.filter(b => code !== undefined && b.balance_type === code).map(b => {
      const amount = object(b.balance_amount);
      return { type, amount: text(amount.amount), currency: text(amount.currency), referenceDate: orNull(b.reference_date) };
    });
  });
}

const STATUSES: Record<string, string> = { BOOK: "booked", PDNG: "pending" };
const DIRECTIONS: Record<string, string> = { DBIT: "debit", CRDT: "credit" };

export function movementFrom(row: Json): RawMovement {
  const amount = object(row.transaction_amount);
  const direction = DIRECTIONS[text(row.credit_debit_indicator)] ?? "";
  const remittance = Array.isArray(row.remittance_information) ? row.remittance_information.filter(line => typeof line === "string").join(" ") : "";
  const other = object(direction === "debit" ? row.creditor : row.debtor);
  return {
    transactionId: null,
    entryReference: orNull(row.entry_reference),
    // An unknown status keeps its own name, and the reading sets it aside.
    status: STATUSES[text(row.status)] ?? text(row.status),
    direction,
    amount: text(amount.amount),
    currency: text(amount.currency),
    bookingDate: orNull(row.booking_date),
    valueDate: orNull(row.value_date),
    description: remittance.trim() || text(other.name),
  };
}

function accountFrom(row: Json): BankAccount | null {
  const uid = text(row.uid);
  if (!uid) return null;
  const id = object(row.account_id);
  const number = text(id.iban) || text(object(id.other).identification);
  // `name` is the holder's name, so it is not used as the account's.
  return { ref: uid as BankAccountRef, name: (text(row.product) || text(row.details)).slice(0, 80), ending: number.slice(-4), currency: text(row.currency), identity: orNull(row.identification_hash) };
}

const DAY_SECONDS = 24 * 60 * 60;

/** A session that ran its time is told apart from one that was taken away. */
function requireAuthorised(status: unknown): void {
  if (status === "EXPIRED") throw new BankingProviderError("expired");
  if (status !== "AUTHORIZED") throw new BankingProviderError("authentication_required");
}

/** `known` are the accounts of an authorisation already given, when taking it up in another request. */
export function enableBankingProvider(call: ApiCall, { origin, environment }: Pick<Extract<BankingConfig, { provider: "enable_banking" }>, "origin" | "environment">, country: string, known: BankAccount[] = [], now: () => number = Date.now): BankingProvider {
  const redirectUrl = origin + BANK_RETURN_PATH;
  let checked = false;
  let accounts = known;

  /** Before anything else: this key belongs to an application of the kind this copy is set to, which knows this address. */
  async function checkApplication(): Promise<void> {
    if (checked) return;
    const application = object(await call({ method: "GET", path: "/application" }));
    if (application.environment !== (environment === "sandbox" ? "SANDBOX" : "PRODUCTION")) throw new BankingProviderError(environment === "sandbox" ? "setup_environment" : "setup_production");
    if (application.active !== true) throw new BankingProviderError("setup_application");
    if (!Array.isArray(application.redirect_urls) || !application.redirect_urls.includes(redirectUrl)) throw new BankingProviderError("setup_redirect");
    checked = true;
  }

  async function offered(): Promise<{ institution: Institution; name: string; longest: number }[]> {
    await checkApplication();
    const rows = object(await call({ method: "GET", path: "/aspsps", query: { country, psu_type: "personal", service: "AIS" } })).aspsps;
    if (!Array.isArray(rows)) throw unavailable();
    return list(rows)
      .filter(row => text(row.name) && row.country === country && Array.isArray(row.psu_types) && row.psu_types.includes("personal"))
      .map(row => ({
        institution: { ref: `${country}:${text(row.name)}` as InstitutionRef, name: text(row.name), country, scenario: null },
        name: text(row.name),
        // A bank that names no limit is asked for no more than a day.
        longest: typeof row.maximum_consent_validity === "number" && row.maximum_consent_validity > 0 ? row.maximum_consent_validity : DAY_SECONDS,
      }));
  }

  const account = (ref: BankAccountRef) => {
    if (!accounts.some(a => a.ref === ref)) throw new BankingProviderError("authentication_required");
    return `/accounts/${encodeURIComponent(ref)}`;
  };
  const revoke = async (consent: ConsentRef) => {
    await call({ method: "DELETE", path: `/sessions/${encodeURIComponent(consent)}` });
    accounts = [];
  };

  return {
    async listInstitutions() { return (await offered()).map(o => o.institution); },

    async startConsent(ref, state, days) {
      const chosen = (await offered()).find(o => o.institution.ref === ref);
      if (!chosen) throw unavailable();
      const answer = object(await call({
        method: "POST", path: "/auth",
        body: {
          access: { valid_until: new Date(now() + Math.min(days * DAY_SECONDS, chosen.longest) * 1000).toISOString(), balances: true, transactions: true, transactions_extended_history: false },
          aspsp: { name: chosen.name, country },
          state, redirect_url: redirectUrl, psu_type: "personal",
        },
      }));
      return { request: state, url: authorizationUrl(answer.url) };
    },

    async completeConsent(_request, code) {
      const created = object(await call({ method: "POST", path: "/sessions", body: { code } }));
      const consent = text(created.session_id) as ConsentRef;
      if (!consent) throw new BankingProviderError("uncertain");
      try {
        // The bank may have granted less than was asked; the session says what.
        const session = object(await call({ method: "GET", path: `/sessions/${encodeURIComponent(consent)}` }));
        const validUntil = text(object(session.access).valid_until) || text(object(created.access).valid_until);
        requireAuthorised(session.status);
        if (Number.isNaN(Date.parse(validUntil))) throw unavailable();
        accounts = list(created.accounts).flatMap(row => accountFrom(row) ?? []);
        return { ref: consent, validUntil: new Date(validUntil).toISOString() };
      } catch (error) {
        // Access was given and will not be used: hand it back.
        try { await revoke(consent); } catch { throw new BankingProviderError("uncertain"); }
        throw error;
      }
    },

    async resumeConsent(consent, covered) {
      await checkApplication();
      const session = object(await call({ method: "GET", path: `/sessions/${encodeURIComponent(consent)}` }));
      requireAuthorised(session.status);
      const validUntil = text(object(session.access).valid_until);
      if (Number.isNaN(Date.parse(validUntil))) throw unavailable();
      accounts = covered;
      return { ref: consent, validUntil: new Date(validUntil).toISOString() };
    },

    async listAccounts() { return accounts; },

    async balances(_consent, ref) { return balancesFrom(await call({ method: "GET", path: `${account(ref)}/balances` })); },

    async movements(_consent, ref, period, cursor) {
      const answer = object(await call({
        method: "GET", path: `${account(ref)}/transactions`,
        query: { date_from: period.from, date_to: period.to, ...(cursor === null ? {} : { continuation_key: cursor }) },
      }));
      if (!Array.isArray(answer.transactions)) throw unavailable();
      return { movements: list(answer.transactions).map(movementFrom), next: orNull(answer.continuation_key) };
    },

    revoke,
  };
}
