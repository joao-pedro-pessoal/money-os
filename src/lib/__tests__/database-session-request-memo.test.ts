import { beforeEach, describe, expect, it, vi } from "vitest";

// One server request: React's cache keeps a value for the request, which this
// stands in for (each test gets fresh modules, so a fresh "request").
vi.mock("react", () => ({ cache: <T,>(make: () => T) => { let kept: { value: T } | null = null; return () => (kept ??= { value: make() }).value; } }));

const identity = vi.hoisted(() => ({ notBefore: null as Date | null, configured: "", lookups: 0, fail: false }));
const client = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
vi.mock("pg", () => ({ Pool: class { async connect() { return client; } end() {} } }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: (pool: { connect(): Promise<unknown> }) => ({ acquire: () => pool.connect() }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "synthetic-cookie" }) }) }));
vi.mock("@/lib/auth", async (original) => ({ ...await original<typeof import("@/lib/auth")>(),
  readSession: async () => ({ valid: true, userId: "tester", issuedAt: new Date("2026-11-11T12:00:00Z") }),
}));

beforeEach(() => {
  vi.resetModules();
  identity.notBefore = null; identity.configured = ""; identity.lookups = 0; identity.fail = false;
  client.query.mockReset(); client.release.mockReset();
  client.query.mockImplementation(async (sql: string, values?: unknown[]) => {
    if (sql.includes("rolbypassrls")) return { rows: [{ bypass: false }] };
    if (/from users\b/i.test(sql)) {
      identity.lookups++;
      if (identity.fail) throw new Error("synthetic revocation lookup failure");
      return { rows: [{ notBefore: identity.notBefore }] };
    }
    if (sql.includes("set_config")) identity.configured = String(values?.[0]);
    return { rows: [] };
  });
});

async function acquire() {
  const { db } = await import("@/db/client");
  return (db as unknown as { acquire(): Promise<{ query(sql: string, values?: unknown[]): Promise<unknown> }> }).acquire();
}

describe("the sign-out cutoff is read once per request", () => {
  it("reads it once for many queries in the same request", async () => {
    await acquire(); await acquire(); await acquire();
    expect(identity.configured).toBe("tester");
    expect(identity.lookups).toBe(1);
  });
  it("reads afresh after the request itself writes to users", async () => {
    const connection = await acquire();
    expect(identity.configured).toBe("tester");
    identity.notBefore = new Date("2026-11-11T12:00:01Z");
    await connection.query('update "users" set "sessions_not_before" = $1 where "users"."id" = $2', [identity.notBefore, "tester"]);
    await acquire();
    expect(identity.configured).toBe("");
    expect(identity.lookups).toBe(2);
    await acquire();
    expect(identity.lookups).toBe(3);
  });
  it("treats deleting the account as such a write", async () => {
    const connection = await acquire();
    await connection.query('delete from "users" where "users"."id" = $1', ["tester"]);
    await acquire();
    expect(identity.lookups).toBe(2);
  });
  it("is not fooled by other tables whose names start the same", async () => {
    const connection = await acquire();
    await connection.query('update "users_settings" set "x" = 1');
    await connection.query('select "id" from "users" where "users"."id" = $1', ["tester"]);
    await acquire();
    expect(identity.lookups).toBe(1);
  });
  it("does not keep a failed read", async () => {
    identity.fail = true;
    await expect(acquire()).rejects.toThrow("synthetic revocation lookup failure");
    identity.fail = false;
    await acquire();
    expect(identity.configured).toBe("tester");
    expect(identity.lookups).toBe(2);
  });
});
