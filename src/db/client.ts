import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient, type QueryConfig } from "pg";
import * as schema from "./schema";
import { endedBy, readSession, SESSION_COOKIE_NAME } from "@/lib/auth";
import { actingAs } from "./acting";
import { changesDemo, DEMO_COOKIE_NAME, DemoReadOnlyError, demoUserFor } from "@/lib/demo/identity";
import { cache } from "react";

export { asUser } from "./acting";

/**
 * The database, always as the person using it.
 *
 * Every table of someone's money is limited by Postgres itself to the rows
 * whose `user_id` is the connection's `app.user_id` (row-level security, in
 * the migrations). This pool sets that on every connection it hands out: to
 * whoever `asUser` names, or else to whoever the request's session cookie
 * says is signed in, or else to nobody — and nobody sees nothing and can write
 * nothing. So the 400-odd queries in this app need no filter of their own, and
 * one that forgets one still cannot reach another person's rows.
 *
 * Two conditions make that true, and both are checked before the first query:
 *
 *  - The login in DATABASE_URL must not bypass row-level security. The
 *    database's owner does (on Neon, `neondb_owner` has BYPASSRLS), so the app
 *    connects as a login of its own, made by `npm run db:app-role`.
 *    Migrations and scripts that need the owner use DATABASE_ADMIN_URL.
 *  - The connection must be a real one, not a transaction pooler's (a
 *    `-pooler` host on Neon): a setting made on a pooled connection may be
 *    another request's by the next query.
 */

/**
 * What this request has read of each person's sign-out cutoff. A page sends a
 * hundred queries or more, and each one used to read it again first, doubling
 * the trips to the database. React keeps this for one server render or action
 * and never across requests, so a sign-out from another device still counts
 * from the next request on, as for `currentUserId`. Outside a request (scripts,
 * tests) `cache` keeps nothing and every query reads afresh, as before.
 *
 * A request that writes to `users` itself (recovery, a new password, signing
 * out other devices, deleting the account) stops using it for the rest of that
 * request, so nothing it changed is answered from before the change.
 */
