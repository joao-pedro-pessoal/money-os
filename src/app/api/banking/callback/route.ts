import { cookies } from "next/headers";
import { bankingAllowed, bankingHere } from "@/actions/bankingAccess";
import { answerAttempt, browserDigest, findAttempt, findReturning } from "@/actions/bankingAttempts";
import { OWNER_USER_ID } from "@/db/schema";
import { SESSION_COOKIE_NAME } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Where a bank sends the owner back.
 *
 * The address carries a one-time code, so whatever happens the answer is the
 * same clean redirect: nothing from the query is echoed, logged or passed on,
 * and it does not say whether the code was used. The page asks for the outcome
 * by the attempt it started, which this address never sees.
 */
export async function GET(request: Request) {
  const config = await bankingHere();
  if (!config || config.provider === "fixture") return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const clean = new Response(null, { status: 303, headers: { Location: `${config.origin}/import/bank/connect`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

  const session = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!session || !(await bankingAllowed())) return clean;
  const query = new URL(request.url).searchParams;
  const one = (name: string) => (query.getAll(name).length === 1 ? query.get(name)! : "");
  const id = await findReturning(one("state"), OWNER_USER_ID, browserDigest(session));
  const attempt = await findAttempt(id, OWNER_USER_ID);
  if (!id || !attempt) return clean;
  const code = one("code");
  await answerAttempt(id, attempt, !query.has("error") && code && code.length <= 4096 ? code : null);
  return clean;
}
