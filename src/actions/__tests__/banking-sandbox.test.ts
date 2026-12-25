import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importSPKI, jwtVerify } from "jose";

/**
 * The provider's test environment, played by a stand-in for `fetch`. The key is
 * generated here and nothing leaves the process.
 */
const isolated = vi.hoisted(() => ({ actor: "owner" as string | null, cookie: "browser-one" as string | null, headers: {} as Record<string, string> }));
vi.mock("@/db/client", () => ({ get db() { throw new Error("The ledger is not read here"); } }));
vi.mock("@/actions/session", () => ({ currentUserId: async (required?: string) => (required !== undefined && isolated.actor !== required ? null : isolated.actor) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(isolated.headers),
  cookies: async () => ({ get: () => (isolated.cookie === null ? undefined : { value: isolated.cookie }) }),
}));
import * as banking from "../banking";
import { ATTEMPT_MS } from "../bankingAttempts";
import { GET } from "@/app/api/banking/callback/route";

const APP = "11111111-2222-4333-8444-555555555555", ORIGIN = "http://localhost:3000";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const folder = mkdtempSync(join(tmpdir(), "bank-key-"));
const keyPath = join(folder, `${APP}.pem`);

type Seen = { method: string; path: string; url: URL; body: Record<string, unknown>; token: string; init: RequestInit };
let seen: Seen[], answers: Record<string, (call: Seen) => unknown>;
const logged: string[] = [];
const reply = (body: unknown, status = 200, headers = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const tx = (reference: string, amount = "10.00") => ({ entry_reference: reference, transaction_amount: { amount, currency: "EUR" }, credit_debit_indicator: "DBIT", status: "BOOK", booking_date: "2026-12-01", value_date: "2026-12-01", remittance_information: [reference] });
const account = (uid: string | null) => ({ uid, account_id: { iban: "PT50000000000000000001234" }, name: "HOLDER NAME", product: "Current", currency: "EUR" });

beforeAll(() => { writeFileSync(keyPath, privateKey, { mode: 0o600 }); });
afterAll(() => { rmSync(folder, { recursive: true }); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers(); });
beforeEach(() => {
  vi.useRealTimers(); vi.unstubAllEnvs(); logged.length = 0; seen = [];
  delete (globalThis as { moneyosBankingQuietUntil?: number }).moneyosBankingQuietUntil;
  for (const key of ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION"]) vi.stubEnv(key, "");
  for (const [key, value] of Object.entries({ BANKING_MODE: "owner", BANKING_PROVIDER: "enable_banking", BANKING_ENV: "sandbox", BANKING_ORIGIN: ORIGIN, ENABLE_BANKING_APP_ID: APP, ENABLE_BANKING_PRIVATE_KEY_PATH: keyPath })) vi.stubEnv(key, value);
  Object.assign(isolated, { actor: "owner", cookie: "browser-one", headers: { host: "localhost:3000" } });
  answers = {
    "GET /application": () => ({ environment: "SANDBOX", active: true, redirect_urls: [`${ORIGIN}/api/banking/callback`] }),
    "GET /aspsps": () => ({ aspsps: [
      { name: "Mock ASPSP", country: "PT", psu_types: ["personal", "business"], maximum_consent_validity: 7_776_000 },
      { name: "Firms only", country: "PT", psu_types: ["business"], maximum_consent_validity: 7_776_000 },
    ] }),
    "POST /auth": () => ({ url: "https://auth.enablebanking.com/ais/start?sessionid=1" }),
    "POST /sessions": () => ({ session_id: "session-1", accounts: [account("uid-1"), account(null)], access: { valid_until: "2026-12-30T00:00:00+00:00" } }),
    "GET /sessions/session-1": () => ({ status: "AUTHORIZED", access: { valid_until: "2026-12-22T10:00:00+00:00" } }),
    "DELETE /sessions/session-1": () => ({ message: "OK" }),
    "GET /accounts/uid-1/balances": () => ({ balances: [{ balance_type: "CLBD", balance_amount: { amount: "50.00", currency: "EUR" } }] }),
    "GET /accounts/uid-1/transactions": () => ({ transactions: [tx("a")], continuation_key: null }),
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const call = { method: init!.method!, path: url.pathname, url, body: init!.body ? JSON.parse(String(init!.body)) : {}, token: new Headers(init!.headers).get("authorization")!.replace("Bearer ", ""), init: init! };
    seen.push(call);
    const answer = await answers[`${call.method} ${call.path}`](call);
    return answer instanceof Response ? answer : reply(answer);
  });
  for (const level of ["log", "warn", "error", "info"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args.join(" ")); });
});

