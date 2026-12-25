/** The dictionary for what the server draws in this request. */
import { cache } from "react";
import { currentLanguage } from "./language";
import { loadCatalog } from "@/lib/i18n/fullCatalogs";
import { translateText, type TextValues } from "@/lib/i18n/text";

const pageCatalog = cache(async () => loadCatalog(await currentLanguage()));
export async function textForRequest() {
  const catalog = await pageCatalog();
  return (source: string, values?: TextValues) => translateText(catalog, source, values);
}
