import { siteAddress } from "@/actions/siteAddress";
import { LEGAL_PATHS } from "@/lib/legal/paths";

export const dynamic = "force-dynamic";

export async function GET() {
  // Escaped for the one character a host could never hold but XML could not either.
  const address = (await siteAddress()).replace(/[<>&"']/g, "");
  const pages = ["/", ...Object.values(LEGAL_PATHS)];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(path => `  <url><loc>${address}${path}</loc></url>`).join("\n")}\n</urlset>\n`, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
