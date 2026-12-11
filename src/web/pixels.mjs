// Pixel measurements for web paint checks. Each function reads decoded RGBA
// images ({ width, height, data }, the shape pngjs and canvas ImageData
// give), so aloud needs no image library. The caller decodes its own
// screenshots. Measurements return numbers and pixel positions; the
// `*Problems` functions compare them with the minimums below and return one
// message for each problem, an empty list when there is none.

import { cssColor } from "./color.mjs";

// The default channel tolerance of colorsMatch. It absorbs antialiasing and
// color rounding between two screenshots of the same paint.
export const COLOR_TOLERANCE = 2;

// The minimums a focus ring must meet in focusRingProblems. A ring paints
// more than RING_MIN_PIXELS new pixels of its color, spans more than
// RING_MIN_SPAN px in both directions, and paints more than
// RING_MIN_EDGE_PIXELS on each of its four edges.
export const RING_MIN_PIXELS = 20;
export const RING_MIN_SPAN = 15;
export const RING_MIN_EDGE_PIXELS = 8;

const SIDES = ["top", "bottom", "left", "right"];

function assertImage(image, name) {
  const valid =
    image &&
    Number.isInteger(image.width) &&
    Number.isInteger(image.height) &&
    image.width > 0 &&
    image.height > 0 &&
    image.data?.length === image.width * image.height * 4;
  if (!valid) throw new Error(`${name} must be a decoded RGBA image: { width, height, data }`);
}

// The [red, green, blue] channels of the pixel nearest (x, y).
export function pixelAt(image, x, y) {
  const offset = (Math.round(y) * image.width + Math.round(x)) * 4;
  return [...image.data.subarray(offset, offset + 3)];
}

// Whether each red, green and blue channel of `first` is within `tolerance`
// of `second`. Alpha has no effect.
export const colorsMatch = (first, second, tolerance = COLOR_TOLERANCE) =>
  [0, 1, 2].every((index) => Math.abs(first[index] - second[index]) <= tolerance);