const calls = (name: string) => seen.filter(c => `${c.method} ${c.path}` === name).length;
const back = (query: string) => GET(new Request(`${ORIGIN}/api/banking/callback?${query}`));
async function start() {
  const started = await banking.startBankConsent("PT:Mock ASPSP");
  if (!started.ok) throw new Error(started.reason);
  return { attemptId: started.attemptId, url: started.url, state: String(seen.findLast(c => c.path === "/auth")!.body.state) };
}
async function connect() {
  const { attemptId, state } = await start();
  await back(`state=${state}&code=secret-code`);
  const result = await banking.resumeBankConsent(attemptId);
  if (!result.ok) throw new Error(result.reason);
  return { attemptId, ...result };
}

describe("connecting to the test environment", () => {
  it("goes to the bank and back, reads one account and gives access back", async () => {
    expect(await banking.listBankInstitutions()).toEqual({ ok: true, institutions: [{ id: "PT:Mock ASPSP", name: "Mock ASPSP", country: "PT", scenario: null }] });
    const open = await connect();
    expect(open).toMatchObject({ institution: "Mock ASPSP", validUntil: "2026-12-22T10:00:00.000Z", accounts: [{ name: "Current", ending: "1234", currency: "EUR" }] });
    const read = await banking.readBankAccount(open.attemptId, open.accounts[0].id);
    expect(read).toMatchObject({ ok: true, reading: { totals: { count: 1, debits: "10.00" }, bookedBalance: { amount: "50.00" }, incomplete: [] } });
    expect(await banking.endBankConsent(open.attemptId)).toEqual({ revoked: true });
    expect(calls("DELETE /sessions/session-1")).toBe(1);
    expect(JSON.stringify([open, read])).not.toMatch(/uid-1|session-1|PT50|HOLDER|secret-code/);
  });
  it("asks for reading only, for a day, with a signed short-lived token and no invented visitor", async () => {
    await start();
    const { body, token, init, url } = seen.findLast(c => c.path === "/auth")!;
    expect(url.origin).toBe("https://api.enablebanking.com");
    expect(body).toMatchObject({ access: { balances: true, transactions: true, transactions_extended_history: false }, aspsp: { name: "Mock ASPSP", country: "PT" }, redirect_url: `${ORIGIN}/api/banking/callback`, psu_type: "personal" });
    expect(Date.parse((body.access as { valid_until: string }).valid_until) - Date.now()).toBeLessThanOrEqual(86_400_000);
    const { payload, protectedHeader } = await jwtVerify(token, await importSPKI(publicKey, "RS256"), { issuer: "enablebanking.com", audience: "api.enablebanking.com" });
    expect([protectedHeader.kid, payload.exp! - payload.iat!]).toEqual([APP, 300]);
    expect(init.redirect).toBe("error");
    expect([...new Headers(init.headers).keys()].filter(k => k.startsWith("psu"))).toEqual([]);
  });
  it.each([
    ["a production application", { environment: "PRODUCTION", active: true, redirect_urls: [`${ORIGIN}/api/banking/callback`] }, "setup_environment"],
    ["an inactive one", { environment: "SANDBOX", active: false, redirect_urls: [`${ORIGIN}/api/banking/callback`] }, "setup_application"],
    ["another return address", { environment: "SANDBOX", active: true, redirect_urls: [`${ORIGIN}/other`] }, "setup_redirect"],
  ])("stops at %s before asking for any bank", async (_name, application, reason) => {
    answers["GET /application"] = () => application;
    expect(await banking.listBankInstitutions()).toEqual({ ok: false, reason });
    expect(await banking.startBankConsent("PT:Mock ASPSP")).toEqual({ ok: false, reason });
    expect(seen.every(c => c.path === "/application")).toBe(true);
  });
  it("refuses a key that is missing, inside the project, readable by others or not a key", async () => {
    const open = join(folder, "open.pem"), junk = join(folder, "junk.pem");
    writeFileSync(open, privateKey); chmodSync(open, 0o644); writeFileSync(junk, "not a key", { mode: 0o600 });
    for (const path of [join(folder, "none.pem"), join(process.cwd(), "package.json"), "relative.pem", open, junk]) {
      vi.stubEnv("ENABLE_BANKING_PRIVATE_KEY_PATH", path);
      expect(await banking.listBankInstitutions(), path).toEqual({ ok: false, reason: "setup_key" });
    }
    expect(seen).toEqual([]);
  });
  it("sends nobody to an address the provider does not serve", async () => {
    answers["POST /auth"] = () => ({ url: "https://bank.example/login" });
    expect(await banking.startBankConsent("PT:Mock ASPSP")).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("the return address", () => {
  it("always answers with the same clean redirect", async () => {
    const { state } = await start();
    for (const query of ["", `state=${state}&code=secret-code`, `state=${state}&code=secret-code`, "state=wrong&code=secret-code", "error=access_denied"]) {
      const response = await back(query);
      expect([response.status, response.headers.get("location"), response.headers.get("cache-control"), response.headers.get("referrer-policy")]).toEqual([303, `${ORIGIN}/import/bank/connect`, "no-store", "no-referrer"]);
    }
    expect(calls("POST /sessions")).toBe(1);
    expect(logged.join("\n")).not.toMatch(/secret-code|PRIVATE KEY/);
  });
  it("exchanges the code once for two returns at the same time", async () => {
    const { attemptId, state } = await start();
    await Promise.all([back(`state=${state}&code=c`), back(`state=${state}&code=c`)]);
    expect(calls("POST /sessions")).toBe(1);
    expect(await banking.resumeBankConsent(attemptId)).toMatchObject({ ok: true });
  });
  const strangers: [string, () => void][] = [
    ["nobody signed in", () => { isolated.actor = null; }],
    ["no session cookie", () => { isolated.cookie = null; }],
    ["another person", () => { isolated.actor = "other"; }],
    ["the owner in another browser", () => { isolated.cookie = "browser-two"; }],
    ["an attempt out of time", () => { vi.useFakeTimers({ now: Date.now() + ATTEMPT_MS + 1, toFake: ["Date"] }); }],
  ];
  it.each(strangers)("uses no code for %s", async (_name, arrange) => {
    const { state } = await start();
    arrange();
    expect((await back(`state=${state}&code=c`)).status).toBe(303);
    expect(calls("POST /sessions")).toBe(0);
  });
  it("does not exist at another address, on a hosted copy, or with the invented banks", async () => {
    const { state } = await start();
    const arrangements = [() => { isolated.headers = { host: "money.example" }; }, () => { isolated.headers = { host: "localhost:3000" }; vi.stubEnv("VERCEL", "1"); }, () => { vi.stubEnv("VERCEL", ""); vi.stubEnv("BANKING_PROVIDER", "fixture"); vi.stubEnv("BANKING_ENV", "test"); }];
    for (const arrange of arrangements) { arrange(); expect((await back(`state=${state}&code=c`)).status).toBe(404); }
    expect(calls("POST /sessions")).toBe(0);
  });
  it.each(["error=access_denied&code=c", "", "code=a&code=b", `code=${"x".repeat(5000)}`])("takes %.30j as a refusal", async query => {
    const { attemptId, state } = await start();
    await back(`state=${state}&${query}`);
    expect(calls("POST /sessions")).toBe(0);
    expect(await banking.resumeBankConsent(attemptId)).toEqual({ ok: false, reason: "refused" });
  });
  it("keeps two tabs apart, and a refusal in one leaves the other connected", async () => {
    const open = await connect(), second = await start();
    await back(`state=${second.state}&error=access_denied`);
    expect(await banking.resumeBankConsent(second.attemptId)).toMatchObject({ ok: false });
    expect(await banking.readBankAccount(open.attemptId, open.accounts[0].id)).toMatchObject({ ok: true });
  });
  it("cannot be stood in for by the page's own button", async () => {
    const { attemptId } = await start();
    expect(await banking.completeBankConsent(attemptId, true)).toEqual({ ok: false, reason: "authentication_required" });
    expect(calls("POST /sessions")).toBe(0);
  });
  it("hands access back when it arrives after cancelling", async () => {
    const { attemptId, state } = await start();
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const usual = answers["POST /sessions"];
    answers["POST /sessions"] = async call => { await waiting; return usual(call); };
    const returning = back(`state=${state}&code=c`);
    await vi.waitFor(() => expect(calls("POST /sessions")).toBe(1));
    await banking.endBankConsent(attemptId);
    release(); await returning;
    expect(calls("DELETE /sessions/session-1")).toBe(1);
  });
});

describe("when the provider has trouble", () => {
  it("never repeats an exchange whose answer was lost", async () => {
    for (const lose of [() => { throw new TypeError("network"); }, () => reply("oops", 502), () => reply("<html>")]) {
      answers["POST /sessions"] = lose;
      const before = calls("POST /sessions");
      const { attemptId, state } = await start();
      await back(`state=${state}&code=c`);
      expect(await banking.resumeBankConsent(attemptId)).toEqual({ ok: false, reason: "uncertain" });
      expect(calls("POST /sessions") - before).toBe(1);
    }
  });
  it("gives back an access that is not usable", async () => {
    answers["GET /sessions/session-1"] = () => ({ status: "PENDING", access: {} });
    const { attemptId, state } = await start();
    await back(`state=${state}&code=c`);
    expect(await banking.resumeBankConsent(attemptId)).toEqual({ ok: false, reason: "authentication_required" });
    expect(calls("DELETE /sessions/session-1")).toBe(1);
  });
  it("shows no accounts as none", async () => {
    answers["POST /sessions"] = () => ({ session_id: "session-1", accounts: [], access: {} });
    expect((await connect()).accounts).toEqual([]);
  });
  it("follows every page, and marks a repeated or missing one", async () => {
    const open = await connect();
    const read = async () => { const r = await banking.readBankAccount(open.attemptId, open.accounts[0].id); if (!r.ok) throw new Error(r.reason); return r.reading; };
    const pages = (next: Record<string, unknown>) => { answers["GET /accounts/uid-1/transactions"] = ({ url }) => next[url.searchParams.get("continuation_key") ?? "first"]; };
    pages({ first: { transactions: [tx("a")], continuation_key: "2" }, 2: { transactions: [tx("b")] } });
    expect(await read()).toMatchObject({ totals: { count: 2 }, incomplete: [] });
    pages({ first: { transactions: [tx("a")], continuation_key: "2" }, 2: { transactions: [tx("b")], continuation_key: "2" } });
    expect(await read()).toMatchObject({ incomplete: ["repeated_page"] });
    pages({ first: { transactions: [tx("a")], continuation_key: "2" }, 2: reply("oops", 500) });
    expect(await read()).toMatchObject({ totals: { count: 1 }, incomplete: ["page_failed"] });
  });
  it("shows the shorter period when the bank refuses the longer one", async () => {
    const open = await connect();
    let first = true;
    answers["GET /accounts/uid-1/transactions"] = () => { if (first) { first = false; return reply({ error: "WRONG_TRANSACTIONS_PERIOD" }, 422); } return { transactions: [] }; };
    const result = await banking.readBankAccount(open.attemptId, open.accounts[0].id);
    if (!result.ok) throw new Error(result.reason);
    expect(Date.parse(result.reading.period.to) - Date.parse(result.reading.period.from)).toBe(29 * 86_400_000);
  });
  it("stops asking for as long as it was told to, but still gives access back", async () => {
    const open = await connect();
    answers["GET /accounts/uid-1/balances"] = () => reply({ error: "ASPSP_RATE_LIMIT_EXCEEDED" }, 429, { "Retry-After": "120" });
    expect(await banking.readBankAccount(open.attemptId, open.accounts[0].id)).toEqual({ ok: false, reason: "rate_limited" });
    const asked = seen.length;
    expect(await banking.readBankAccount(open.attemptId, open.accounts[0].id)).toEqual({ ok: false, reason: "rate_limited" });
    expect(seen.length).toBe(asked);
    expect(await banking.endBankConsent(open.attemptId)).toEqual({ revoked: true });
  });
  it("says so when a session ended, and when the bank did not confirm the end", async () => {
    const open = await connect();
    answers["GET /accounts/uid-1/balances"] = () => reply({ error: "EXPIRED_SESSION", message: "PT50000000000000000001234" }, 401);
    expect(await banking.readBankAccount(open.attemptId, open.accounts[0].id)).toEqual({ ok: false, reason: "expired" });
    expect(logged.join("\n")).not.toContain("PT50");
    answers["DELETE /sessions/session-1"] = () => reply("", 503);
    expect(await banking.endBankConsent(open.attemptId)).toEqual({ revoked: false });
    expect(await banking.readBankAccount(open.attemptId, open.accounts[0].id)).toEqual({ ok: false, reason: "authentication_required" });
  });
  it("refuses an answer too large to be one", async () => {
    answers["GET /aspsps"] = () => reply("x".repeat(5 * 1024 * 1024));
    expect(await banking.listBankInstitutions()).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("asking what came of it", () => {
  it("gives the same answer twice", async () => {
    const { attemptId, state } = await start();
    await back(`state=${state}&error=access_denied`);
    for (let i = 0; i < 2; i++) expect(await banking.resumeBankConsent(attemptId)).toEqual({ ok: false, reason: "refused" });
  });
  it("closes an attempt that came back without an answer", async () => {
    const { attemptId, state } = await start();
    expect(await banking.resumeBankConsent(attemptId)).toEqual({ ok: false, reason: "authentication_required" });
    await back(`state=${state}&code=c`);
    expect(calls("POST /sessions")).toBe(0);
  });
});
