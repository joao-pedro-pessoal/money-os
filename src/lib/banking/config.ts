/**
 * Whether this installation may use banks at all. Pure; reads the values given.
 *
 * Off unless every setting says the one thing it is allowed to say. A typo or a
 * test bank on a hosted copy mean off: bank data is the one feature where
 * "probably meant yes" is the wrong guess.
 */
interface Installation {
  mode: "owner";
  /** The exact origin this copy is opened at, e.g. http://localhost:3000. */
  origin: string;
}
/** Where the provider's key is: a file on this computer, or the hosted copy's own secret settings. */
export type KeySource = { path: string } | { pem: string };
/** Where sealed authorisations go: a folder on this computer, or the database, which a hosted copy has instead of a disk. */
export type SealedStore = { folder: string } | "database";

export type BankingConfig =
  | (Installation & { provider: "fixture"; environment: "test" })
  /**
   * "sandbox" is the provider's test environment, only ever on this computer.
   * "restricted" reads real accounts: the ones the owner linked to their own
   * application at the provider, which gives out no others. "production",
   * other people's accounts, is deliberately not a value this version knows.
   */
  | (Installation & { provider: "enable_banking"; environment: "sandbox" | "restricted"; applicationId: string; key: KeySource;
      /** Null when this copy keeps none. */
      store: SealedStore | null });

/** A copy that can remember an authorisation after it closes. */
export type KeepingConfig = Extract<BankingConfig, { provider: "enable_banking" }> & { store: SealedStore };
export const keepsConnections = (config: BankingConfig | null): config is KeepingConfig => config?.provider === "enable_banking" && config.store !== null;

/** Where a bank sends the person back to. Registered with the provider exactly as this. */
export const BANK_RETURN_PATH = "/api/banking/callback";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

type Env = { [key: string]: string | undefined };

/** A copy running on, or compiled for, a public host. */
function hosted(env: Env): boolean {
  return Boolean(env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL) || env.NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION === "1";
}

function originFrom(value: string | undefined): { origin: string; loopback: boolean } | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    // Nothing but scheme, host and port: a path or a user name is a mistake.
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== value) return null;
    return { origin: url.origin, loopback: LOOPBACK.has(url.hostname) };
  } catch {
    return null;
  }
}

export function bankingConfig(env: Env): BankingConfig | null {
  if (env.BANKING_MODE !== "owner") return null;
  const address = originFrom(env.BANKING_ORIGIN);
  if (!address) return null;
  const { origin, loopback } = address, applicationId = env.ENABLE_BANKING_APP_ID ?? "";
  if (env.BANKING_PROVIDER === "enable_banking" && env.BANKING_ENV === "restricted") {
    const pem = env.ENABLE_BANKING_PRIVATE_KEY ?? "";
    // A bank's answer may only come back over https, to an address on the web.
    if (loopback || !origin.startsWith("https:") || !UUID.test(applicationId) || !pem.trim()) return null;
    return { mode: "owner", provider: "enable_banking", environment: "restricted", origin, applicationId, key: { pem }, store: "database" };
  }
  // Everything below is a test bank, and those stay on this computer.
  if (!loopback || hosted(env)) return null;
  if (env.BANKING_PROVIDER === "fixture" && env.BANKING_ENV === "test") return { mode: "owner", provider: "fixture", environment: "test", origin };
  if (env.BANKING_PROVIDER !== "enable_banking" || env.BANKING_ENV !== "sandbox") return null;
  const keyPath = env.ENABLE_BANKING_PRIVATE_KEY_PATH ?? "";
  if (!UUID.test(applicationId) || !keyPath) return null;
  return { mode: "owner", provider: "enable_banking", environment: "sandbox", origin, applicationId, key: { path: keyPath }, store: env.BANKING_STORE_PATH ? { folder: env.BANKING_STORE_PATH } : null };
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
