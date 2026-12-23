"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_COOKIE_NAME, demoLanguage } from "@/lib/demo/identity";
import { sessionCookieOptions } from "@/lib/auth";
import { ensureDemoData } from "./demoData";
import { currentLanguage } from "./language";

/**
 * Opens the app over invented figures. Anyone may: it leads only to the
 * examples, and never to an account. The cookie has no date, so closing the
 * browser ends it.
 */
export async function startDemo(): Promise<void> {
  const language = demoLanguage(await currentLanguage());
  await ensureDemoData(language);
  const { httpOnly, secure, sameSite, path } = sessionCookieOptions();
  (await cookies()).set(DEMO_COOKIE_NAME, language, { httpOnly, secure, sameSite, path });
  redirect("/");
}

/** Back to where they were: their own account if they have one, or the site's page. */
export async function leaveDemo(): Promise<void> {
  (await cookies()).delete(DEMO_COOKIE_NAME);
  redirect("/");
}
