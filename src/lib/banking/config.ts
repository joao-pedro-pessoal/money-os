/**
 * Whether this installation may use banks at all. Pure; reads the values given.
 *
 * Off unless every setting says the one thing it is allowed to say. A typo, a
 * mode from a later delivery or a hosted copy all mean off: bank data is the
 * one feature where "probably meant yes" is the wrong guess.
 */
export interface BankingConfig {
  mode: "owner";
  provider: "fixture";
  environment: "test";
  /** The exact origin this private copy is opened at, e.g. http://localhost:3000. */
  origin: string;
}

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
  if (env.BANKING_PROVIDER !== "fixture" || env.BANKING_ENV !== "test") return null;
  const origin = loopbackOrigin(env.BANKING_ORIGIN);
  return origin ? { mode: "owner", provider: "fixture", environment: "test", origin } : null;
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
