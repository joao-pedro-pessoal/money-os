import { afterEach, describe, expect, it, vi } from "vitest";

/** One pretend connection per `connect()`, each remembering what it was sent. */
const connections: string[][] = [];

vi.mock("pg", async (original) => {
  const real = await original<typeof import("pg")>();
  class Pool {
    async connect() {
      const sent: string[] = [];
      connections.push(sent);
      return {
        query: async (config: string | { text: string }) => {
          const text = typeof config === "string" ? config : config.text;
          sent.push(text);
          return { rows: text.includes("pg_roles") ? [{ bypass: false }] : [] };
        },
        release: () => {},
      };
    }
  }
  return { ...real, default: { ...real.default, Pool }, Pool };
});

afterEach(() => { connections.length = 0; });

describe("a transaction keeps one connection", () => {
  it("sends begin, the statements and commit down the same one", async () => {
    const { db } = await import("../client");
    const { sql } = await import("drizzle-orm");
    await db.transaction(async (tx) => { await tx.execute(sql`select 'inside'`); });
    const used = connections.filter((sent) => sent.some((text) => /^(begin|commit|select 'inside')/.test(text)));
    expect(used).toHaveLength(1);
    expect(used[0].filter((text) => /^(begin|commit|select 'inside')/.test(text))).toEqual(["begin", "select 'inside'", "commit"]);
  });

  it("does not depend on the class keeping its written name, which a production build drops", async () => {
    // drizzle decides by this name alone, so it has to be set as a value, not only written.
    const source = (await import("node:fs")).readFileSync(new URL("../client.ts", import.meta.url), "utf8");
    const ts = await import("typescript");
    const script = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const minified = script.replace("class ActingPool {", "const ActingPool = (() => class {").replace(/(return pool\.end\(\);\s*\}\s*\})/, "$1)();");
    const body = minified.slice(minified.indexOf("const ActingPool"), minified.indexOf("export const db"));
    const Built = new Function("pool", "roleChecked", `${body}; return ActingPool;`)({}, null) as { name: string };
    expect(Built.name).toContain("Pool");
  });
});
