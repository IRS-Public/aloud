/**
 * Tests for the forced-colors validity rule (src/web/forced-colors.mjs) on
 * recorded probes. Device-free; test/web-forced-colors-smoke.mjs runs the
 * module in Chromium with forced colors emulated.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forcedColorsProblems } from "../src/web/forced-colors.mjs";

const expected = { color: "rgb(0, 0, 0)", background: "rgb(255, 255, 255)" };

describe("forced colors validity", () => {
  it("accepts a page that matches the query and forces authored colors", () => {
    assert.deepEqual(forcedColorsProblems({ matches: true, forced: expected, expected }), []);
  });

  it("names a browser that matches the query but keeps authored colors", () => {
    const forced = { color: "rgb(1, 2, 3)", background: "rgb(4, 5, 6)" };
    assert.deepEqual(forcedColorsProblems({ matches: true, forced, expected }), [
      "Authored colors are not forced: text rgb(1, 2, 3) on rgb(4, 5, 6), expected CanvasText rgb(0, 0, 0) on Canvas rgb(255, 255, 255)",
    ]);
  });

  it("names a page that does not match the query", () => {
    assert.deepEqual(forcedColorsProblems({ matches: false, forced: expected, expected }), [
      "The page does not match (forced-colors: active)",
    ]);
  });
});
