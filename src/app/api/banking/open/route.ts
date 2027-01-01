import { settleCharges } from "@/actions/automaticCharges";
import { bankingAllowed, bankingHere } from "@/actions/bankingAccess";
import { readOnOpening } from "@/actions/bankingOpening";
import { invalidate } from "@/actions/importService";
import { keepsConnections } from "@/lib/banking/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Asked by the page when the app is opened (`components/BankOnOpen.tsx`), and for
 * one `connection` when the person presses "Read now" (`components/Banks.tsx`).
 *
 * An address and not a Server Action because a bank can take half a minute:
 * the browser sends actions one at a time, and an expense typed meanwhile would
 * wait for it. That leaves the check on who is calling to be made here.
 */
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const config = await bankingHere();
  if (!keepsConnections(config) || request.headers.get("origin") !== config.origin || !(await bankingAllowed())) return new Response(null, { status: 404, headers });
  const { connection } = await request.json().catch(() => ({})) ?? {};
  const news = await readOnOpening(config, typeof connection === "string" ? connection : undefined);
  // A movement just read can be the charge of a subscription; the reading stands whatever comes of that.
  if (news.some(n => n.created > 0)) await settleCharges(new Date(), false).catch(() => console.error("automatic_charges_failed"));
  if (news.length > 0) invalidate();
  return Response.json(news, { headers });
}
