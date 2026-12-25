// Internal server helper, deliberately not a callable "use server" module.
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE_NAME } from "@/lib/auth";
import { DEMO_COOKIE_NAME, demoUserFor } from "@/lib/demo/identity";

/**
 * Whether this request is looking at the examples and, if so, whether an account
 * waits behind them. `signedIn` only chooses the words of a button: nothing is
 * read or allowed on the strength of it.
 */
export async function demoState(): Promise<{ signedIn: boolean } | null> {
  const jar = await cookies();
  if (demoUserFor(jar.get(DEMO_COOKIE_NAME)?.value) === null) return null;
  return { signedIn: (await readSession(jar.get(SESSION_COOKIE_NAME)?.value ?? null)).valid };
}
