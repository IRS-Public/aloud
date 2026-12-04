/**
 * Runs the text contrast measurements (src/web/paint.mjs) in real Chromium
 * on a page with known colors. Needs the pinned Playwright and its
 * Chromium: npx playwright install chromium.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { inputTextContrast, textContrast } from "../src/web/paint.mjs";

const PAGE = `<!doctype html><html lang="en"><title>Paint</title>
<body style="margin:0;background:#fff;font:16px sans-serif">
  <p id="pass" style="color:#767676">Passes 4.5:1</p>
  <p id="fail" style="color:#999">Fails 4.5:1</p>
  <h2 id="large" style="font-size:24px;font-weight:400;color:#8c8c8c">Large text</h2>
  <div style="background:rgba(0,0,0,0.5)"><span id="overlay" style="color:#000">On gray</span></div>
  <div style="opacity:0.8"><span id="faded" style="color:#000">Faded</span></div>
  <input id="field" value="Typed" style="color:#1b1b1b;background:#fff">
  <input id="hint" placeholder="Hint" style="background:#fff">
  <style>#hint::placeholder { color: #000; opacity: 0.4; }</style>
</body></html>`;

let browser;
let page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  await page.setContent(PAGE);
});
after(async () => {
  await browser?.close();
});

test("measures text contrast from computed styles in Chromium", { timeout: 60000 }, async () => {
  const pass = await textContrast(page.locator("#pass"));
  assert.equal(Number(pass.ratio.toFixed(2)), 4.54);
  assert.deepEqual(pass.problems, []);

  const fail = await textContrast(page.locator("#fail"));
  assert.equal(Number(fail.ratio.toFixed(2)), 2.85);
  assert.deepEqual(fail.problems, [
    '"Fails 4.5:1" must contrast at least 4.5:1 with its background: rgb(153, 153, 153) on rgb(255, 255, 255) is 2.85:1',
  ]);

  const large = await textContrast(page.locator("#large"));
  assert.equal(large.minimum, 3);
  assert.deepEqual(large.problems, []);

  const overlay = await textContrast(page.locator("#overlay"));
  assert.deepEqual(overlay.background, [127.5, 127.5, 127.5]);
  assert.deepEqual(overlay.problems, []);

  const faded = await textContrast(page.locator("#faded"));
  assert.deepEqual(faded.problems, ['"Faded": ancestor 3 from the root has opacity 0.8']);
});

test("measures entered values and placeholders in Chromium", { timeout: 60000 }, async () => {
  assert.deepEqual((await inputTextContrast(page.locator("#field"))).problems, []);
  const hint = await inputTextContrast(page.locator("#hint"), { placeholder: true });
  assert.deepEqual(hint.foreground, [153, 153, 153]);
  assert.equal(hint.problems.length, 1);
});
