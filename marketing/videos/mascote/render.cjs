// Draws Penny outside the video: portraits, or every frame a video asks for.
//
//   THREE_DIR=/path/node_modules/three node render.cjs plan.json out-folder
//
// The plan is written by compose.py: { frames: [{ name, state }] }, a `state` being
// what draw() in penny.mjs takes. Pictures already in the folder are kept.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const THREE_DIR = process.env.THREE_DIR;
const [planFile, out] = process.argv.slice(2);
if (!THREE_DIR || !planFile || !out) throw new Error('THREE_DIR=... node render.cjs plan.json out-folder');
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const TABS = Number(process.env.TABS || 3);

const HTML = `<!DOCTYPE html><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">import { makePenny } from '/penny.mjs'; window.penny = makePenny(); window.ready = true;</script>`;

async function tab(browser, frames) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(e); process.exit(1); });
  await page.route('http://penny.local/**', (route) => {
    const at = new URL(route.request().url()).pathname;
    if (at === '/') return route.fulfill({ contentType: 'text/html', body: HTML });
    const file = at.startsWith('/three/') ? path.join(THREE_DIR, at.slice(7)) : path.join(__dirname, at.slice(1));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(file) });
  });
  await page.goto('http://penny.local/');
  await page.waitForFunction('window.ready');
  for (let f = frames.pop(); f; f = frames.pop()) {
    const url = await page.evaluate((state) => window.penny.draw(state).toDataURL('image/png'), f.state);
    fs.writeFileSync(path.join(out, f.name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
  }
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const frames = plan.frames.filter((f) => !fs.existsSync(path.join(out, f.name + '.png'))).reverse();
  const started = Date.now(), count = frames.length;
  const browser = await chromium.launch();
  await Promise.all(Array.from({ length: Math.min(TABS, count) }, () => tab(browser, frames)));
  await browser.close();
  console.log(`${count} pictures in ${((Date.now() - started) / 1000).toFixed(0)} s`);
})();
