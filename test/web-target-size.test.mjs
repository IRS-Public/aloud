/**
 * Tests for the WCAG 2.5.8 problem rules (src/web/target-size.mjs) on
 * recorded measurements: the 24px square, the spacing exception, covered
 * targets and the inline exception. Device-free;
 * test/web-target-size-smoke.mjs measures real pages in Chromium.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TARGET_SIZE_MINIMUM, describeTarget, inlineTargetProblems, targetSizeProblems } from "../src/web/target-size.mjs";

const target = (overrides = {}) => ({
  name: 'button "Go"',
  left: 100,
  top: 100,
  width: 16,
  height: 16,
  centerCoveredBy: null,
  boxCoveredBy: null,
  holdsSquare: false,
  neighbors: [],
  ...overrides,
});

describe("target size problems", () => {
  it("passes a target that holds an uncovered 24px square", () => {
    assert.equal(TARGET_SIZE_MINIMUM, 24);
    assert.deepEqual(targetSizeProblems(target({ width: 24, height: 24, holdsSquare: true })), []);
  });

  it("passes an undersized target whose circle meets nothing", () => {
    assert.deepEqual(targetSizeProblems(target()), []);
  });

  it("fails an undersized target without spacing when spacing is off", () => {
    assert.deepEqual(targetSizeProblems(target(), { spacing: false }), ["holds no uncovered 24x24 square"]);
  });

  it("fails an undersized target whose circle meets a neighbor's box", () => {
    const neighbor = { name: 'a "Next"', left: 118, top: 100, width: 40, height: 40 };
    assert.deepEqual(targetSizeProblems(target({ neighbors: [neighbor] })), [
      'holds no uncovered 24x24 square and its 24px circle meets a "Next"',
    ]);
  });

  it("fails two undersized targets whose circles meet", () => {
    const neighbor = { name: 'button "B"', left: 121, top: 100, width: 16, height: 16 };
    assert.deepEqual(targetSizeProblems(target({ neighbors: [neighbor] })), [
      'holds no uncovered 24x24 square and its 24px circle meets the circle of button "B"',
    ]);
  });

  it("fails a target covered at its center even when it is large", () => {
    assert.deepEqual(targetSizeProblems(target({ width: 40, height: 40, holdsSquare: true, centerCoveredBy: "div.overlay" })), [
      "is covered at its center by div.overlay",
    ]);
  });

  it("does not use the spacing exception for a partly covered box", () => {
    assert.deepEqual(targetSizeProblems(target({ boxCoveredBy: "span.badge" })), [
      "holds no uncovered 24x24 square and is partly covered by span.badge, so its box is not its target",
    ]);
  });

  it("describes a target with its measured box", () => {
    assert.equal(describeTarget(target()), 'button "Go" (16.0x16.0 CSS px at 100.0,100.0)');
  });
});

describe("inline target problems", () => {
  const link = (overrides = {}) => ({
    name: 'a "terms" at 1280px',
    display: "inline",
    block: "p",
    words: true,
    textHeight: 18,
    lines: [{ height: 18, coveredBy: null }],
    ...overrides,
  });

  it("passes a link in running text", () => {
    assert.deepEqual(inlineTargetProblems(link()), []);
  });

  it("names each reason that the inline exception does not apply", () => {
    assert.deepEqual(
      inlineTargetProblems(link({ display: "inline-block", words: false, lines: [{ height: 30, coveredBy: "div.toast" }] })),
      [
        "is laid out inline-block",
        "has no other words in its p",
        "line 1 is 30.0px tall, taller than the 18.0px text around it",
        "is covered at the center of line 1 by div.toast",
      ],
    );
    assert.deepEqual(inlineTargetProblems(link({ lines: [{ height: 18, coveredBy: "div.toast" }] }), { reach: false }), []);
  });
});
