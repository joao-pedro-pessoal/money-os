import { describe, expect, it } from "vitest";
import { bankingConfig, requestAtOrigin } from "../config";

const on = { BANKING_MODE: "owner", BANKING_PROVIDER: "fixture", BANKING_ENV: "test", BANKING_ORIGIN: "http://localhost:3000" };

describe("banks are off unless every setting is exactly right", () => {
  it("is off with nothing set, and on for the one accepted combination", () => {
    expect(bankingConfig({})).toBeNull();
    expect(bankingConfig(on)).toMatchObject({ mode: "owner", origin: "http://localhost:3000" });
  });
  it.each([
    ["BANKING_MODE", ["", "disabled", "enabled", "Owner", "owner ", "true", "1", "all"]],
    ["BANKING_PROVIDER", ["", undefined, "enable_banking", "Fixture"]],
    ["BANKING_ENV", ["", undefined, "sandbox", "restricted", "production"]],
    ["BANKING_ORIGIN", ["", undefined, "localhost:3000", "https://money.example", "http://192.168.1.10:3000", "http://localhost:3000/import", "http://localhost.evil.example", "http://user@localhost:3000", "ftp://localhost"]],
  ] as const)("%s refuses anything else", (key, values) => {
    for (const value of values) expect(bankingConfig({ ...on, [key]: value }), String(value)).toBeNull();
  });
  it.each(["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_PUBLIC_REGISTRATION_BOT_PROTECTION"])("a hosted copy marked by %s stays off whatever else is set", key => {
    expect(bankingConfig({ ...on, [key]: "1" })).toBeNull();
  });
  it("does not depend on the edition or on who may see investments", () => {
    for (const extra of [{ OWNER_FULL_EDITION: "1" }, { APP_EDITION: "full" }, { APP_EDITION: "money" }]) {
      expect(bankingConfig(extra)).toBeNull();
      expect(bankingConfig({ ...on, ...extra })).not.toBeNull();
    }
  });
  it("accepts only requests made at its own address, with no other host forwarded", () => {
    const config = bankingConfig(on)!;
    expect(requestAtOrigin(config, "localhost:3000", null)).toBe(true);
    expect(requestAtOrigin(config, "localhost:3000", "localhost:3000")).toBe(true);
    for (const [host, forwarded] of [[null, null], ["192.168.1.10:3000", null], ["localhost:3001", null], ["127.0.0.1:3000", null], ["money.example", "localhost:3000"], ["localhost:3000", "money.example"]] as const)
      expect(requestAtOrigin(config, host, forwarded)).toBe(false);
  });
  const sandbox = { ...on, BANKING_PROVIDER: "enable_banking", BANKING_ENV: "sandbox", ENABLE_BANKING_APP_ID: "11111111-2222-4333-8444-555555555555", ENABLE_BANKING_PRIVATE_KEY_PATH: "/keys/app.pem" };
  it("knows the provider's test environment, and no way to a real account", () => {
    expect(bankingConfig(sandbox)).toMatchObject({ provider: "enable_banking", environment: "sandbox", keyPath: "/keys/app.pem" });
    for (const env of ["restricted", "production", "PRODUCTION", "test", ""]) expect(bankingConfig({ ...sandbox, BANKING_ENV: env }), env).toBeNull();
    expect(bankingConfig({ ...sandbox, BANKING_PROVIDER: "fixture" })).toBeNull();
  });
  it.each([["ENABLE_BANKING_APP_ID", "my-app"], ["ENABLE_BANKING_APP_ID", ""], ["ENABLE_BANKING_PRIVATE_KEY_PATH", ""], ["VERCEL", "1"], ["BANKING_ORIGIN", "https://money.example"]])("the test environment needs a right %s (%j)", (key, value) => {
    expect(bankingConfig({ ...sandbox, [key]: value })).toBeNull();
  });
});
