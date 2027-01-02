// Someone changes only the day of a finished date, from 28 to 15, then
// leaves the field and comes back to it. The same keys go to a field that
// rewrites its value on every key and to one that waits until you leave.
// `heard` is in what both screen readers say on the way back: the wrong year
// of the first field is heard only then.
export const TYPING_KEYS = ["Tab", "ArrowRight", ...Array(7).fill("ArrowLeft"), "Backspace", "Backspace", "1", "5", "Tab", "Shift+Tab"];
export const TYPING_FIELDS = [
  { id: "typing-rewrites", start: "#start-typing", field: "#rewrites-while-typing", value: "04 / 21 / 9715", heard: "9715" },
  { id: "typing-waits", start: "#start-leaving", field: "#rewrites-on-leaving", value: "04 / 15 / 1979", heard: "1979" },
];

// The fields as aloud web scenarios. Every typed digit is read back, in the
// wrong place or not.
export const typingScreens = (url) => TYPING_FIELDS.map(({ id, start, field, heard }) => ({
  id,
  url,
  steps: [
    { action: "click", selector: start },
    ...TYPING_KEYS.map((key, i) => {
      const step = { action: "press", key };
      if (i === 0) step.expect = { focused: field };
      if (/^\d$/.test(key)) step.expect = { focused: field, speechIncludes: key };
      if (key === "Shift+Tab") step.expect = { focused: field, speechIncludes: heard };
      return step;
    }),
  ],
}));
