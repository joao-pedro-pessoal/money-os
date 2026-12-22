/**
 * An invented bank that answers through the same operations a real one will.
 *
 * No network, no keys, nobody's data. Each institution exists to show one
 * situation, because the unhappy ones are what a real bank will not produce on
 * request. One instance per attempt: it remembers what that attempt did.
 */
import { BankingProviderError, type BankAccount, type BankAccountRef, type BankingProvider, type Consent, type ConsentRef, type FixtureScenario, type Institution, type InstitutionRef, type RawBalance, type RawMovement } from "./types";

const NAMES: [FixtureScenario, string][] = [
  ["normal", "Banco Exemplo"],
  ["empty", "Banco Exemplo Dois"],
  ["interrupted", "Banco Exemplo Três"],
  ["expired", "Banco Exemplo Quatro"],
  ["partial", "Banco Exemplo Cinco"],
];
export const FIXTURE_INSTITUTIONS: Institution[] = NAMES.map(([scenario, name]) => ({
  ref: `fixture-${scenario}` as InstitutionRef, name, country: "PT", scenario,
}));

/** What the pretend bank page sends back when the person says yes. */
export const FIXTURE_APPROVAL = "fixture-approved";
const CONSENT_DAYS = 90;

const ACCOUNTS: BankAccount[] = [
  { ref: "fixture-uid-current" as BankAccountRef, name: "Conta à ordem", ending: "0001", currency: "EUR", identity: "fixture-current" },
  { ref: "fixture-uid-overdrawn" as BankAccountRef, name: "Conta a descoberto", ending: "0002", currency: "EUR", identity: "fixture-overdrawn" },
  { ref: "fixture-uid-dollars" as BankAccountRef, name: "Conta em dólares", ending: "0003", currency: "USD", identity: "fixture-dollars" },
];

function dayBefore(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function statement(account: BankAccountRef, today: string): { balances: RawBalance[]; movements: RawMovement[] } {
  const at = (days: number) => dayBefore(today, days);
  const row = (id: string, status: string, direction: string, amount: string, currency: string, day: string | null, description: string): RawMovement =>
    ({ transactionId: id, entryReference: `entry-${id}`, status, direction, amount, currency, bookingDate: day, valueDate: day, description });
  const balance = (type: string, amount: string, currency: string, day: string): RawBalance => ({ type, amount, currency, referenceDate: day });

  if (account === "fixture-uid-overdrawn") return {
    balances: [balance("booked", "-45.20", "EUR", today)],
    movements: [row("o1", "booked", "debit", "45.20", "EUR", at(2), "SEGURO FICTÍCIO")],
  };
  // Dollars, no booked balance and one row in another currency: the figures a
  // screen is tempted to fill in or add together.
  if (account === "fixture-uid-dollars") return {
    balances: [],
    movements: [
      row("d1", "booked", "debit", "20.00", "USD", at(4), "SUBSCRIÇÃO FICTÍCIA"),
      row("d2", "booked", "debit", "8.00", "EUR", at(3), "COMISSÃO FICTÍCIA"),
    ],
  };
  // The worked example in docs/OPEN_BANKING_CLAUDE_CODE.md, section 3.
  return {
    balances: [balance("opening", "1000.00", "EUR", at(10)), balance("booked", "1075.00", "EUR", today), balance("available", "1045.00", "EUR", today)],
    movements: [
      row("c4", "pending", "debit", "30.00", "EUR", null, "RESERVA HOTEL FICTÍCIO"),
      row("c3", "booked", "credit", "100.00", "EUR", at(2), "TRANSFERÊNCIA RECEBIDA FICTÍCIA"),
      row("c2", "booked", "debit", "12.50", "EUR", at(5), "SUPERMERCADO FICTÍCIO"),
      row("c1", "booked", "debit", "12.50", "EUR", at(5), "SUPERMERCADO FICTÍCIO"),
    ],
  };
}

export function fixtureProvider(today: string): BankingProvider {
  let scenario: FixtureScenario | null = null;
  let request: string | null = null;
  let consent: ConsentRef | null = null;
  let readings = 0;

  const allowed = (ref: ConsentRef) => {
    if (consent === null || ref !== consent) throw new BankingProviderError("authentication_required");
    if (scenario === "expired") throw new BankingProviderError("expired");
  };
  const known = (ref: BankAccountRef) => {
    if (!ACCOUNTS.some(a => a.ref === ref)) throw new BankingProviderError("unavailable");
  };

  return {
    async listInstitutions() { return FIXTURE_INSTITUTIONS; },
    async startConsent(ref) {
      const institution = FIXTURE_INSTITUTIONS.find(i => i.ref === ref);
      if (!institution) throw new BankingProviderError("unavailable");
      scenario = institution.scenario;
      request = `fixture-request-${ref}`;
      return { request, url: null };
    },
    async completeConsent(given, code): Promise<Consent> {
      const expected = request;
      request = null; // One exchange, whatever comes of it.
      if (expected === null || given !== expected) throw new BankingProviderError("authentication_required");
      if (code !== FIXTURE_APPROVAL) throw new BankingProviderError("refused");
      consent = `fixture-consent-${scenario}` as ConsentRef;
      return { ref: consent, validUntil: `${dayBefore(today, -CONSENT_DAYS)}T00:00:00.000Z` };
    },
    // Nothing about an invented bank is kept, so there is never one to take up.
    async resumeConsent() { throw new BankingProviderError("authentication_required"); },
    async listAccounts(ref) {
      if (consent === null || ref !== consent) throw new BankingProviderError("authentication_required");
      return scenario === "empty" ? [] : ACCOUNTS;
    },
    async balances(ref, account) {
      allowed(ref); known(account);
      readings++;
      if (scenario === "interrupted" && readings > 1) throw new BankingProviderError("unavailable");
      return statement(account, today).balances;
    },
    async movements(ref, account, period, cursor) {
      allowed(ref); known(account);
      const all = statement(account, today).movements.filter(m => m.bookingDate === null || (m.bookingDate >= period.from && m.bookingDate <= period.to));
      if (cursor === null) return all.length > 2 ? { movements: all.slice(0, 2), next: "page-2" } : { movements: all, next: null };
      if (scenario === "partial") throw new BankingProviderError("unavailable");
      return { movements: all.slice(2), next: null };
    },
    async revoke(ref) { if (ref === consent) consent = null; },
  };
}
