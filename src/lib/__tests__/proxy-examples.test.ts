import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { newSessionValue, SESSION_COOKIE_NAME } from "../auth";

vi.mock("@/actions/session", () => ({ currentUserId: async () => null, hasSession: async () => false }));
vi.mock("@/actions/sessionRevocation", () => ({ sessionsNotBefore: async () => null }));
import { proxy } from "@/proxy";

beforeEach(() => { vi.stubEnv("APP_SECRET", "synthetic-secret-for-examples"); vi.stubEnv("NEXT_PUBLIC_PRODUCT_EDITION", "money"); });
afterEach(() => { vi.unstubAllEnvs(); });

const open = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  proxy(new NextRequest(`http://synthetic.invalid${path}`, { method, headers: { accept: "text/html", ...headers } }));
const went = (response: Response) => response.headers.get("x-middleware-rewrite") ?? response.headers.get("location") ?? (response.headers.get("x-middleware-next") ? "through" : response.status);

describe("the site's address, for someone with no account here", () => {
  it("shows what this is at the root and asks to sign in everywhere else", async () => {
    expect(went(await open("/"))).toBe("http://synthetic.invalid/welcome");
    expect(went(await open("/transactions"))).toBe("http://synthetic.invalid/login?next=%2Ftransactions");
  });
  it("goes straight to signing in for the Android app and for a session that ended", async () => {
    expect(went(await open("/", { "user-agent": "Mozilla/5.0 MoneyOSAndroid/9" }))).toContain("/login");
    expect(went(await open("/", { cookie: `${SESSION_COOKIE_NAME}=stale` }))).toContain("/login");
  });
});

describe("someone looking at the examples", () => {
  const cookie = "moneyos_demo=pt";
  it("reads the app's pages and never a page about an account", async () => {
    expect(went(await open("/transactions", { cookie }))).toBe("through");
    expect(went(await open("/settings/data", { cookie }))).toBe("http://synthetic.invalid/needs-account");
  });
  it("gives no invented figure to widgets, alerts or an export", async () => {
    for (const path of ["/api/widget", "/api/alerts", "/api/export"]) expect((await open(path, { cookie })).status).toBe(403);
  });
  it("ends on coming to sign in", async () => {
    expect((await open("/login", { cookie })).headers.get("set-cookie")).toMatch(/moneyos_demo=;/);
    expect((await open("/privacy", { cookie })).headers.get("set-cookie")).toBeNull();
  });
  it("is not opened by a value this site never sets", async () => {
    expect(went(await open("/transactions", { cookie: "moneyos_demo=owner" }))).toContain("/login");
  });
  it("comes back to their own account, untouched, when they have one", async () => {
    const session = `${SESSION_COOKIE_NAME}=${await newSessionValue("tester", new Date())}`;
    expect((await open("/", { cookie: `${session}; ${cookie}` })).headers.get("set-cookie") ?? "").not.toContain(SESSION_COOKIE_NAME);
  });
});
