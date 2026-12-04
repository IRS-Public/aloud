/**
 * Tests for text contrast from computed styles (src/web/paint.mjs) with a
 * fake Locator that returns recorded styles: the large-text minimum, color
 * parsing, solid-background rules and the measurement result.
 * Device-free; test/web-paint-smoke.mjs runs the same module in Chromium.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LARGE_BOLD_TEXT_PX,
  inputTextContrast,
  resolvedColor,
  solidColorProblems,
  solidColors,
  textContrast,
  textContrastMinimum,
} from "../src/web/paint.mjs";

const plain = (overrides = {}) => ({
  color: "rgb(0, 0, 0)",
  background: "rgba(0, 0, 0, 0)",
  image: "none",
  opacity: "1",
  filter: "none",
  blend: "normal",
  textShadow: "none",
  visibility: "visible",
  ...overrides,
});
const chain = (target, ...ancestors) => ({ ancestors: [...ancestors, target], target });

// A Locator that answers each browser function by its name.
const fakeLocator = ({ styles, text = { size: 16, weight: 400, text: "Label" }, label = "Label", placeholder }) => ({
  evaluate: async (fn) =>
    ({ readStyles: styles, readText: text, describeElement: label, readPlaceholder: placeholder })[fn.name],
});

describe("text contrast minimum", () => {
  it("uses 3:1 for large text and 4.5:1 for other text", () => {
    assert.equal(textContrastMinimum({ size: 24, weight: 400 }), 3);
    assert.equal(textContrastMinimum({ size: 23.9, weight: 400 }), 4.5);
    assert.equal(textContrastMinimum({ size: LARGE_BOLD_TEXT_PX, weight: 700 }), 3);
    assert.equal(textContrastMinimum({ size: 18, weight: 700 }), 4.5);
    assert.equal(textContrastMinimum({ size: 20, weight: 600 }), 4.5);
  });
});

describe("resolved colors", () => {
  it("reads rgb() and the color(srgb) form that Firefox and WebKit give", () => {
    assert.deepEqual(resolvedColor("rgb(10, 20, 30)"), [10, 20, 30, 1]);
    assert.deepEqual(resolvedColor("color(srgb 1 0 0.5)"), [255, 0, 127.5, 1]);
    assert.deepEqual(resolvedColor("color(srgb 0 0 0 / 0.54)"), [0, 0, 0, 0.54]);
    assert.throws(() => resolvedColor("color(display-p3 1 0 0)"), { message: /Expected a resolved sRGB color/ });
  });
});

describe("solid colors", () => {
  it("composites translucent ancestor backgrounds from a white canvas", () => {
    const styles = chain(plain({ color: "rgb(0, 0, 0)" }), plain({ background: "rgba(0, 0, 0, 0.5)" }));
    assert.deepEqual(solidColors(styles), {
      foreground: [0, 0, 0],
      background: [127.5, 127.5, 127.5],
      fill: [127.5, 127.5, 127.5],
    });
    assert.deepEqual(solidColorProblems(styles), []);
  });

  it("names each style that stops the calculation", () => {
    const styles = chain(
      plain({ textShadow: "rgb(0, 0, 0) 1px 1px 0px", opacity: "0.9" }),
      plain({ image: "url(a.png)" }),
      plain({ filter: "blur(1px)", blend: "multiply", visibility: "hidden" }),
    );
    assert.deepEqual(solidColorProblems(styles), [
      "ancestor 1 from the root paints a background image",
      "ancestor 2 from the root has a filter",
      "ancestor 2 from the root has blend mode multiply",
      "ancestor 2 from the root is not visible",
      "the element has opacity 0.9",
      "the text has a shadow",
      "the painted box has opacity 0.9",
    ]);
  });
});

describe("text contrast", () => {
  const white = plain({ background: "rgb(255, 255, 255)" });

  it("passes text that meets its minimum", async () => {
    const result = await textContrast(fakeLocator({ styles: chain(plain({ color: "rgb(118, 118, 118)" }), white) }));
    assert.equal(result.minimum, 4.5);
    assert.equal(Number(result.ratio.toFixed(2)), 4.54);
    assert.deepEqual(result.problems, []);
  });

  it("names text below its minimum with both colors and the ratio", async () => {
    const result = await textContrast(
      fakeLocator({ styles: chain(plain({ color: "rgb(150, 150, 150)" }), white), label: "Help" }),
      { state: "hovered" },
    );
    assert.deepEqual(result.problems, [
      '"Help" (hovered) must contrast at least 4.5:1 with its background: rgb(150, 150, 150) on rgb(255, 255, 255) is 2.96:1',
    ]);
  });

  it("applies the large-text minimum from the element's size and weight", async () => {
    const styles = chain(plain({ color: "rgb(140, 140, 140)" }), white);
    const large = await textContrast(fakeLocator({ styles, text: { size: 24, weight: 400, text: "Title" } }));
    assert.equal(large.minimum, 3);
    assert.deepEqual(large.problems, []);
    const forced = await textContrast(fakeLocator({ styles, text: { size: 24, weight: 400, text: "Title" } }), { minimum: 4.5 });
    assert.equal(forced.problems.length, 1);
  });

  it("refuses to calculate over a background it cannot see", async () => {
    const result = await textContrast(fakeLocator({ styles: chain(plain(), plain({ image: "linear-gradient(red, blue)" })) }));
    assert.equal(result.ratio, undefined);
    assert.deepEqual(result.problems, ['"Label": ancestor 1 from the root paints a background image']);
  });

  it("multiplies placeholder opacity into its color", async () => {
    const result = await inputTextContrast(
      fakeLocator({
        styles: chain(plain({ background: "rgb(255, 255, 255)" }), white),
        label: "Email",
        placeholder: { color: "color(srgb 0 0 0)", opacity: 0.5 },
      }),
      { placeholder: true },
    );
    assert.deepEqual(result.foreground, [127.5, 127.5, 127.5]);
    assert.deepEqual(result.problems, [
      '"Email" (placeholder) must contrast at least 4.5:1 with its background: rgb(128, 128, 128) on rgb(255, 255, 255) is 3.98:1',
    ]);
  });
});
