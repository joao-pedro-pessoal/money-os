/**
 * The zone the server should count days in, or null to keep the machine's own.
 *
 * Every "today" in the app is the server's local day (see localDay.ts). On a
 * home computer that is the person's day. Vercel's machines run in UTC and do
 * not let the project set `TZ`, so in summer the site stayed on yesterday until
 * 01:00 and refused a payment dated today. `APP_TIME_ZONE` chooses another zone
 * anywhere; a name the system does not know is ignored rather than obeyed, since
 * Node would quietly fall back to UTC.
 *
 * Pure.
 */
export function siteTimeZone(env: Readonly<Record<string, string | undefined>>): string | null {
  const chosen = env.APP_TIME_ZONE?.trim();
  if (chosen && isTimeZone(chosen)) return chosen;
  return env.VERCEL ? "Europe/Lisbon" : null;
}

function isTimeZone(zone: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
}
