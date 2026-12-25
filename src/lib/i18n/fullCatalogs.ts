/**
 * Every sentence of the app, one file per language, loaded only when asked for.
 *
 * Each `import()` becomes a file of its own in the build, named after its
 * contents, so a browser downloads its language once and keeps it until a
 * release changes a sentence. No account data and no translation service here.
 */
import type { Language } from "./languages";
import type { TextCatalog } from "./text";

const files: Record<Language, () => Promise<{ default: TextCatalog }>> = {
  en: () => import("./full/en.json"), pt: () => import("./full/pt.json"),
  es: () => import("./full/es.json"), fr: () => import("./full/fr.json"),
  de: () => import("./full/de.json"), it: () => import("./full/it.json"),
  nl: () => import("./full/nl.json"), pl: () => import("./full/pl.json"),
  ru: () => import("./full/ru.json"), tr: () => import("./full/tr.json"),
  ar: () => import("./full/ar.json"), hi: () => import("./full/hi.json"),
  bn: () => import("./full/bn.json"), "zh-CN": () => import("./full/zh-CN.json"),
  ja: () => import("./full/ja.json"),
};

const loaded = new Map<Language, Promise<TextCatalog>>();

/** The same promise every time, which is what lets a component wait on it; a failed download is tried again. */
export function loadCatalog(language: Language): Promise<TextCatalog> {
  let catalog = loaded.get(language);
  if (!catalog) {
    catalog = files[language]().then((file) => file.default);
    loaded.set(language, catalog);
    catalog.catch(() => loaded.delete(language));
  }
  return catalog;
}
