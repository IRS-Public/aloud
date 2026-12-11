// Color math for web paint checks: parse a resolved CSS color, put a
// translucent color over its background, and calculate the WCAG relative
// luminance and contrast ratio. Pure functions with no browser. Page
// measurements and the USWDS accessibility harness use them, so both
// calculate one ratio for the same two colors.

// WCAG 2.2 contrast minimums.
// 1.4.3 Contrast (Minimum): text and images of text.
export const TEXT_CONTRAST_MINIMUM = 4.5;
// 1.4.3 for large-scale text: at least 24px, or at least 18.66px and bold.
export const LARGE_TEXT_CONTRAST_MINIMUM = 3;
// 1.4.11 Non-text Contrast: component boundaries, state indicators, focus
// rings and meaningful graphics against their adjacent colors.
export const NON_TEXT_CONTRAST_MINIMUM = 3;
// 1.4.1 Use of Color, technique G183: two colors whose relative luminances
// differ by 3:1 can be told apart without their hue.
export const LIGHTNESS_DIFFERENCE_MINIMUM = 3;

// [red, green, blue, alpha] from a resolved sRGB color such as
// getComputedStyle returns: "rgb(1, 2, 3)", "rgba(1, 2, 3, 0.5)" or
// "rgb(1 2 3 / 0.5)". Channels are 0 to 255 and alpha is 0 to 1. Any other
// text throws: a named color, a hex value or another color space is not
// resolved, and a ratio from a guessed color is not evidence.
export function rgb(value) {
  const parts = String(value)
    .match(/^rgba?\(([^)]+)\)$/)?.[1]
    .split(/[, /]+/)
    .filter(Boolean)
    .map(Number);
  if (!parts || parts.length < 3 || parts.length > 4 || parts.some((part) => !Number.isFinite(part))) {
    throw new Error(`Expected a resolved sRGB color, received ${value}`);
  }
  return [...parts.slice(0, 3), parts[3] ?? 1];
}

// The opaque [red, green, blue] that `foreground` ([r, g, b, alpha]) paints
// over the opaque `background` ([r, g, b]).
export function composite(foreground, background) {
  const alpha = foreground[3] ?? 1;
  return foreground.slice(0, 3).map((channel, index) => channel * alpha + background[index] * (1 - alpha));
}

// The WCAG relative luminance of an opaque [red, green, blue] color.
export const luminance = (channels) =>
  channels
    .slice(0, 3)
    .map((channel) => channel / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);

// The WCAG contrast ratio of two opaque colors, from 1 to 21. The order of
// the two colors has no effect.
export function contrast(first, second) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

// A color as CSS text, "rgb(r, g, b)", with rounded channels, for messages.
export const cssColor = (color) => `rgb(${color.slice(0, 3).map((channel) => Math.round(channel)).join(", ")})`;
