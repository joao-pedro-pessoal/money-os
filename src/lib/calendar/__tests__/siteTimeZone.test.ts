import { describe, expect, it } from "vitest";
import { siteTimeZone } from "../siteTimeZone";

describe("the zone the site counts days in", () => {
  it("is Portugal on Vercel, whose machines run in UTC", () => {
    expect(siteTimeZone({ VERCEL: "1" })).toBe("Europe/Lisbon");
  });
  it("is left alone on a home computer, which is already in the person's zone", () => {
    expect(siteTimeZone({})).toBeNull();
  });
  it("can be chosen, and a name nobody knows is not obeyed", () => {
    expect(siteTimeZone({ APP_TIME_ZONE: "America/Sao_Paulo", VERCEL: "1" })).toBe("America/Sao_Paulo");
    expect(siteTimeZone({ APP_TIME_ZONE: "Lisboa" })).toBeNull();
    expect(siteTimeZone({ APP_TIME_ZONE: "Lisboa", VERCEL: "1" })).toBe("Europe/Lisbon");
  });
});
