/**
 * Whether this installation may use banks at all. Pure; reads the values given.
 *
 * Off unless every setting says the one thing it is allowed to say. A typo, a
 * mode from a later delivery or a hosted copy all mean off: bank data is the
 * one feature where "probably meant yes" is the wrong guess.
 */
interface Installation {
  mode: "owner";
  /** The exact origin this private copy is opened at, e.g. http://localhost:3000. */
  origin: string;
}
export type BankingConfig =
  | (Installation & { provider: "fixture"; environment: "test" })
  /**
   * The provider's test environment, and only that one. "restricted", which
   * reads real accounts, is deliberately not a value this version knows.
   */
  | (Installation & { provider: "enable_banking"; environment: "sandbox"; applicationId: string; keyPath: string;
      /** Folder for the sealed authorisations; null when this copy keeps none. */
      storePath: string | null });

/** A copy that can remember an authorisation after it closes. */
export type KeepingConfig = Extract<BankingConfig, { provider: "enable_banking" }> & { storePath: string };
export const keepsConnections = (config: BankingConfig | null): config is KeepingConfig => config?.provider === "enable_banking" && config.storePath !== null;

/** Where a bank sends the person back to. Registered with the provider exactly as this. */
export const BANK_RETURN_PATH = "/api/banking/callback";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

type Env = { [key: string]: string | undefined };

/** A copy running on, or compiled for, a public host. */
function hosted(env: Env): boolean {
  return Boolean(env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL) || env.NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION === "1";
}

function loopbackOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    // Nothing but scheme, host and port: a path or a user name is a mistake.
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== value || !LOOPBACK.has(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function bankingConfig(env: Env): BankingConfig | null {
  if (env.BANKING_MODE !== "owner" || hosted(env)) return null;
  const origin = loopbackOrigin(env.BANKING_ORIGIN);
  if (!origin) return null;
  if (env.BANKING_PROVIDER === "fixture" && env.BANKING_ENV === "test") return { mode: "owner", provider: "fixture", environment: "test", origin };
  if (env.BANKING_PROVIDER !== "enable_banking" || env.BANKING_ENV !== "sandbox") return null;
  const applicationId = env.ENABLE_BANKING_APP_ID ?? "", keyPath = env.ENABLE_BANKING_PRIVATE_KEY_PATH ?? "";
  if (!UUID.test(applicationId) || !keyPath) return null;
  return { mode: "owner", provider: "enable_banking", environment: "sandbox", origin, applicationId, keyPath, storePath: env.BANKING_STORE_PATH || null };
}

/**
 * Whether a request came in at the configured address.
 *
 * `Host` can be written by the caller, so this only ever narrows what the
 * settings above allow; it never stands in for them. A forwarded host that
 * disagrees means a proxy is in front of a copy that should not have one.
 */
export function requestAtOrigin(config: BankingConfig, host: string | null, forwardedHost: string | null): boolean {
  const expected = new URL(config.origin).host;
  return host === expected && (forwardedHost === null || forwardedHost === expected);
}
