/**
 * Tests for the outline focus ring measurement (src/web/focus-ring.mjs) on
 * synthetic images: the clip geometry and the samples on each side.
 * Device-free; test/web-focus-ring-smoke.mjs runs it in Chromium.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RING_MIN_SIDE_SAMPLES, outlineClip, outlineSides } from "../src/web/focus-ring.mjs";

const WHITE = [255, 255, 255];
const BLUE = [36, 145, 255];

function image(width, height) {
  const data = new Uint8Array(width * height * 4).fill(255);
  return { width, height, data };
}
function paint(img, x, y, color) {
  if (x >= 0 && y >= 0 && x < img.width && y < img.height) img.data.set([...color, 255], (y * img.width + x) * 4);
}

// A 60 x 30 control at (100, 100) with a 4px outline at a 4px offset.
const state = { box: { x: 100, y: 100, width: 60, height: 30 }, width: 4, offset: 4 };

// Paints the outline band 4px to 8px outside the box, except `skip` sides.
function ring(skip = []) {
  const clip = outlineClip(state);
  const img = image(clip.width, clip.height);
  const left = state.box.x - clip.x;
  const top = state.box.y - clip.y;
  const right = left + state.box.width;
  const bottom = top + state.box.height;
  for (let d = 4; d < 8; d += 1) {
    for (let x = left - 8; x <= right + 8; x += 1) {
      if (!skip.includes("top")) paint(img, x, top - d - 1, BLUE);
      if (!skip.includes("bottom")) paint(img, x, bottom + d, BLUE);
    }
    for (let y = top - 8; y <= bottom + 8; y += 1) {
      if (!skip.includes("left")) paint(img, left - d - 1, y, BLUE);
      if (!skip.includes("right")) paint(img, right + d, y, BLUE);
    }
  }
  return { img, clip };
}

describe("outline focus ring", () => {
  it("clips the box plus the outline and at least 6px of surface", () => {
    assert.deepEqual(outlineClip(state), { x: 90, y: 90, width: 80, height: 50 });
    assert.deepEqual(outlineClip({ ...state, width: 1, offset: 0 }), { x: 94, y: 94, width: 72, height: 42 });
  });

  it("finds the ring on all four sides", () => {
    const { img, clip } = ring();
    const sides = outlineSides(img, state, clip, BLUE);
    for (const side of ["top", "bottom", "left", "right"]) {
      assert.equal(sides[side] >= RING_MIN_SIDE_SAMPLES, true, `${side}: ${sides[side]}`);
    }
  });

  it("finds no samples on a side the ring does not paint", () => {
    const { img, clip } = ring(["right"]);
    const sides = outlineSides(img, state, clip, BLUE);
    assert.equal(sides.right, 0);
    assert.equal(sides.left >= RING_MIN_SIDE_SAMPLES, true);
  });

  it("finds nothing when the expected color is not painted", () => {
    const { img, clip } = ring();
    assert.deepEqual(outlineSides(img, state, clip, [200, 0, 0]), { top: 0, bottom: 0, left: 0, right: 0 });
    assert.deepEqual(outlineSides(image(80, 50), state, outlineClip(state), WHITE).top > 0, true);
  });
});
