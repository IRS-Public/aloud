// Text contrast from computed styles. Each async function takes a
// Playwright Locator for one element. It reads the computed styles of the
// element and its ancestors in the browser, and calculates in Node. aloud
// does not load Playwright here; the caller gives the Locator.
//
// The calculation is correct only when every ancestor paints a solid,
// opaque background. solidColorProblems names each style that breaks this
// rule (a background image, opacity, a filter, a blend mode, hidden
// visibility or a text shadow). A caller must not trust the colors when
// that list is not empty.

import { TEXT_CONTRAST_MINIMUM, LARGE_TEXT_CONTRAST_MINIMUM, composite, contrast, cssColor, rgb } from "./color.mjs";

// WCAG large-scale text: at least 18pt (24px), or at least 14pt (18.67px)
// and bold.
export const LARGE_TEXT_PX = 24;
export const LARGE_BOLD_TEXT_PX = (14 * 96) / 72;

// The contrast minimum for text of `size` px and `weight` (WCAG 1.4.3).
export const textContrastMinimum = ({ size, weight }) =>
  size >= LARGE_TEXT_PX || (weight >= 700 && size >= LARGE_BOLD_TEXT_PX)
    ? LARGE_TEXT_CONTRAST_MINIMUM
    : TEXT_CONTRAST_MINIMUM;

// [red, green, blue, alpha] from a resolved color. Firefox and WebKit give
// some colors, such as ::placeholder, as color(srgb r g b / a) with 0 to 1
// channels. Other text goes to rgb(), which throws on anything unresolved.
export function resolvedColor(value) {
  const srgb = String(value).match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/);
  if (!srgb) return rgb(value);
  return [...srgb.slice(1, 4).map((channel) => Number(channel) * 255), Number(srgb[4] ?? 1)];
}

// Runs in the browser: the computed styles that decide how text paints, for
// the element (or its pseudo-element) and for each ancestor, root first.
// Serialized by Playwright: no references outside the function.
function readStyles(element, pseudoElement) {
  const read = (style) => ({
    color: style.color,
    background: style.backgroundColor,
    image: style.backgroundImage,
    opacity: style.opacity,
    filter: style.filter,
    blend: style.mixBlendMode,
    textShadow: style.textShadow,
    visibility: style.visibility,
  });
  const ancestors = [];
  for (let node = element; node; node = node.parentElement) ancestors.unshift(read(getComputedStyle(node)));
  return { ancestors, target: read(getComputedStyle(element, pseudoElement)) };
}

// The computed styles of the element at `locator` (or its `pseudo`
// element, such as "::before") and of its ancestors.
export const paintStyles = (locator, pseudo = null) => locator.evaluate(readStyles, pseudo);

// The styles in `styles` (from paintStyles) that stop the calculation from
// giving the painted colors. An empty list means that the colors are valid.
export function solidColorProblems(styles) {
  const problems = [];
  styles.ancestors.forEach((style, depth) => {
    const where = depth === styles.ancestors.length - 1 ? "the element" : `ancestor ${depth + 1} from the root`;
    if (style.image !== "none") problems.push(`${where} paints a background image`);
    if (style.opacity !== "1") problems.push(`${where} has opacity ${style.opacity}`);
    if (style.filter !== "none") problems.push(`${where} has a filter`);
    if (style.blend !== "normal") problems.push(`${where} has blend mode ${style.blend}`);
    if (style.visibility !== "visible") problems.push(`${where} is not visible`);
  });
  const { target } = styles;
  if (target.textShadow !== "none") problems.push("the text has a shadow");
  if (target.opacity !== "1") problems.push(`the painted box has opacity ${target.opacity}`);
  if (target.filter !== "none") problems.push("the painted box has a filter");
  if (target.blend !== "normal") problems.push(`the painted box has blend mode ${target.blend}`);
  if (target.visibility !== "visible") problems.push("the painted box is not visible");
  return problems;
}

// The opaque colors that `styles` paint: the text color, the background
// behind the element, and the element's own fill, each composited over the
// ancestor backgrounds from a white canvas.
export function solidColors(styles) {
  let background = [255, 255, 255];
  for (const style of styles.ancestors) background = composite(rgb(style.background), background);
  return {
    foreground: composite(rgb(styles.target.color), background),
    background,
    fill: composite(rgb(styles.target.background), background),
  };
}

// Runs in the browser: a short name for the element in messages, from its
// text or typed value, then its id or class.
function describeElement(element) {
  const text = element.matches("input, textarea") ? element.value || element.placeholder : element.innerText;
  return text.trim().replace(/\s+/g, " ").slice(0, 60) || element.id || String(element.className);
}

// Runs in the browser: the size, weight and shown text of the element.
function readText(element) {
  const style = getComputedStyle(element);
  return {
    size: Number.parseFloat(style.fontSize),
    weight: Number.parseFloat(style.fontWeight),
    text: (element.matches("input") ? element.value : element.innerText).trim(),
  };
}

// Measures the text contrast of the element at `locator`. `minimum`
// defaults to the WCAG minimum for the element's size and weight. `colors`
// replaces the computed colors for an element that solidColorProblems
// rejects, such as one with an icon behind its text. `state` names the
// state in the message, such as "hovered". Returns the ratio, the minimum,
// the colors and the problems. An empty problem list means a pass.
export async function textContrast(locator, { minimum, state, colors } = {}) {
  const [label, text] = await Promise.all([locator.evaluate(describeElement), locator.evaluate(readText)]);
  const named = `"${label}"${state ? ` (${state})` : ""}`;
  let measured = colors;
  const problems = [];
  if (!measured) {
    const styles = await paintStyles(locator);
    const unsolid = solidColorProblems(styles);
    if (unsolid.length) return { label: named, problems: unsolid.map((problem) => `${named}: ${problem}`) };
    measured = solidColors(styles);
  }
  const needed = minimum ?? textContrastMinimum(text);
  const ratio = contrast(measured.foreground, measured.background);
  if (ratio < needed) {
    problems.push(
      `${named} must contrast at least ${needed}:1 with its background: ${cssColor(measured.foreground)} on ${cssColor(measured.background)} is ${ratio.toFixed(2)}:1`,
    );
  }
  return { label: named, ratio, minimum: needed, size: text.size, weight: text.weight, ...measured, problems };
}

// Runs in the browser: the ::placeholder color and opacity of a field.
function readPlaceholder(element) {
  const style = getComputedStyle(element, "::placeholder");
  return { color: style.color, opacity: Number(style.opacity) };
}

// Measures the contrast of a field's entered value, or with `placeholder`
// its placeholder, against the field's background. The placeholder
// opacity multiplies the color's alpha, as browsers paint it.
export async function inputTextContrast(locator, { placeholder = false } = {}) {
  const styles = await paintStyles(locator);
  const unsolid = solidColorProblems(styles);
  const state = placeholder ? "placeholder" : "entered value";
  if (unsolid.length) return textContrast(locator, { state });
  const colors = solidColors(styles);
  let foreground = colors.foreground;
  if (placeholder) {
    const pseudo = await locator.evaluate(readPlaceholder);
    const channels = resolvedColor(pseudo.color);
    foreground = composite([...channels.slice(0, 3), channels[3] * pseudo.opacity], colors.background);
  }
  return textContrast(locator, {
    state,
    minimum: TEXT_CONTRAST_MINIMUM,
    colors: { foreground, background: colors.background, fill: colors.fill },
  });
}
