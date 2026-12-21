/**
 * Photographs the app's phone screens for compose.py: dark mode, 390x798 CSS px
 * at 3x, and where on each screen the cards that will fly out are.
 *
 *   BASE=http://localhost:3200 APP_SECRET=... node capture.cjs
 *
 * Writes ecras/<screen>.png, ecras/nav-<screen>.png and ecras/ecras.json, or the
 * same in ecras-mono/ with THEME=mono: the app's black and white, with green and
 * red. The status bar is not in the picture: compose.py draws it above.
 */
const { chromium } = require("playwright");
const { createHmac, randomBytes } = require("node:crypto");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const BASE = process.env.BASE || "http://localhost:3200";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Only a copy of the app on this computer.");
/** The app's own choices in Settings, as it keeps them in the browser. */
const THEMES = {
  gold: { folder: "ecras", stored: { moneyos_accent: "gold", moneyos_mode: "dark" } },
  mono: { folder: "ecras-mono", stored: { moneyos_accent: "mono", moneyos_mode: "dark", moneyos_signal: "colour" } },
};
const theme = THEMES[process.env.THEME || "gold"];
const OUT = join(__dirname, theme.folder);
const VW = 390, VH = 798, DPR = 3;

/** Rita's session, signed as src/lib/auth.ts signs one, with the demo copy's own secret. */
function session() {
  const body = `v4.rita.${Date.now()}.${randomBytes(16).toString("hex")}`;
  return `${body}.${createHmac("sha256", process.env.APP_SECRET).update(`session|${body}`).digest("hex")}`;
}

/** Each screen, and the cards to lift off it. `pad` widens a box that is several tiles. */
const SCREENS = [
  { name: "home", path: "/", cards: {
    networth: { find: (p) => p.locator(".ph-hero") },
    month: { find: (p) => p.locator(".ph-month") },
  } },
  { name: "goals", path: "/buckets", cards: {
    goal1: { text: "Emergency fund" }, goal2: { text: "Japan trip" }, goal3: { text: "New laptop" },
  } },
  { name: "subs", path: "/subscriptions", cards: { committed: { text: "Committed each month" }, split: { text: "StreamBox", needs: "svg" } } },
  { name: "report", path: "/analytics/report", cards: { totals: { tiles: ["Income", "Spent", "Net"], pad: 10 } } },
];

/** The nearest thing drawn as a card around the first visible element with this exact text. */
const cardAround = (page, text, needs) => page.evaluate(([text, needs]) => {
  for (const el of document.querySelectorAll("body *")) {
    if (el.childElementCount > 0 || el.textContent.trim() !== text || el.getClientRects().length === 0) continue;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const style = getComputedStyle(e);
      const box = e.getBoundingClientRect();
      const isCard = parseFloat(style.borderTopLeftRadius) >= 12 && box.width > 120 && box.height > 70;
      if (isCard && (!needs || e.querySelector(needs))) {
        return { x: box.x, y: box.y, w: box.width, h: box.height, r: parseFloat(style.borderTopLeftRadius) };
      }
    }
  }
  return null;
}, [text, needs]);

async function boxOf(page, card) {
  if (card.find) {
    return card.find(page).evaluate((e) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height, r: parseFloat(getComputedStyle(e).borderTopLeftRadius) };
    });
  }
  if (card.text) return cardAround(page, card.text, card.needs);
  const tiles = [];
  for (const text of card.tiles) tiles.push(await cardAround(page, text));
  if (tiles.includes(null)) return null;
  const x = Math.min(...tiles.map((b) => b.x)) - card.pad, y = Math.min(...tiles.map((b) => b.y)) - card.pad;
  return {
    x, y, r: tiles[0].r + card.pad,
    w: Math.max(...tiles.map((b) => b.x + b.w)) + card.pad - x,
    h: Math.max(...tiles.map((b) => b.y + b.h)) + card.pad - y,
  };
}

(async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, colorScheme: "dark", locale: "en-GB", isMobile: true, hasTouch: true,
  });
  await context.addCookies([{ name: "moneyos_session", value: session(), domain: new URL(BASE).hostname, path: "/" }]);

  await context.addInitScript((stored) => {
    for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
  }, theme.stored);

  const shots = await Promise.all(SCREENS.map(async ({ name, path, cards }) => {
    const page = await context.newPage();
    const response = await page.goto(BASE + path);
    if (!response.ok() || new URL(page.url()).pathname !== path) throw new Error(`${path} answered ${response.status()} at ${page.url()}`);
    await page.addStyleTag({ content: "::-webkit-scrollbar{display:none} *{animation:none!important;transition:none!important}" });
    await page.waitForTimeout(1500);

    // The bottom menu alone, on nothing: it stays put while the screen slides under it.
    const only = await page.addStyleTag({ content: "html,body{background:none!important} body *{visibility:hidden} .mobile-bottom-nav,.mobile-bottom-nav *{visibility:visible!important}" });
    await page.screenshot({ path: join(OUT, `nav-${name}.png`), omitBackground: true });
    await only.evaluate((e) => e.remove());

    // Then the page as far as it scrolls, capped: a video never slides further than this.
    const height = Math.min(2000, await page.evaluate(() => document.documentElement.scrollHeight));
    await page.addStyleTag({ content: ".mobile-bottom-nav{visibility:hidden!important} .mobile-bottom-nav *{visibility:hidden!important}" });
    await page.setViewportSize({ width: VW, height });
    await page.waitForTimeout(1200);
    const boxes = {};
    for (const [key, card] of Object.entries(cards)) {
      boxes[key] = await boxOf(page, card);
      if (!boxes[key]) throw new Error(`${name}: no card for ${key}`);
    }
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    return [name, { file: `${name}.png`, nav: `nav-${name}.png`, height, dpr: DPR, boxes }];
  }));

  writeFileSync(join(OUT, "ecras.json"), JSON.stringify(Object.fromEntries(shots), null, 1) + "\n");
  console.log(JSON.stringify(Object.fromEntries(shots)));
  await browser.close();
})();
