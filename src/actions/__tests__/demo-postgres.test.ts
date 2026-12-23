import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import * as schema from "@/db/schema";

// Real migrations and row-level security in memory; `asUser` sets the same
// variable the real client does.
const isolated = vi.hoisted(() => ({ db: null as unknown as PgliteDatabase<typeof schema>, language: "pt", cookies: new Map<string, unknown>() }));
const setUser = (id: string) => isolated.db.execute(sql`select set_config('app.user_id', ${id}, false)`);
vi.mock("@/db/client", () => ({
  get db() { return isolated.db; },
  asUser: async (id: string, work: () => Promise<unknown>) => { await setUser(id); return work(); },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: (name: string, value: string, options: unknown) => isolated.cookies.set(name, { value, options }), delete: (name: string) => isolated.cookies.delete(name) }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`to ${to}`); } }));
vi.mock("../language", () => ({ currentLanguage: async () => isolated.language }));
import { ensureDemoData } from "../demoData";
import { leaveDemo, startDemo } from "../demo";

let engine: PGlite;
const count = async (table: string) => Number((await engine.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0].n);

beforeAll(async () => {
  engine = new PGlite();
  isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  await engine.exec(`CREATE ROLE demo_test NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO demo_test;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO demo_test;
    INSERT INTO users(id) VALUES ('real-person') ON CONFLICT DO NOTHING;
    SELECT set_config('app.user_id','real-person',false);
    INSERT INTO accounts(id,name,institution,account_type,balance,currency) VALUES ('real','Mine','Bank','bank','10','EUR');
    SET ROLE demo_test;`);
}, 60_000);
afterAll(() => engine.close());

describe("building the examples", () => {
  const day = new Date("2026-12-23T11:00:00Z");
  it("writes them once a day, and replaces them the next without leaving the old", async () => {
    await ensureDemoData("pt", day);
    const first = await count("transactions");
    expect(first).toBeGreaterThan(200);
    await ensureDemoData("pt", day);
    expect(await count("transactions")).toBe(first);
    await ensureDemoData("pt", new Date("2027-01-01T11:00:00Z"));
    expect(await count("accounts")).toBe(3);
    expect((await engine.query<{ d: string }>("select max(date)::date::text as d from transactions")).rows[0].d).toBe("2027-01-01");
  });
  it("touches nobody else, and nobody else sees them", async () => {
    await ensureDemoData("en", day);
    await setUser("real-person");
    expect((await engine.query("select id from accounts")).rows).toEqual([{ id: "real" }]);
    expect(await count("transactions")).toBe(0);
  });
});

describe("opening and leaving", () => {
  it("gives a cookie with no date that scripts cannot read, and takes it back", async () => {
    await expect(startDemo()).rejects.toThrow("to /");
    const { value, options } = isolated.cookies.get("moneyos_demo") as { value: string; options: Record<string, unknown> };
    expect(value).toBe("pt");
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    expect(options).not.toHaveProperty("maxAge");
    expect(options).not.toHaveProperty("expires");
    expect([...isolated.cookies.keys()]).toEqual(["moneyos_demo"]);
    await expect(leaveDemo()).rejects.toThrow("to /");
    expect(isolated.cookies.size).toBe(0);
  });
});
