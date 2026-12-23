/**
 * Photographs the app's phone screens for compose.py: dark mode, 390x798 CSS px
 * at 3x, and where on each screen the cards that will fly out are.
 *
 *   BASE=http://localhost:3200 APP_SECRET=... node capture.cjs
 *
 * Writes ecras/<screen>.png, ecras/nav-<screen>.png and ecras/ecras.json, or the
 * same in ecras-mono/ with THEME=mono: the app's black and white, with green and
 * red. The status bar is not in the picture: compose.py draws it above.
 *
 * SET=anuncios takes the screens of the shorter and the fast ads (anuncios.py) instead, to
 * ecras-anuncios/ or ecras-anuncios-mono/, or to the folder named in FOLDER. For one of them it records a coffee
 * in Rita's accounts, step by step, and undoes it at the end with the app's button.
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
const ADS = process.env.SET === "anuncios";
const OUT = join(__dirname, process.env.FOLDER ?? (ADS ? theme.folder.replace("ecras", "ecras-anuncios") : theme.folder));
const VW = 390, VH = 798, DPR = 3;

/** Rita's session, signed as src/lib/auth.ts signs one, with the demo copy's own secret. */
function session() {
  const body = `v4.rita.${Date.now()}.${randomBytes(16).toString("hex")}`;
  return `${body}.${createHmac("sha256", process.env.APP_SECRET).update(`session|${body}`).digest("hex")}`;
}

/** Each screen, and the cards to lift off it. `pad` widens a box that is several tiles. */
const VIDEO_SCREENS = [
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

/** A row of a list is no card on the page: it gets a margin and rounded corners of its own, and compose.py paints over the lines between rows. */
const row = (selector, text, py = 6) => ({ find: (p) => p.locator(selector, text ? { hasText: text } : {}).first(), pad: [10, py], r: 18, bare: true });
const HOME_CARDS = {
  networth: { find: (p) => p.locator(".ph-hero") },
  latest: row(".ph-rows > li", undefined, 4),
  month: { find: (p) => p.locator(".ph-month") },
  budgets: { find: (p) => p.locator('[aria-labelledby="ph-budgets"]') },
};
const AD_SCREENS = [
  { name: "home", path: "/", cards: { ...HOME_CARDS, plus: { find: (p) => p.locator(".mobile-bottom-nav button"), fixed: true } } },
  { name: "goals", path: "/buckets", cards: {
    newgoal: { text: "New goal" }, goal1: { text: "Emergency fund" }, goal: { text: "Japan trip" }, goal3: { text: "New laptop" },
  } },
  { name: "subs", path: "/subscriptions", cards: {
    committed: { text: "Committed each month" }, year: { text: "Over a year" }, top: { text: "Most expensive" }, gym: row("tbody tr", "Pulse Gym"),
  } },
  { name: "spending", path: "/analytics/spending", cards: {
    rent: row(".phone-analysis-list > li", "Rent"), groceries: row(".phone-analysis-list > li", "Groceries"), dining: row(".phone-analysis-list > li", "Dining out"),
  } },
];
AD_SCREENS.push(
  { name: "accounts", path: "/accounts", cards: { total: { text: "In accounts" }, list: { text: "Northbank" } } },
  { name: "debts", path: "/liabilities", cards: { owed: { text: "Owed" }, worth: { tiles: ["Assets", "Net worth"], pad: 8 } } },
  { name: "report", path: "/analytics/report", cards: { totals: { tiles: ["Income", "Spent", "Net"], pad: 10 } } },
);
/** The home page again, as the app shows it after one choice of Rita's: amounts hidden, or another theme. */
const VARIANTS = [
  { name: "home-private", path: "/", cards: { ...HOME_CARDS, eye: { find: (p) => p.getByLabel(/values/i).first() } }, tap: /^Hide values/ },
  ...["gold", "emerald", "indigo"].map((accent) => ({ name: `home-${accent}`, path: "/", cards: {}, stored: { moneyos_accent: accent } })),
];
const SCREENS = ADS ? AD_SCREENS : VIDEO_SCREENS;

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
    const box = await card.find(page).evaluate((e) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height, r: parseFloat(getComputedStyle(e).borderTopLeftRadius) };
    });
    if (!card.bare) return box;
    const [px, py] = card.pad;
    return { x: box.x - px, y: box.y - py, w: box.w + 2 * px, h: box.h + 2 * py, r: card.r, bare: true };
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

