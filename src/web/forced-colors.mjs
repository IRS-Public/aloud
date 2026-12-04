// Forced colors (Windows high contrast) on a live page, emulated with
// Playwright's emulateMedia({ forcedColors: "active" }). A check under
// forced colors is valid only when the browser replaces authored colors.
// Chromium and Firefox do. Playwright WebKit matches the media query but
// keeps authored colors, so a check there would examine the normal
// rendering. forcedColorsProblems finds that case.
//
// Each function takes a Playwright Page. Each *Problems function returns
// one message for each problem, an empty list when there is none.

import { rgb } from "./color.mjs";

// Runs in the browser: whether the page matches (forced-colors: active),
// the colors that an element with authored colors gets, and the colors of
// an element that asks for Canvas and CanvasText directly.
function readForcedColors() {
  const authored = document.createElement("span");
  authored.style.color = "rgb(1, 2, 3)";
  authored.style.backgroundColor = "rgb(4, 5, 6)";
  const system = document.createElement("span");
  system.style.color = "CanvasText";
  system.style.backgroundColor = "Canvas";
  system.style.forcedColorAdjust = "none";
  document.body.append(authored, system);
  const [forced, expected] = [authored, system].map((element) => {
    const style = getComputedStyle(element);
    return { color: style.color, background: style.backgroundColor };
  });
  authored.remove();
  system.remove();
  return { matches: window.matchMedia("(forced-colors: active)").matches, forced, expected };
}

// What the page reports about forced colors. Pass it to forcedColorsProblems.
export const forcedColorsProbe = (page) => page.evaluate(readForcedColors);

// The problems that make a forced-colors check not valid: the page does not
// match the media query, or authored colors are not replaced with Canvas
// and CanvasText.
export function forcedColorsProblems(probe) {
  const problems = [];
  if (!probe.matches) problems.push("The page does not match (forced-colors: active)");
  if (probe.forced.color !== probe.expected.color || probe.forced.background !== probe.expected.background) {
    problems.push(
      `Authored colors are not forced: text ${probe.forced.color} on ${probe.forced.background}, expected CanvasText ${probe.expected.color} on Canvas ${probe.expected.background}`,
    );
  }
  return problems;
}

// Runs in the browser: a CSS system color keyword as the browser resolves
// it, for a property such as "color" or "backgroundColor".
function readSystemColor([keyword, property]) {
  const probe = document.createElement("span");
  probe.style[property] = keyword;
  probe.style.forcedColorAdjust = "none";
  document.body.append(probe);
  const value = getComputedStyle(probe)[property];
  probe.remove();
  return value;
}

// A CSS system color keyword, such as "GrayText" or "Canvas", as the page
// resolves it.
export const systemColor = (page, keyword, property = "color") => page.evaluate(readSystemColor, [keyword, property]);

// The problem when the forced palette is not dark: Canvas must resolve to
// black. Chromium emulates a dark palette when the page also prefers a dark
// color scheme. Firefox keeps its light palette.
export async function darkCanvasProblems(page) {
  const canvas = await systemColor(page, "Canvas", "backgroundColor");
  return canvas === "rgb(0, 0, 0)" ? [] : [`Canvas is ${canvas}, not rgb(0, 0, 0): the forced palette is not dark`];
}

// Runs in the browser: the text and top border colors of the element, and a
// short name for messages.
function readControlPaint(element) {
  const style = getComputedStyle(element);
  const name = (element.innerText || element.value || element.getAttribute("aria-label") || element.id || element.tagName)
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 60);
  return { name, text: style.color, border: style.borderTopColor, borderWidth: Number.parseFloat(style.borderTopWidth) };
}

/**
 * Under forced colors, native disabled matches of `selector` take the
 * GrayText system color for their text, and for their border when they
 * draw one. aria-disabled matches must look the same. Enabled matches must
 * not use GrayText. `selector` can be a list: each part is matched as a
 * whole. Returns the count of disabled matches and one message for each
 * problem.
 */
export async function grayTextReport(page, { selector }) {
  const grayText = rgb(await systemColor(page, "GrayText"));
  const same = (value) => rgb(value).slice(0, 3).every((channel, index) => channel === grayText[index]);
  const disabled = await page.locator(`:is(${selector}):disabled, :is(${selector})[aria-disabled="true"]`).all();
  const enabled = await page.locator(`:is(${selector}):not(:disabled):not([aria-disabled="true"])`).all();
  const problems = [];
  for (const element of disabled) {
    const paint = await element.evaluate(readControlPaint);
    if (!same(paint.text)) problems.push(`"${paint.name}" text must use GrayText ${grayText.slice(0, 3).join(", ")}, not ${paint.text}`);
    if (paint.borderWidth > 0 && !same(paint.border)) problems.push(`"${paint.name}" border must use GrayText, not ${paint.border}`);
  }
  for (const element of enabled) {
    const paint = await element.evaluate(readControlPaint);
    if (same(paint.text)) problems.push(`"${paint.name}" is enabled but its text uses GrayText`);
  }
  return { disabled: disabled.length, problems };
}
