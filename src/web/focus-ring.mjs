// The focus ring of a focused control, measured in screenshot pixels on a
// live page. The ring must be a CSS outline. The measurement reads the
// outline color, width and offset, takes one screenshot around the
// control, and looks for the ring color where the outline geometry puts it
// on each of the four sides. A ring drawn with box-shadow, a border or a
// pseudo-element is not an outline, and this measurement reports it as
// missing.
//
// Each function takes a Playwright Page and a Locator. Screenshots are
// decoded with the pinned pngjs peer (npm install --save-dev pngjs@7.0.0),
// or with the `decode` option: a function from PNG bytes to
// { width, height, data }.

import { composite, rgb } from "./color.mjs";
import { webDependency } from "./dependencies.mjs";
import { colorsMatch, pixelAt } from "./pixels.mjs";

// A ring stroke on a fractional coordinate antialiases. This tolerance
// accepts the stroke color within 10 per channel.
export const STROKE_TOLERANCE = 10;
// The ring color must differ from the pixels around the control by more
// than this in one channel. A transparent ring, or one in the background
// color, would otherwise match empty pixels.
export const RING_MIN_DIFFERENCE = 10;
// Each side must show the ring at this count of sample points or more.
// Samples are 2px apart and start 8px from each corner.
export const RING_MIN_SIDE_SAMPLES = 3;

// Runs in the browser: the outline and box of the element, and whether it
// has DOM focus. Serialized by Playwright: no references outside the
// function.
function readOutline(element) {
  const style = getComputedStyle(element);
  const box = element.getBoundingClientRect();
  return {
    active: element === document.activeElement,
    color: style.outlineColor,
    style: style.outlineStyle,
    width: Number.parseFloat(style.outlineWidth),
    offset: Number.parseFloat(style.outlineOffset),
    opacity: Number(style.opacity),
    box: { x: box.x, y: box.y, width: box.width, height: box.height },
  };
}

// The outline state of the element at `locator`.
export const outlineState = (locator) => locator.evaluate(readOutline);

// The screenshot clip around a box that holds an outline of `width` at
// `offset`, with at least 6px of the surface around it.
export function outlineClip({ box, width, offset }) {
  const inset = Math.max(6, Math.ceil(Math.abs(offset) + width + 2));
  return {
    x: Math.floor(box.x - inset),
    y: Math.floor(box.y - inset),
    width: Math.ceil(box.width + 2 * inset),
    height: Math.ceil(box.height + 2 * inset),
  };
}

// Counts, for each side, the sample points where `image` (the screenshot
// of `clip`) shows `expected` at the outline's distance from the box, or
// 1px nearer or farther. Pure: no browser.
export function outlineSides(image, state, clip, expected, tolerance = STROKE_TOLERANCE) {
  const left = state.box.x - clip.x;
  const top = state.box.y - clip.y;
  const right = left + state.box.width;
  const bottom = top + state.box.height;
  const distance = state.offset + state.width / 2;
  const distances = [distance - 1, distance, distance + 1];
  const inside = (x, y) => x >= 0 && y >= 0 && Math.round(x) < image.width && Math.round(y) < image.height;
  const paintedAt = (x, y, dx, dy) =>
    distances.some((step) => {
      const [px, py] = [x + dx * step, y + dy * step];
      return inside(px, py) && colorsMatch(pixelAt(image, px, py), expected, tolerance);
    });
  const sides = { top: 0, bottom: 0, left: 0, right: 0 };
  for (let x = left + 8; x <= right - 8; x += 2) {
    sides.top += paintedAt(x, top, 0, -1);
    sides.bottom += paintedAt(x, bottom, 0, 1);
  }
  for (let y = top + 8; y <= bottom - 8; y += 2) {
    sides.left += paintedAt(left, y, -1, 0);
    sides.right += paintedAt(right, y, 1, 0);
  }
  return sides;
}

async function pngDecoder() {
  const { PNG } = await webDependency("pngjs");
  return (bytes) => PNG.sync.read(bytes);
}

// Measures the focus ring of the focused element at `locator`. Returns the
// outline state, the expected ring color as painted over the surrounding
// surface, the sample count on each side, and a problem list. An empty
// problem list means a ring painted on all four sides.
export async function outlineRingPaint(page, locator, { decode } = {}) {
  const state = await outlineState(locator);
  const problems = [];
  if (!state.active) problems.push("DOM focus must be on the measured control");
  if (state.style === "none") problems.push("The focused control must paint a focus ring");
  if (!(state.width > 0)) problems.push("The focus ring must have a width");
  if (problems.length) return { state, problems };
  const clip = outlineClip(state);
  const image = (decode ?? (await pngDecoder()))(await page.screenshot({ clip, scale: "css" }));
  const background = pixelAt(image, 0, 0);
  const ring = rgb(state.color);
  // The control's opacity applies to its whole layer, the ring included.
  const expected = composite([...ring.slice(0, 3), ring[3] * state.opacity], background);
  const difference = Math.max(...expected.map((channel, index) => Math.abs(channel - background[index])));
  if (difference <= RING_MIN_DIFFERENCE) {
    problems.push("The focus ring must differ from its surroundings");
    return { state, clip, background, expected, problems };
  }
  const sides = outlineSides(image, state, clip, expected);
  for (const [side, painted] of Object.entries(sides)) {
    if (painted < RING_MIN_SIDE_SAMPLES) problems.push(`The ${side} side of the focus ring must be visible in screenshot pixels`);
  }
  return { state, clip, background, expected, sides, problems };
}