// The most frequent exact color in `colors`, so that one antialiased pixel
// cannot stand in for the surface next to it. An empty list throws.
export function mostFrequent(colors) {
  if (!colors.length) throw new Error("mostFrequent needs at least one sampled color");
  const counts = new Map();
  for (const color of colors) {
    const key = color.slice(0, 3).join(",");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const [key] = [...counts].sort((first, second) => second[1] - first[1])[0];
  return key.split(",").map(Number);
}

// The pixels that show `color` in `after` and did not show it in `before`:
// the paint that a state change, such as keyboard focus, added. The two
// images must have the same size.
export function paintedPixels(before, after, color, tolerance = COLOR_TOLERANCE) {
  assertImage(before, "before");
  assertImage(after, "after");
  if (before.width !== after.width || before.height !== after.height) {
    throw new Error(
      `before (${before.width}x${before.height}) and after (${after.width}x${after.height}) must have the same size`,
    );
  }
  const pixels = [];
  for (let y = 0; y < after.height; y += 1) {
    for (let x = 0; x < after.width; x += 1) {
      if (colorsMatch(pixelAt(after, x, y), color, tolerance) && !colorsMatch(pixelAt(before, x, y), color, tolerance)) {
        pixels.push({ x, y });
      }
    }
  }
  return pixels;
}

// The rows or columns of the middle third of start..end, away from rounded
// and antialiased corners.
const middleThird = (start, end) =>
  Array.from({ length: Math.floor((end - start) / 3) + 1 }, (_, index) => Math.ceil(start + (end - start) / 3) + index);

// Measures the focus ring that `after` adds to `before` in `color`: the
// count of new pixels, their bounds, and for each edge the count of pixels
// within 1px of it and whether the middle third of the edge is unbroken.
// An unbroken middle is necessary because clipped top and bottom strokes
// can put pixels at the leftmost column when there is no left edge.
export function focusRingPaint(before, after, color, tolerance = COLOR_TOLERANCE) {
  const pixels = paintedPixels(before, after, color, tolerance);
  if (!pixels.length) return { pixels: 0, bounds: null, edges: null };
  const left = Math.min(...pixels.map(({ x }) => x));
  const right = Math.max(...pixels.map(({ x }) => x));
  const top = Math.min(...pixels.map(({ y }) => y));
  const bottom = Math.max(...pixels.map(({ y }) => y));
  const onEdge = {
    top: ({ y }) => y <= top + 1,
    bottom: ({ y }) => y >= bottom - 1,
    left: ({ x }) => x <= left + 1,
    right: ({ x }) => x >= right - 1,
  };
  const painted = new Set(pixels.map(({ x, y }) => `${x},${y}`));
  const has = (edge, x, y) => painted.has(`${x},${y}`) && onEdge[edge]({ x, y });
  const columnsNear = (edge) => (edge === "left" ? [left, left + 1] : [right - 1, right]);
  const rowsNear = (edge) => (edge === "top" ? [top, top + 1] : [bottom - 1, bottom]);
  const unbroken = {
    left: middleThird(top, bottom).every((y) => columnsNear("left").some((x) => has("left", x, y))),
    right: middleThird(top, bottom).every((y) => columnsNear("right").some((x) => has("right", x, y))),
    top: middleThird(left, right).every((x) => rowsNear("top").some((y) => has("top", x, y))),
    bottom: middleThird(left, right).every((x) => rowsNear("bottom").some((y) => has("bottom", x, y))),
  };
  return {
    pixels: pixels.length,
    bounds: { left, right, top, bottom },
    edges: Object.fromEntries(
      SIDES.map((edge) => [edge, { pixels: pixels.filter(onEdge[edge]).length, unbroken: unbroken[edge] }]),
    ),
  };
}

// The problems of a focusRingPaint measurement, in a fixed order: too few
// pixels, too narrow or too short, then each edge with too few pixels or a
// broken middle. An empty list means that the ring is painted on all four
// sides.
export function focusRingProblems(paint) {
  if (paint.pixels <= RING_MIN_PIXELS) return ["Keyboard focus must paint visible pixels"];
  const problems = [];
  const { left, right, top, bottom } = paint.bounds;
  if (right - left <= RING_MIN_SPAN) problems.push(`The focus ring must be wider than ${RING_MIN_SPAN}px`);
  if (bottom - top <= RING_MIN_SPAN) problems.push(`The focus ring must be taller than ${RING_MIN_SPAN}px`);
  for (const edge of SIDES) {
    if (paint.edges[edge].pixels <= RING_MIN_EDGE_PIXELS) problems.push(`${edge} edge of the focus ring must be painted`);
  }
  for (const edge of ["left", "right", "top", "bottom"]) {
    if (!paint.edges[edge].unbroken) problems.push(`${edge} edge of the focus ring must have an unbroken middle`);
  }
  return problems;
}

// The pixels along the middle of each side of `image`, from the edge inward
// to the center.
function sideLines(image) {
  const middleX = Math.floor(image.width / 2);
  const middleY = Math.floor(image.height / 2);
  const line = (length, point) => Array.from({ length }, (_, i) => point(i));
  return {
    top: line(middleY, (i) => [middleX, i]),
    bottom: line(middleY, (i) => [middleX, image.height - 1 - i]),
    left: line(middleX, (i) => [i, middleY]),
    right: line(middleX, (i) => [image.width - 1 - i, middleY]),
  };
}

// The painted thickness of each side of a border in `image`, a crop with
// the border at its edges: from the middle of each edge inward, the length
// of the first unbroken run of pixels that match `color`. 0 when no pixel
// matches.
export function borderThickness(image, color, tolerance = COLOR_TOLERANCE) {
  assertImage(image, "image");
  const matches = (x, y) => colorsMatch(pixelAt(image, x, y), color, tolerance);
  const run = (points) => {
    const start = points.findIndex(([x, y]) => matches(x, y));
    if (start < 0) return 0;
    const end = points.findIndex(([x, y], index) => index > start && !matches(x, y));
    return (end < 0 ? points.length : end) - start;
  };
  return Object.fromEntries(Object.entries(sideLines(image)).map(([side, points]) => [side, run(points)]));
}

// The first `count` different colors along the middle of each side of
// `image`, from the edge inward, as CSS text. A message about a border that
// is not painted can then name the colors that are.
export function edgeColors(image, count = 3, tolerance = COLOR_TOLERANCE) {
  assertImage(image, "image");
  const describe = (points) => {
    const colors = [];
    for (const [x, y] of points) {
      const color = pixelAt(image, x, y);
      if (!colors.some((seen) => colorsMatch(seen, color, tolerance))) colors.push(color);
      if (colors.length === count) break;
    }
    return colors.map(cssColor);
  };
  return Object.fromEntries(Object.entries(sideLines(image)).map(([side, points]) => [side, describe(points)]));
}

// The problems of a border that must paint `width` px of `color` on each
// side of `image`: one message for each side with a different thickness,
// with the colors that side paints from its edge inward.
export function borderProblems(image, color, width, tolerance = COLOR_TOLERANCE) {
  const sides = borderThickness(image, color, tolerance);
  const painted = edgeColors(image, 3, tolerance);
  return SIDES.filter((side) => sides[side] !== width).map(
    (side) =>
      `The ${side} side of the border paints ${sides[side]}px of ${cssColor(color)}, not ${width}px. From its edge it paints ${painted[side].join(" then ")}`,
  );
}
