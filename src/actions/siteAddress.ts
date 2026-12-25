// Internal server helper, deliberately not a callable "use server" module.
import { headers } from "next/headers";

/**
 * This site's own address, without a trailing slash, for links that leave it: a
 * QR code, a shared link, the picture a message shows.
 *
 * SITE_URL when the host sets it, or the published address Vercel gives, so a
 * preview or a phone on the Wi-Fi still shares the real one. Otherwise whatever
 * address this request came to.
 */
export async function siteAddress(): Promise<string> {
  const set = process.env.SITE_URL?.trim();
  if (set) {
    try { return new URL(set).origin; } catch { console.error("site_url_invalid"); }
  }
  const published = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (published) return `https://${published}`;
  const asked = await headers();
  const host = asked.get("host") ?? "localhost:3000";
  const scheme = asked.get("x-forwarded-proto")?.split(",")[0].trim() === "https" ? "https" : "http";
  return `${scheme}://${host}`;
}
