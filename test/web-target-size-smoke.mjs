/**
 * Measures WCAG 2.5.8 targets (src/web/target-size.mjs) in real Chromium:
 * a large button, spaced and crowded small buttons, a covered button, a
 * disabled button and a link in running text. Needs the pinned Playwright
 * and its Chromium.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { inlineTargetReport, targetSizeReport } from "../src/web/target-size.mjs";

const PAGE = `<!doctype html><html lang="en"><title>Targets</title>
<style>
  body { margin: 40px; font: 16px/1.5 sans-serif; }
  button { box-sizing: border-box; padding: 0; border: 1px solid #555; background: #fff; }
  .row { position: relative; height: 60px; }
  .row button { position: absolute; }
</style>
<div class="row"><button id="large" style="width:44px;height:44px">L</button></div>
<div class="row" id="spaced"><button style="left:0;width:16px;height:16px">a</button><button style="left:40px;width:16px;height:16px">b</button></div>
<div class="row" id="crowded"><button style="left:0;width:16px;height:16px">c</button><button style="left:20px;width:16px;height:16px">d</button></div>
<div class="row"><button id="covered" style="width:44px;height:44px">C</button><div style="position:absolute;left:0;top:0;width:44px;height:44px;background:rgba(0,0,0,0.1)"></div></div>
<div class="row"><button id="disabled" disabled style="width:10px;height:10px">x</button></div>
<p>Read the <a id="inline" href="#">terms of use</a> before you start.</p>
</html>`;

let browser;
let page;
before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.setContent(PAGE);
});
after(async () => {
  await browser?.close();
});

test("passes a large target and small targets with enough spacing", { timeout: 60000 }, async () => {
  assert.deepEqual((await targetSizeReport(page.locator("#large"))).problems, []);
  const spaced = await targetSizeReport(page.locator("#spaced button"));
  assert.equal(spaced.measurements.length, 2);
  assert.deepEqual(spaced.problems, []);
});

test("fails crowded small targets and a covered target", { timeout: 60000 }, async () => {
  const crowded = await targetSizeReport(page.locator("#crowded button"));
  assert.equal(crowded.problems.length, 2);
  assert.match(crowded.problems[0], /^button "c" \(16\.0x16\.0 CSS px at .*\) holds no uncovered 24x24 square and its 24px circle meets the circle of button "d"$/);
  const covered = await targetSizeReport(page.locator("#covered"));
  assert.match(covered.problems[0], /is covered at its center by div ""$/);
});

test("leaves out disabled controls and accepts a link in running text", { timeout: 60000 }, async () => {
  assert.deepEqual((await targetSizeReport(page.locator("#disabled"))).measurements, []);
  const inline = await inlineTargetReport(page.locator("#inline"));
  assert.equal(inline.measurements[0].display, "inline");
  assert.deepEqual(inline.problems, []);
});