/** A coffee, from an empty form to saved: one picture of the whole screen for each thing that changes. */
async function recordCoffee(context) {
  const page = await context.newPage();
  await page.goto(BASE + "/");
  await page.addStyleTag({ content: "*{animation:none!important;transition:none!important;caret-color:transparent!important}" });
  await page.waitForTimeout(1200);
  await page.locator(".mobile-bottom-nav button").tap();
  const amount = page.locator("#quick-amount"), note = page.locator("#quick-description");
  const dining = page.locator(".ph-entry-categories button", { hasText: "Dining out" }), save = page.locator(".ph-entry-save");
  const steps = [];
  const shoot = async (name, targets = {}) => {
    await page.waitForTimeout(250);
    const boxes = {};
    for (const [key, target] of Object.entries(targets)) boxes[key] = await boxOf(page, { find: () => target });
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    steps.push([name, { file: `${name}.png`, nav: null, height: VH, dpr: DPR, boxes }]);
  };
  await shoot("entry-0", { sheet: page.locator("dialog[open]"), dining, note, save });
  for (const [n, text] of ["3", "3.8", "3.80"].entries()) {
    await amount.fill(text);
    await shoot(`entry-${n + 1}`);
  }
  await dining.tap();
  await shoot("entry-4");
  await note.fill("Coffee");
  await page.evaluate(() => document.activeElement.blur());      // the browser's own focus frame, not the app's
  await shoot("entry-5");
  await save.tap();
  await page.getByText("Entry saved.").waitFor();
  await page.waitForTimeout(1500);
  await shoot("entry-6", { sheet: page.locator("dialog[open]") });
  return { steps, undo: async () => {
    await page.getByRole("button", { name: "Undo" }).tap();
    await page.getByText("Entry undone.").waitFor();
  } };
}

(async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  /** A phone of Rita's with these choices already made. */
  const phone = async (stored) => {
    const context = await browser.newContext({
      viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, colorScheme: "dark", locale: "en-GB", isMobile: true, hasTouch: true,
    });
    await context.addCookies([{ name: "moneyos_session", value: session(), domain: new URL(BASE).hostname, path: "/" }]);

    await context.addInitScript((stored) => {
      for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
    }, stored);
    return context;
  };
  const context = await phone(theme.stored);

  const photograph = async ({ name, path, cards, tap, stored }) => {
    const page = await (tap || stored ? await phone({ ...theme.stored, ...stored }) : context).newPage();
    const response = await page.goto(BASE + path);
    if (!response.ok() || new URL(page.url()).pathname !== path) throw new Error(`${path} answered ${response.status()} at ${page.url()}`);
    await page.addStyleTag({ content: "::-webkit-scrollbar{display:none} *{animation:none!important;transition:none!important}" });
    await page.waitForTimeout(1500);
    if (tap) await page.getByLabel(tap).first().tap();

    // The bottom menu alone, on nothing: it stays put while the screen slides under it.
    const fixed = {};                // measured now, while the screen has a phone's height
    for (const [key, card] of Object.entries(cards)) if (card.fixed) fixed[key] = await boxOf(page, card);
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
      boxes[key] = fixed[key] ?? await boxOf(page, card);
      if (!boxes[key]) throw new Error(`${name}: no card for ${key}`);
    }
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    return [name, { file: `${name}.png`, nav: `nav-${name}.png`, height, dpr: DPR, boxes }];
  };
  const shots = await Promise.all(SCREENS.map(photograph));
  if (ADS) shots.push(...await Promise.all(VARIANTS.map(photograph)));
  if (ADS) {
    const coffee = await recordCoffee(context);
    try {
      shots.push(...coffee.steps, await photograph({ name: "home-after", path: "/", cards: HOME_CARDS }));
    } finally {
      await coffee.undo();
    }
  }

  writeFileSync(join(OUT, "ecras.json"), JSON.stringify(Object.fromEntries(shots), null, 1) + "\n");
  console.log(JSON.stringify(Object.fromEntries(shots)));
  await browser.close();
})();
