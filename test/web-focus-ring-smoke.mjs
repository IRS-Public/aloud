/**
 * Runs the outline focus ring measurement (src/web/focus-ring.mjs) in real
 * Chromium on controls with correct and broken rings. Needs the pinned
 * Playwright, its Chromium and pngjs.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { outlineRingPaint } from "../src/web/focus-ring.mjs";

const PAGE = `<!doctype html><html lang="en"><title>Rings</title>
<style>
  body { margin: 40px; background: #fff; font: 16px sans-serif; }
  button { display: block; margin: 40px; padding: 12px 24px; border: 1px solid #555; background: #fff; }
  button:focus { outline: 4px solid #2491ff; outline-offset: 4px; }
  #none:focus { outline: none; }
  #invisible:focus { outline-color: #fff; }
  #faded { opacity: 0.6; }
  .clip { overflow: hidden; width: 140px; padding: 20px 0 20px 20px; }
</style>
<button id="good">Good ring</button>
<button id="none">No ring</button>
<button id="invisible">White ring</button>
<button id="faded">Faded control</button>
<div class="clip"><button id="clipped" style="margin:0;width:180px">Clipped right side</button></div>
</html>`;

let browser;
let page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 800, height: 900 } });
  await page.setContent(PAGE);
});
after(async () => {
  await browser?.close();
});

const focused = async (id) => {
  const locator = page.locator(`#${id}`);
  await locator.focus();
  return outlineRingPaint(page, locator);
};

test("accepts an outline ring painted on all four sides", { timeout: 60000 }, async () => {
  const result = await focused("good");
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.expected, [36, 145, 255]);
});

test("reports missing, invisible and clipped rings", { timeout: 60000 }, async () => {
  assert.deepEqual((await focused("none")).problems, ["The focused control must paint a focus ring"]);
  assert.deepEqual((await focused("invisible")).problems, ["The focus ring must differ from its surroundings"]);
  assert.deepEqual((await focused("clipped")).problems, ["The right side of the focus ring must be visible in screenshot pixels"]);
});

test("expects the ring color through the control's opacity", { timeout: 60000 }, async () => {
  const result = await focused("faded");
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.expected.map(Math.round), [124, 189, 255]);
});

test("refuses to measure a control without DOM focus", { timeout: 60000 }, async () => {
  await page.locator("#good").focus();
  assert.deepEqual((await outlineRingPaint(page, page.locator("#none"))).problems, [
    "DOM focus must be on the measured control",
    "The focused control must paint a focus ring",
  ]);
});
