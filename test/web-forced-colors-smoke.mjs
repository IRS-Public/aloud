/**
 * Runs the forced-colors checks (src/web/forced-colors.mjs) in real
 * Chromium with forced colors emulated: the validity probe, the dark
 * palette and GrayText on disabled controls. Needs the pinned Playwright
 * and its Chromium.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { darkCanvasProblems, forcedColorsProbe, forcedColorsProblems, grayTextReport } from "../src/web/forced-colors.mjs";

const PAGE = `<!doctype html><html lang="en"><title>Forced</title>
<body>
  <button id="on">Enabled</button>
  <button id="off" disabled>Disabled</button>
  <button class="good" aria-disabled="true" style="color:GrayText;border:1px solid GrayText">Marked disabled</button>
  <button class="bad" aria-disabled="true">Marked but not gray</button>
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

test("finds that forced colors are not active, then that they are", { timeout: 60000 }, async () => {
  assert.deepEqual(forcedColorsProblems(await forcedColorsProbe(page)).length, 2);
  await page.emulateMedia({ forcedColors: "active" });
  assert.deepEqual(forcedColorsProblems(await forcedColorsProbe(page)), []);
});

test("checks for a dark forced palette", { timeout: 60000 }, async () => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  assert.equal((await darkCanvasProblems(page)).length, 1);
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  assert.deepEqual(await darkCanvasProblems(page), []);
});

test("requires GrayText on native and aria-disabled controls only", { timeout: 60000 }, async () => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  const good = await grayTextReport(page, { selector: "#on, #off, .good" });
  assert.equal(good.disabled, 2);
  assert.deepEqual(good.problems, []);
  const bad = await grayTextReport(page, { selector: ".bad" });
  assert.equal(bad.problems.length, 2);
  assert.match(bad.problems[0], /^"Marked but not gray" text must use GrayText /);
  assert.match(bad.problems[1], /^"Marked but not gray" border must use GrayText, not /);
});
