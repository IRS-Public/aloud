// Waits for a page's paint to settle before aloud scans and photographs it.
//
// axe-core reads computed colors at the moment it runs. A CSS transition
// that is still running reports an in-between color, so a button fading from
// its initial style to its final one fails contrast at, say, 1.07:1 although
// it rests at 15:1. Chromium starts such transitions whenever styles change
// after the first style pass, as when a stylesheet or a class arrives late,
// so they are common just after load. aloud polls until the document has
// loaded and no finite animation or transition is running, for at most
// SETTLE_MAX_MS. Infinite animations, such as spinners, never finish and are
// not waited for. The result says whether the page settled and how long the
// wait was, and goes into the capture as evidence.
//
// The page function runs through `page.evaluate`, which both browsers offer.
// Safari's is synchronous (Apple Events), which is why this polls instead of
// awaiting `Animation.finished` in the page.

export const SETTLE_MAX_MS = 3000;
export const SETTLE_POLL_MS = 50;

// Runs in the browser: whether the document has loaded and how many finite
// animations and transitions are still running.
export function readPaintActivity() {
  // An engine without the Web Animations API has nothing aloud can wait on.
  const animations = typeof document.getAnimations === "function" ? document.getAnimations() : [];
  const running = animations.filter((animation) => {
    if (animation.playState !== "running") return false;
    const end = animation.effect?.getComputedTiming().endTime;
    return end !== Infinity;
  });
  return { loaded: document.readyState === "complete", running: running.length };
}

/**
 * Polls `page` until it has loaded and runs no finite animation, or until
 * `maxMs` has passed. Returns `{ settled, waitedMs }`, and on a timeout the
 * last reading as `loaded` and `running`.
 */
export async function settlePaint(page, {
  maxMs = SETTLE_MAX_MS,
  pollMs = SETTLE_POLL_MS,
  now = () => performance.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const start = now();
  for (;;) {
    const activity = await page.evaluate(readPaintActivity);
    const waitedMs = Math.round(now() - start);
    if (activity.loaded && activity.running === 0) return { settled: true, waitedMs };
    if (waitedMs >= maxMs) return { settled: false, waitedMs, loaded: activity.loaded, running: activity.running };
    await sleep(pollMs);
  }
}

// The problem with a recorded settle result, or null when it is well formed.
// Older evidence has no result; callers skip the check then.
export function paintSettleProblem(result) {
  if (result === null || typeof result !== "object" || Array.isArray(result)) return "paint settle result must be an object";
  if (typeof result.settled !== "boolean") return "paint settle result must say whether the page settled";
  if (!Number.isFinite(result.waitedMs) || result.waitedMs < 0) return "paint settle result must record the wait";
  return null;
}
