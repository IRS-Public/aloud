/**
 * Tests for the web color math (src/web/color.mjs): color parsing,
 * compositing, relative luminance and contrast ratio against values from
 * the WCAG definitions. Device-free.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LARGE_TEXT_CONTRAST_MINIMUM,
  LIGHTNESS_DIFFERENCE_MINIMUM,
  NON_TEXT_CONTRAST_MINIMUM,
  TEXT_CONTRAST_MINIMUM,
  composite,
  contrast,
  cssColor,
  luminance,
  rgb,
} from "../src/web/color.mjs";

const close = (actual, expected, places = 2) =>
  assert.equal(Number(actual.toFixed(places)), expected, `${actual} is not ${expected} to ${places} places`);

describe("web color math", () => {
  it("states the WCAG minimums", () => {
    assert.equal(TEXT_CONTRAST_MINIMUM, 4.5);
    assert.equal(LARGE_TEXT_CONTRAST_MINIMUM, 3);
    assert.equal(NON_TEXT_CONTRAST_MINIMUM, 3);
    assert.equal(LIGHTNESS_DIFFERENCE_MINIMUM, 3);
  });

  it("parses each resolved sRGB form that getComputedStyle returns", () => {
    assert.deepEqual(rgb("rgb(1, 2, 3)"), [1, 2, 3, 1]);
    assert.deepEqual(rgb("rgba(1, 2, 3, 0.5)"), [1, 2, 3, 0.5]);
    assert.deepEqual(rgb("rgb(1 2 3 / 0.25)"), [1, 2, 3, 0.25]);
  });

  it("rejects a color that is not resolved", () => {
    for (const value of ["red", "#000", "color(display-p3 1 0 0)", "rgb(1, 2)", "rgb(a, b, c)", "rgba(1, 2, 3, 4, 5)", ""]) {
      assert.throws(() => rgb(value), { message: `Expected a resolved sRGB color, received ${value}` }, value);
    }
  });

  it("composites a translucent color over its background", () => {
    assert.deepEqual(composite([0, 0, 0, 0.5], [255, 255, 255]), [127.5, 127.5, 127.5]);
    assert.deepEqual(composite([10, 20, 30, 1], [255, 255, 255]), [10, 20, 30]);
    assert.deepEqual(composite([10, 20, 30, 0], [200, 100, 50]), [200, 100, 50]);
    assert.deepEqual(composite([10, 20, 30], [200, 100, 50]), [10, 20, 30]);
  });

  it("calculates relative luminance at the ends and at the sRGB knee", () => {
    assert.equal(luminance([0, 0, 0]), 0);
    close(luminance([255, 255, 255]), 1, 6);
    close(luminance([10, 10, 10]), 0.003, 3);
    close(luminance([255, 0, 0]), 0.2126, 4);
  });

  it("calculates contrast ratios in either order", () => {
    assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21);
    assert.equal(contrast([255, 255, 255], [0, 0, 0]), 21);
    assert.equal(contrast([118, 118, 118], [118, 118, 118]), 1);
    // USWDS blue-40v focus ring on base-lightest: 2.81:1.
    close(contrast(rgb("rgb(36, 145, 255)"), rgb("rgb(240, 240, 240)")), 2.81);
    // #767676 on white is the lightest gray that meets 4.5:1.
    close(contrast([118, 118, 118], [255, 255, 255]), 4.54);
  });

  it("writes a color as CSS text with rounded channels", () => {
    assert.equal(cssColor([127.5, 0.4, 254.6, 0.5]), "rgb(128, 0, 255)");
  });
});
