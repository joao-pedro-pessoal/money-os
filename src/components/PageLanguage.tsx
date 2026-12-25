"use client";

import { use } from "react";
import { loadCatalog } from "@/lib/i18n/fullCatalogs";
import type { Language } from "@/lib/i18n/languages";
import { LanguageProvider } from "./LanguageContext";

/**
 * The page's language, with its dictionary fetched as a file of its own.
 *
 * The layout used to pass the whole dictionary down, so it was written into
 * every page and sent again on every opening and refresh: 116 of the 138 KB of
 * the home page. As a file the browser keeps it. Until it arrives, the first
 * time, the page is already drawn by the server in the right language and only
 * its buttons wait.
 */
export default function PageLanguage({ language, children }: { language: Language; children: React.ReactNode }) {
  return <LanguageProvider language={language} catalog={use(loadCatalog(language))}>{children}</LanguageProvider>;
}
