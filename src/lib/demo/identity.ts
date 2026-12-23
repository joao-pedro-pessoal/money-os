/**
 * "See it with examples": the whole app over invented figures, without an
 * account. A visitor is one of two made-up people, by language, whose rows are
 * written by the site itself (actions/demoData.ts) and by nobody else.
 *
 * It is a cookie of its own rather than a session: it can only ever lead to
 * these two people, and someone signed in who looks at the examples still has
 * their own session when they leave.
 */
export const DEMO_COOKIE_NAME = "moneyos_demo";

export const DEMO_USERS = { pt: "demopt", en: "demoen" } as const;
export type DemoLanguage = keyof typeof DEMO_USERS;

/** The examples are written in two languages; every other one reads the English names. */
export function demoLanguage(language: string): DemoLanguage {
  return language === "pt" ? "pt" : "en";
}

/** Whose rows this cookie shows, or null when it is not one this site sets. */
export function demoUserFor(cookie: string | null | undefined): string | null {
  return cookie === "pt" || cookie === "en" ? DEMO_USERS[cookie] : null;
}

export function isDemoUser(userId: string): boolean {
  return userId === DEMO_USERS.pt || userId === DEMO_USERS.en;
}

/** Pages about an account a visitor does not have: said, rather than shown empty. */
export function needsAccount(pathname: string): boolean {
  return ["/settings", "/service", "/feedback"].some(root => pathname === root || pathname.startsWith(root + "/"));
}

export class DemoReadOnlyError extends Error {
  constructor() { super("These are examples: nothing is saved."); }
}

/**
 * The two tables a read writes to: request quotas and 15-second copies of a
 * calculation. Neither holds anything a visitor typed.
 */
const KEPT_BY_READS = new Set(["work_gates", "private_snapshots"]);
const WRITES = /\b(?:insert\s+into|delete\s+from|update(?=\s+(?:only\s+)?"?\w+"?(?:\s+(?:as\s+)?"?\w+"?)?\s+set\b)|merge\s+into|truncate(?:\s+table)?|copy|alter|create|drop|grant)\s+(?:only\s+)?"?(\w+)"?/gi;

/** Whether this statement would change something a visitor may not change. */
export function changesDemo(statement: string): boolean {
  return [...statement.matchAll(WRITES)].some(match => !KEPT_BY_READS.has(match[1].toLowerCase()));
}
