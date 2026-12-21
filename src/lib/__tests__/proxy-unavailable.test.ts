import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { newSessionValue, SESSION_COOKIE_NAME } from "../auth";

vi.mock("@/actions/session", () => ({ currentUserId: async () => null, hasSession: async () => false }));
vi.mock("@/actions/sessionRevocation", () => ({ sessionsNotBefore: async () => { throw new Error("ECONNREFUSED"); } }));
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.stubEnv("APP_SECRET", "synthetic-secret-for-unavailable");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function open(accept: string, method = "GET") {
  const cookie = `${SESSION_COOKIE_NAME}=${await newSessionValue("tester", new Date())}`;
  return proxy(new NextRequest("http://synthetic.invalid/accounts", { method, headers: { cookie, accept } }));
}

describe("a database that does not answer", () => {
  it("explains itself to someone opening a page, without letting them in", async () => {
    const response = await open("text/html,application/xhtml+xml");
    expect(response.status).toBe(503);
    expect(response.headers.get("x-middleware-rewrite")).toBe("http://synthetic.invalid/unavailable");
    expect(response.headers.get("x-middleware-next")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("still fails for requests the app makes itself, which handle it already", async () => {
    await expect(open("text/x-component")).rejects.toThrow("ECONNREFUSED");
    await expect(open("text/html", "POST")).rejects.toThrow("ECONNREFUSED");
  });
});
