import { siteAddress } from "@/actions/siteAddress";

export const dynamic = "force-dynamic";

/** Only the pages written for everyone. The rest needs an account and would answer with a sign-in page. */
export async function GET() {
  const allowed = ["/$", "/welcome/", "/icons/", "/_next/", "/privacy", "/terms", "/delete-account"];
  return new Response(`User-agent: *\n${allowed.map(path => `Allow: ${path}`).join("\n")}\nDisallow: /\n\nSitemap: ${await siteAddress()}/sitemap.xml\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
