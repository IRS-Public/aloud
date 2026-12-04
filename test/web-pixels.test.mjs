/**
 * Tests for the web pixel measurements (src/web/pixels.mjs) on synthetic
 * RGBA images: focus ring paint, border thickness and edge colors, with
 * broken paint that each measurement must report. Device-free.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RING_MIN_EDGE_PIXELS,
  RING_MIN_PIXELS,
  RING_MIN_SPAN,
  borderProblems,
  borderThickness,
  colorsMatch,
  edgeColors,
  focusRingPaint,
  focusRingProblems,
  mostFrequent,
  paintedPixels,
  pixelAt,
} from "../src/web/pixels.mjs";

const WHITE = [255, 255, 255];
const BLUE = [36, 145, 255];
const GRAY = [86, 92, 101];

// A width x height image filled with `color`.
function image(width, height, color = WHITE) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set([...color, 255], i * 4);
  return { width, height, data };
}
function paint(img, x, y, color) {
  img.data.set([...color, 255], (y * img.width + x) * 4);
}
// Paints a `thickness` px rectangle outline from (x0, y0) to (x1, y1),
// leaving out the sides in `skip`.
function outline(img, [x0, y0, x1, y1], color, { thickness = 2, skip = [] } = {}) {
  for (let t = 0; t < thickness; t += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (!skip.includes("top")) paint(img, x, y0 + t, color);
      if (!skip.includes("bottom")) paint(img, x, y1 - t, color);
    }
    for (let y = y0; y <= y1; y += 1) {
      if (!skip.includes("left")) paint(img, x0 + t, y, color);
      if (!skip.includes("right")) paint(img, x1 - t, y, color);
    }
  }
  return img;
}

describe("pixel basics", () => {
  it("reads the nearest pixel and compares colors within a tolerance", () => {
    const img = image(4, 4);
    paint(img, 2, 1, BLUE);
    assert.deepEqual(pixelAt(img, 2.4, 0.6), BLUE);
    assert.equal(colorsMatch([36, 147, 253], BLUE), true);
    assert.equal(colorsMatch([36, 148, 255], BLUE), false);
    assert.equal(colorsMatch([36, 148, 255], BLUE, 3), true);
  });

  it("finds the most frequent exact color and refuses an empty sample", () => {
    assert.deepEqual(mostFrequent([WHITE, BLUE, WHITE, [254, 255, 255]]), WHITE);
    assert.throws(() => mostFrequent([]), { message: "mostFrequent needs at least one sampled color" });
  });

  it("rejects images that are not decoded RGBA or that differ in size", () => {
    assert.throws(() => paintedPixels({ width: 2, height: 2, data: new Uint8Array(3) }, image(2, 2), BLUE), {
      message: "before must be a decoded RGBA image: { width, height, data }",
    });
    assert.throws(() => paintedPixels(image(2, 2), image(3, 2), BLUE), {
      message: "before (2x2) and after (3x2) must have the same size",
    });
  });

  it("counts only the pixels the change added", () => {
    const before = image(10, 10);
    paint(before, 1, 1, BLUE);
    const after = image(10, 10);
    paint(after, 1, 1, BLUE);
    paint(after, 5, 5, BLUE);
    assert.deepEqual(paintedPixels(before, after, BLUE), [{ x: 5, y: 5 }]);
  });
});

describe("focus ring paint", () => {
  const box = [4, 4, 35, 27];

  it("accepts a ring painted on all four sides", () => {
    const measured = focusRingPaint(image(40, 32), outline(image(40, 32), box, BLUE), BLUE);
    assert.equal(measured.pixels > RING_MIN_PIXELS, true);
    assert.deepEqual(measured.bounds, { left: 4, right: 35, top: 4, bottom: 27 });
    for (const edge of ["top", "bottom", "left", "right"]) {
      assert.equal(measured.edges[edge].pixels > RING_MIN_EDGE_PIXELS, true, edge);
      assert.equal(measured.edges[edge].unbroken, true, edge);
    }
    assert.deepEqual(focusRingProblems(measured), []);
  });

  it("reports no paint when focus adds none of the ring color", () => {
    const measured = focusRingPaint(image(40, 32), image(40, 32), BLUE);
    assert.deepEqual(measured, { pixels: 0, bounds: null, edges: null });
    assert.deepEqual(focusRingProblems(measured), ["Keyboard focus must paint visible pixels"]);
  });

  it("does not count a ring that was already painted before focus", () => {
    const ring = outline(image(40, 32), box, BLUE);
    assert.deepEqual(focusRingProblems(focusRingPaint(ring, ring, BLUE)), ["Keyboard focus must paint visible pixels"]);
  });

  it("names each missing side", () => {
    const after = outline(image(40, 32), box, BLUE, { skip: ["left", "right"] });
    assert.deepEqual(focusRingProblems(focusRingPaint(image(40, 32), after, BLUE)), [
      "left edge of the focus ring must be painted",
      "right edge of the focus ring must be painted",
      "left edge of the focus ring must have an unbroken middle",
      "right edge of the focus ring must have an unbroken middle",
    ]);
  });

  it("names a side whose middle is broken", () => {
    const after = outline(image(40, 32), box, BLUE);
    for (let y = 12; y <= 18; y += 1) for (const x of [4, 5]) paint(after, x, y, WHITE);
    assert.deepEqual(focusRingProblems(focusRingPaint(image(40, 32), after, BLUE)), [
      "left edge of the focus ring must have an unbroken middle",
    ]);
  });

  it("names a ring that is too small", () => {
    const after = outline(image(40, 32), [4, 4, 4 + RING_MIN_SPAN, 4 + RING_MIN_SPAN], BLUE);
    assert.deepEqual(focusRingProblems(focusRingPaint(image(40, 32), after, BLUE)).slice(0, 2), [
      `The focus ring must be wider than ${RING_MIN_SPAN}px`,
      `The focus ring must be taller than ${RING_MIN_SPAN}px`,
    ]);
  });
});

describe("border thickness", () => {
  it("measures each side from the middle of the edge inward", () => {
    const crop = outline(image(30, 20), [0, 0, 29, 19], GRAY, { thickness: 1 });
    assert.deepEqual(borderThickness(crop, GRAY), { top: 1, bottom: 1, left: 1, right: 1 });
    assert.deepEqual(borderProblems(crop, GRAY, 1), []);
  });

  it("names a side that paints another thickness, with the colors it paints", () => {
    const crop = outline(image(30, 20), [0, 0, 29, 19], GRAY, { thickness: 2, skip: ["right"] });
    assert.deepEqual(borderThickness(crop, GRAY), { top: 2, bottom: 2, left: 2, right: 0 });
    assert.deepEqual(edgeColors(crop).right, ["rgb(255, 255, 255)"]);
    assert.deepEqual(borderProblems(crop, GRAY, 2), [
      "The right side of the border paints 0px of rgb(86, 92, 101), not 2px. From its edge it paints rgb(255, 255, 255)",
    ]);
  });

  it("lists up to three different colors from each edge inward", () => {
    const crop = image(20, 20);
    for (let x = 0; x < 20; x += 1) {
      paint(crop, x, 0, GRAY);
      paint(crop, x, 1, BLUE);
    }
    assert.deepEqual(edgeColors(crop).top, ["rgb(86, 92, 101)", "rgb(36, 145, 255)", "rgb(255, 255, 255)"]);
    assert.deepEqual(edgeColors(crop, 2).top, ["rgb(86, 92, 101)", "rgb(36, 145, 255)"]);
  });
});