type Cutoff = { found: boolean; notBefore: Date | null };
const cutoffsThisRequest = cache(() => ({ reads: new Map<string, Promise<Cutoff>>(), off: false }));
const USERS_WRITE = /^\s*(update|delete\s+from|insert\s+into)\s+"?users"?[\s(]/i;

function readCutoff(client: PoolClient, userId: string): Promise<Cutoff> {
  const memo = cutoffsThisRequest();
  const kept = memo.off ? undefined : memo.reads.get(userId);
  if (kept) return kept;
  // Use this raw connection, not db/currentUserId: those would acquire another
  // connection and recurse. users is intentionally accessible before sign-in.
  const read = client.query<{ notBefore: Date | null }>(
    'select sessions_not_before as "notBefore" from users where id = $1',
    [userId]
  ).then(({ rows }) => ({ found: rows.length > 0, notBefore: rows[0]?.notBefore ?? null }));
  if (!memo.off) {
    memo.reads.set(userId, read);
    read.catch(() => { if (memo.reads.get(userId) === read) memo.reads.delete(userId); });
  }
  return read;
}

/** Called for every statement on a handed-out connection; see cutoffsThisRequest. */
function noteUsersWrite(text: string | undefined): void {
  if (!text || !USERS_WRITE.test(text)) return;
  const memo = cutoffsThisRequest();
  memo.off = true;
  memo.reads.clear();
}

interface Acting { userId: string; readOnly: boolean }
const as = (userId: string, readOnly = false): Acting => ({ userId, readOnly });

/**
 * Who the next query is for: `asUser`, else whoever's examples are being looked
 * at, else the signed-in session, else nobody ("").
 *
 * The examples are shared by everyone who opens them, so a visitor only reads
 * them: `readOnly` refuses the statement here, below every action, and one that
 * forgot to check still changes nothing (lib/demo/identity.ts).
 */
async function actingUser(client: PoolClient): Promise<Acting> {
  const explicit = actingAs();
  if (explicit !== undefined) return as(explicit);
  let cookie: string | null;
  try {
    // Imported here, not at the top: scripts import this module outside Next.
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    const demo = demoUserFor(jar.get(DEMO_COOKIE_NAME)?.value);
    if (demo) return as(demo, true);
    cookie = jar.get(SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    // No request here (a script, a build step): nobody.
    return as("");
  }
  const session = await readSession(cookie);
  if (!session.valid) return as("");
  const user = await readCutoff(client, session.userId);
  return as(user.found && !endedBy(user.notBefore, session.issuedAt) ? session.userId : "");
}

const connectionString = process.env.DATABASE_URL;

function checkAddress(value: string | undefined): void {
  if (!value) return; // Failing on the first query says the same, with the driver's words.
  let host = "";
  try {
    host = new URL(value).hostname;
  } catch {
    return;
  }
  if (host.includes("-pooler")) {
    throw new Error(
      "DATABASE_URL points at a transaction pooler (-pooler). Use the direct address: each person's " +
        "rows are kept apart by a setting on the connection, which a pooler does not keep."
    );
  }
}
checkAddress(connectionString);

const pool = new Pool({ connectionString });

/** Which person each open connection is currently set to, so a repeat costs nothing. */
const setFor = new WeakMap<PoolClient, string>();
/**
 * The connection as handed out: the same client, with each statement checked
 * for writes to `users` on its way (see cutoffsThisRequest). A wrapper, so the
 * pool's own client object is never changed.
 */
const watchedView = new WeakMap<PoolClient, PoolClient>();
/** The same, for someone looking at the examples: a statement that would change them is refused. */
const readOnlyView = new WeakMap<PoolClient, PoolClient>();

function watchStatements(client: PoolClient, readOnly: boolean): PoolClient {
  const views = readOnly ? readOnlyView : watchedView;
  let view = views.get(client);
  if (!view) {
    const query = (config: unknown, ...rest: unknown[]) => {
      const text = typeof config === "string" ? config : (config as { text?: string } | null)?.text;
      if (readOnly && text && changesDemo(text)) return Promise.reject(new DemoReadOnlyError());
      noteUsersWrite(text);
      return (client.query as (...args: unknown[]) => unknown).call(client, config, ...rest);
    };
    view = new Proxy(client, {
      get(target, property) {
        if (property === "query") return query;
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    views.set(client, view);
  }
  return view;
}

let roleChecked: Promise<void> | null = null;

async function checkRole(client: PoolClient): Promise<void> {
  const { rows } = await client.query<{ bypass: boolean }>(
    "select rolbypassrls or rolsuper as bypass from pg_roles where rolname = current_user"
  );
  if (rows[0]?.bypass) {
    throw new Error(
      "DATABASE_URL connects as a login that ignores row-level security, so every person would see " +
        "everyone's money. Connect as the app's own login instead: npm run db:app-role."
    );
  }
}

/**
 * The pool drizzle is given: it gives out only connections already set to the
 * right person. drizzle takes one connection for a whole transaction only from
 * something whose class name contains "Pool"; see the line below the class.
 */
class ActingPool {
  async connect(): Promise<PoolClient> {
    const client = await pool.connect();
    try {
      roleChecked ??= checkRole(client).catch((e) => {
        roleChecked = null;
        throw e;
      });
      await roleChecked;
      const { userId, readOnly } = await actingUser(client);
      if (setFor.get(client) !== userId) {
        await client.query("select set_config('app.user_id', $1, false)", [userId]);
        setFor.set(client, userId);
      }
      return watchStatements(client, readOnly);
    } catch (e) {
      client.release(e instanceof Error ? e : true);
      throw e;
    }
  }

  async query(config: string | QueryConfig, values?: unknown[]) {
    const client = await this.connect();
    try {
      return await client.query(config as QueryConfig, values);
    } finally {
      client.release();
    }
  }

  end(): Promise<void> {
    return pool.end();
  }
}

// A production build drops class names. Without this, `begin`, the statements and
// `commit` of one transaction each went to whichever connection was free.
Object.defineProperty(ActingPool, "name", { value: "ActingPool" });

export const db = drizzle(new ActingPool() as unknown as Pool, { schema });
