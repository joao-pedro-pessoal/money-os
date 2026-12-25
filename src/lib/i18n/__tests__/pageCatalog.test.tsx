import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderToReadableStream } from "react-dom/server.browser";
import PageLanguage from "@/components/PageLanguage";
import { useText } from "@/components/useText";
import { loadCatalog } from "../fullCatalogs";
import { LANGUAGES } from "../languages";
import { translateText } from "../text";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const sentence = "Something went wrong on this page";
function Said() { return <p>{useText()(sentence)}</p>; }

describe("the dictionary the browser keeps", () => {
  it.each(LANGUAGES.map(({ code }) => code))("draws the first page in %s, without waiting for the browser", async (language) => {
    const stream = await renderToReadableStream(<PageLanguage language={language}><Said /></PageLanguage>);
    await stream.allReady;
    const html = await new Response(stream).text();
    expect(html).toContain(`<p>${translateText(await loadCatalog(language), sentence).replaceAll("'", "&#x27;")}</p>`);
  });

  it("is the same promise on every render, or the page would wait forever", () => {
    expect(loadCatalog("pt")).toBe(loadCatalog("pt"));
  });

  it("never travels inside the page: a property given by a server layout is written into every response", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).not.toMatch(/catalog=|loadCatalog|pageCatalog/);
  });
});
