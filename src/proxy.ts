import { NextRequest, NextResponse } from "next/server";
import { investmentsFor } from "@/actions/releaseEdition";
import { availablePath } from "@/lib/release/edition";
import { SESSION_COOKIE_NAME, endedBy, newSessionValue, readSession, sessionCookieOptions } from "@/lib/auth";
import { sessionsNotBefore } from "@/actions/sessionRevocation";
import { safeReturnPath } from "@/lib/accounts/returnPath";
import { DEMO_COOKIE_NAME, demoUserFor, needsAccount } from "@/lib/demo/identity";
import { isPublicPath } from "@/lib/accounts/publicPaths";

/** Someone opening an address in the browser, as opposed to the app asking for data. */
const opensPage = (req: NextRequest) => req.method === "GET" && !!req.headers.get("accept")?.includes("text/html");

export async function proxy(req: NextRequest) {
  const requestedAt = new Date();
  const { pathname } = req.nextUrl;
  const demo = demoUserFor(req.cookies.get(DEMO_COOKIE_NAME)?.value);
  if (isPublicPath(pathname) && availablePath(pathname)) {
    const response = NextResponse.next();
    // Coming to sign in ends the examples, so what follows is about a real account.
    if (demo && pathname.startsWith("/login") && opensPage(req)) response.cookies.delete(DEMO_COOKIE_NAME);
    return response;
  }

  if (demo) {
    // The phone's widgets and alerts never show invented figures as someone's own.
    if (pathname.startsWith("/api/") && pathname !== "/api/report/pdf") return new NextResponse(null, { status: 403, headers: { "Cache-Control": "no-store" } });
    if (needsAccount(pathname)) return NextResponse.rewrite(new URL("/needs-account", req.url));
    if (!availablePath(pathname, investmentsFor(demo) ? "full" : "money")) {
      return NextResponse.rewrite(new URL("/not-found", req.url), { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.next();
  }

  const cookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await readSession(cookie ?? null);
  // Whose it is decides which "Log out other devices" can have ended it.
  let ended: boolean;
  try {
    ended = session.valid && endedBy(await sessionsNotBefore(session.userId), session.issuedAt);
  } catch (error) {
    // Never let in unchecked. Only a page being opened gets the explanation;
    // a request made by the app itself keeps failing the way it already handles.
    if (!opensPage(req)) throw error;
    console.error(error);
    return NextResponse.rewrite(new URL("/unavailable", req.url), { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  if (!session.valid || ended) {
    // The site's own address, opened by someone with no account here: what this is.
    // The Android app is past that question and goes straight to signing in.
    if (pathname === "/" && req.method === "GET" && !cookie && !req.headers.get("user-agent")?.includes("MoneyOSAndroid/")) {
      return NextResponse.rewrite(new URL("/welcome", req.url));
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("next", safeReturnPath(req.nextUrl.pathname + req.nextUrl.search));
    return NextResponse.redirect(loginUrl);
  }

  if (!availablePath(pathname, investmentsFor(session.userId) ? "full" : "money")) {
    const headers = { "Cache-Control": "no-store" };
    // Nothing answers at /not-found, so Next draws `app/not-found.tsx` there.
    return opensPage(req) ? NextResponse.rewrite(new URL("/not-found", req.url), { status: 404, headers }) : new NextResponse(null, { status: 404, headers });
  }

  /**
   * A session in use is renewed once a day, so only one left idle for the
   * whole of `SESSION_MAX_AGE_SECONDS` expires. The phone app's widgets store
   * the renewed cookie too (Site.java), so they keep working between visits.
   */
  const response = NextResponse.next();
  if (session.renew) {
    response.cookies.set(SESSION_COOKIE_NAME, await newSessionValue(session.userId, requestedAt), sessionCookieOptions());
  }
  return response;
}

export const config = {
  matcher: ["/((?!api/public|_next/static|_next/image|favicon.ico).*)"],
};
