import { describe, expect, it } from "vitest";
import { isPublicPath } from "../publicPaths";
import { BOTID_CHALLENGE_ROOT } from "../botProtection";
import { LEGAL_PATHS } from "@/lib/legal/paths";

describe("what opens without a session", () => {
  it("lets the privacy notice, the terms and the deletion page through", () => {
    for (const path of Object.values(LEGAL_PATHS)) expect(isPublicPath(path)).toBe(true);
  });

  it("only those exact pages, not anything that starts like them", () => {
    expect(isPublicPath("/privacy-settings")).toBe(false);
    expect(isPublicPath("/terms/anything")).toBe(false);
    expect(isPublicPath("/delete-account/confirm")).toBe(false);
  });

  it("keeps the way in and what an install needs open", () => {
    for (const path of ["/login", "/manifest.webmanifest", "/sw.js", "/offline.html", "/icons/icon-192.png", "/api/sync"]) {
      expect(isPublicPath(path)).toBe(true);
    }
  });

  it("opens only the bank's exact return address, so its code never reaches /login", () => {
    expect(isPublicPath("/api/banking/callback")).toBe(true);
    for (const path of ["/api/banking", "/api/banking/callback/x", "/api/banking/accounts", "/import/bank"]) expect(isPublicPath(path)).toBe(false);
  });

  it("opens only the exact registration endpoint", () => {
    expect(isPublicPath("/api/register")).toBe(true);
    for (const path of ["/api/register/admin", "/api/register-extra", "/api/registers"]) expect(isPublicPath(path)).toBe(false);
  });

  it("lets BotID's check load for someone who has no account yet, and nothing beside it", () => {
    expect(isPublicPath(`${BOTID_CHALLENGE_ROOT}/a-4-a/c.js`)).toBe(true);
    expect(isPublicPath(`${BOTID_CHALLENGE_ROOT}/anything/below`)).toBe(true);
    expect(isPublicPath(`${BOTID_CHALLENGE_ROOT}-extra/c.js`)).toBe(false);
    expect(isPublicPath("/149e9513-01fa-4fb0-aad4-566afd725d1b/other")).toBe(false);
  });

  it("opens what tells a visitor and a search engine about the app", () => {
    for (const path of ["/welcome", "/welcome/share-pt.png", "/invite", "/robots.txt", "/sitemap.xml"]) expect(isPublicPath(path)).toBe(true);
    for (const path of ["/share", "/needs-account", "/invite/code"]) expect(isPublicPath(path)).toBe(false);
  });

  it("keeps every page with a figure on it behind the sign-in", () => {
    for (const path of ["/", "/settings", "/transactions", "/api/widget", "/api/alerts", "/api/report/pdf", "/analytics/report"]) {
      expect(isPublicPath(path)).toBe(false);
    }
  });
});
