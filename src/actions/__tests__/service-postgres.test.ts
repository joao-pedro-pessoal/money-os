import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";

// Real PostgreSQL rules and migrations, in memory, as a role row security applies to.
const isolated = vi.hoisted(() => ({ user: "owner" as string | null, db: null as unknown as PgliteDatabase<typeof schema> }));
vi.mock("@/db/client", () => ({ get db() { return isolated.db; }, asUser: async (_id: string, work: () => Promise<unknown>) => work() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile" }) }));
vi.mock("@/actions/session", () => ({
  hasSession: async () => isolated.user !== null,
  currentUserId: async (only?: string) => (only && isolated.user !== only ? null : isolated.user),
}));
vi.mock("@/actions/workGate", () => ({ WorkLimitedError: class extends Error {}, withWork: (_kind: string, work: () => Promise<unknown>) => work() }));
import { submitFeedback } from "../feedback";
import { recordServiceFailure } from "../serviceEvents";
import { getServiceNotices, getServiceStatus, setServiceNotices } from "../serviceStatus";

let engine: PGlite;
let sequence = 0;
const request = () => `quick-00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
const form = (data: Record<string, string>) => {
  const value = new FormData();
  for (const [key, item] of Object.entries({ requestId: request(), ...data })) value.set(key, item);
  return value;
};
const signIn = async (user: string) => { isolated.user = user; await engine.exec(`SELECT set_config('app.user_id','${user}',false)`); };
const messages = () => isolated.db.select().from(schema.feedbackMessages);

beforeAll(async () => {
  engine = new PGlite();
  isolated.db = drizzle(engine, { schema });
  await migrate(isolated.db, { migrationsFolder: "./drizzle" });
  await engine.exec(`CREATE ROLE service_test NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO service_test;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_test;`);
}, 60_000);
afterAll(async () => { await engine.close(); });
beforeEach(async () => {
  await engine.exec(`RESET ROLE; DELETE FROM users;
    INSERT INTO users(id, email) VALUES ('owner','owner@example.test'), ('rita','rita@example.test'), ('ana','ana@example.test');
    SET ROLE service_test;`);
  await signIn("rita");
});

describe("messages to whoever runs the site", () => {
  it("saves one message however many times the same send arrives", async () => {
    const same = { requestId: request(), topic: "problem", message: "The chart is empty" };
    expect(await submitFeedback(form(same))).toEqual({ saved: true });
    expect(await submitFeedback(form(same))).toEqual({ saved: true });
    expect(await messages()).toHaveLength(1);
  });

  it("keeps the phone's model only when the box is ticked", async () => {
    await submitFeedback(form({ topic: "idea", message: "Without" }));
    await submitFeedback(form({ topic: "idea", message: "With", device: "on" }));
    const saved = new Map((await messages()).map(m => [m.message, m.device]));
    expect(saved.get("Without")).toBeNull();
    expect(saved.get("With")).toContain("Pixel 9");
  });

  it("is refused empty, without saving anything", async () => {
    expect(await submitFeedback(form({ topic: "idea", message: "  " }))).not.toEqual({ saved: true });
    expect(await messages()).toEqual([]);
  });

  it("is never readable by another person, even one who asks for the owner's reading", async () => {
    await submitFeedback(form({ topic: "problem", message: "Rita's words" }));
    await signIn("ana");
    expect(await messages()).toEqual([]);
    const forced = await isolated.db.transaction(async tx => {
      await tx.execute("select set_config('app.reads_feedback','on',true)");
      return tx.select().from(schema.feedbackMessages);
    });
    expect(forced).toEqual([]);
  });

  it("reaches the owner on the status page, and no other reading of the owner's (such as a personal backup)", async () => {
    await submitFeedback(form({ topic: "problem", message: "Rita's words" }));
    await signIn("owner");
    expect(await messages()).toEqual([]);
    expect((await getServiceStatus()).messages).toMatchObject([{ message: "Rita's words", email: "rita@example.test" }]);
    // The permission ended with that reading.
    expect(await messages()).toEqual([]);
  });

  it("cannot be changed or erased by the owner through the reading permission", async () => {
    await submitFeedback(form({ topic: "problem", message: "Rita's words" }));
    await signIn("owner");
    await isolated.db.transaction(async tx => {
      await tx.execute("select set_config('app.reads_feedback','on',true)");
      await tx.delete(schema.feedbackMessages);
    });
    await signIn("rita");
    expect(await messages()).toHaveLength(1);
  });

  it("goes when the account goes", async () => {
    await submitFeedback(form({ topic: "problem", message: "Rita's words" }));
    await engine.exec("RESET ROLE; DELETE FROM users WHERE id='rita'");
    expect(await messages()).toEqual([]);
  });
});

describe("the state of the service", () => {
  it("is the owner's alone", async () => {
    await expect(getServiceStatus()).rejects.toThrow("Not available.");
    await expect(getServiceNotices()).rejects.toThrow("Not available.");
    await expect(setServiceNotices(new FormData())).rejects.toThrow("Not available.");
  });

  it("counts repeated failures of a page and forgets those older than 30 days", async () => {
    await signIn("owner");
    await engine.exec("INSERT INTO service_events(kind,area,hour,last_at) VALUES ('error','/old',now()-interval '31 days',now()-interval '31 days'), ('backup','service',now()-interval '40 days',now()-interval '40 days')");
    await recordServiceFailure("/reports");
    await recordServiceFailure("/reports");
    const status = await getServiceStatus();
    expect(status.failures!).toMatchObject({ total: 2, areas: [{ area: "/reports", count: 2 }] });
    expect(status.backup?.state).toBe("attention");
    expect((await isolated.db.select().from(schema.serviceEvents)).map(e => e.area).sort()).toEqual(["/reports", "service"]);
  });

  it("reads which changes are applied through a login that cannot open that record itself", async () => {
    await signIn("owner");
    await expect(engine.query("select * from drizzle.__drizzle_migrations")).rejects.toThrow(/permission denied/);
    expect((await getServiceStatus()).database).toBe("ok");
    await engine.exec("RESET ROLE; UPDATE drizzle.__drizzle_migrations SET created_at = created_at - 1; SET ROLE service_test");
    try { expect((await getServiceStatus()).database).toBe("attention"); }
    finally { await engine.exec("RESET ROLE; UPDATE drizzle.__drizzle_migrations SET created_at = created_at + 1"); }
  });

  it("respects the notices the owner turned off", async () => {
    await signIn("owner");
    await recordServiceFailure("/reports");
    expect((await getServiceNotices()).failures).toHaveLength(1);
    await setServiceNotices(form({ backup: "on" }));
    expect(await getServiceNotices()).toMatchObject({ failures: [], backup: { state: "unknown" } });
  });
});

describe("a database whose changes were not applied yet", () => {
  it("still opens the owner's page, says so, and reads nothing as fine", async () => {
    await signIn("owner");
    await engine.exec("RESET ROLE; BEGIN; DROP FUNCTION latest_migration(); ALTER TABLE service_events RENAME TO away_a; ALTER TABLE feedback_messages RENAME TO away_b; COMMIT; SET ROLE service_test");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await getServiceStatus()).toMatchObject({ database: "attention", backup: null, failures: null, messages: null });
    } finally {
      log.mockRestore();
      await engine.exec("RESET ROLE; ALTER TABLE away_a RENAME TO service_events; ALTER TABLE away_b RENAME TO feedback_messages");
    }
  });
});
