// Internal: the only code that talks to Enable Banking. Never a Server Action.
import { createPrivateKey, type KeyObject } from "node:crypto";
import { realpath, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { SignJWT } from "jose";
import type { KeySource } from "@/lib/banking/config";
import type { ApiCall, ApiRequest } from "@/lib/banking/enableBanking";
import { failureFor } from "@/lib/banking/enableBanking";
import { BankingProviderError } from "@/lib/banking/types";

const ORIGIN = "https://api.enablebanking.com";
const TIMEOUT_MS = 25_000;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_KEY_BYTES = 16 * 1024;
const TOKEN_SECONDS = 5 * 60;
const DEFAULT_WAIT_SECONDS = 60;
const MAX_WAIT_SECONDS = 24 * 60 * 60;

/** Reading accounts, and nothing else this key could be used for. */
const ALLOWED = [
  /^GET \/application$/, /^GET \/aspsps$/, /^POST \/auth$/, /^POST \/sessions$/,
  /^(GET|DELETE) \/sessions\/[\w%.-]+$/, /^GET \/accounts\/[\w%.-]+\/(balances|transactions)$/,
];

/**
 * The key is read when used and never kept. A file has to live outside this
 * folder: what is in here gets committed, copied and backed up.
 */
export async function privateKey(source: KeySource): Promise<KeyObject> {
  if ("pem" in source) {
    try {
      // A settings form can turn the line breaks into the two characters "\\n".
      const key = createPrivateKey(source.pem.replace(/\\n/g, "\n").trim());
      if (key.asymmetricKeyType === "rsa") return key;
    } catch { /* said below, without the reason: it can carry the key's text */ }
    throw new BankingProviderError("setup_secret");
  }
  const keyPath = source.path;
  try {
    if (!path.isAbsolute(keyPath)) throw new Error("relative");
    const [file, project] = await Promise.all([realpath(/* turbopackIgnore: true */ keyPath), realpath(/* turbopackIgnore: true */ process.cwd())]);
    const inside = path.relative(project, file);
    if (!inside.startsWith("..") && !path.isAbsolute(inside)) throw new Error("inside");
    const info = await stat(/* turbopackIgnore: true */ file);
    if (!info.isFile() || info.size > MAX_KEY_BYTES) throw new Error("not a key");
    // Windows has no such bits; there the folder's own permissions decide.
    if (process.platform !== "win32" && (info.mode & 0o077) !== 0) throw new Error("readable by others");
    const key = createPrivateKey(await readFile(/* turbopackIgnore: true */ file, "utf8"));
    if (key.asymmetricKeyType !== "rsa") throw new Error("not rsa");
    return key;
  } catch {
    // Why is not logged: the reason can carry the path or the file's text.
    throw new BankingProviderError("setup_key");
  }
}

async function bodyText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error("too large"); }
    chunks.push(value);
  }
}

function waitSeconds(header: string | null): number {
  const seconds = header === null ? NaN : /^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000;
  return Number.isFinite(seconds) ? Math.min(Math.max(seconds, 1), MAX_WAIT_SECONDS) : DEFAULT_WAIT_SECONDS;
}

// About the provider, not about anyone's data: when it may be asked again.
const shared = globalThis as typeof globalThis & { moneyosBankingQuietUntil?: number };

export function enableBankingCall(applicationId: string, source: KeySource): ApiCall {
  return async function call({ method, path: apiPath, query, body }: ApiRequest): Promise<unknown> {
    if (!ALLOWED.some(rule => rule.test(`${method} ${apiPath}`))) throw new Error("Not an allowed bank request.");
    // Giving access back is always worth trying, even while told to wait.
    if (method !== "DELETE" && Date.now() < (shared.moneyosBankingQuietUntil ?? 0)) throw new BankingProviderError("rate_limited");
    const key = await privateKey(source);
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({}).setProtectedHeader({ typ: "JWT", alg: "RS256", kid: applicationId })
      .setIssuer("enablebanking.com").setAudience("api.enablebanking.com").setIssuedAt(now).setExpirationTime(now + TOKEN_SECONDS).sign(key);

    // The person's address and browser are not passed on. Without them a bank
    // counts the reading as one nobody is present for, which DAILY_READINGS obeys.
    const url = new URL(ORIGIN + apiPath);
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);
    let response: Response, text: string;
    try {
      response = await fetch(url, {
        method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      text = await bodyText(response);
    } catch {
      // The one-time exchange is never repeated, so losing its answer is its own case.
      throw new BankingProviderError(method === "POST" && apiPath === "/sessions" ? "uncertain" : "unavailable");
    }

    let answer: unknown = null;
    try { answer = text ? JSON.parse(text) : {}; } catch { /* handled below */ }
    if (!response.ok) {
      const given = answer as { error?: unknown; code?: unknown } | null;
      const code = [given?.error, given?.code].find(c => typeof c === "string" && /^[A-Z_]{1,60}$/.test(c)) as string | undefined;
      const reason = failureFor(response.status, code ?? "", apiPath);
      if (reason === "rate_limited") shared.moneyosBankingQuietUntil = Date.now() + waitSeconds(response.headers.get("retry-after")) * 1000;
      // Status and the provider's own code only; its message can quote an account.
      console.error("banking_request_refused", method, apiPath.split("/")[1], response.status, code ?? "no_code");
      const lost = apiPath === "/sessions" && response.status >= 500;
      throw new BankingProviderError(lost ? "uncertain" : reason);
    }
    if (answer === null) throw new BankingProviderError(apiPath === "/sessions" ? "uncertain" : "unavailable");
    return answer;
  };
}
