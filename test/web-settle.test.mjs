import assert from "node:assert/strict";
import test from "node:test";
import { paintSettleProblem, settlePaint, SETTLE_MAX_MS } from "../src/web/settle.mjs";

// A page whose readings come from a list, and a clock that only moves when
// settlePaint sleeps, so the tests never wait.
function fakes(readings) {
  let time = 0, index = 0;
  return {
    page: { evaluate: async () => readings[Math.min(index++, readings.length - 1)] },
    now: () => time,
    sleep: async (ms) => { time += ms; },
    polls: () => index,
  };
}

test("returns at once when the page has loaded and nothing is running", async () => {
  const f = fakes([{ loaded: true, running: 0 }]);
  assert.deepEqual(await settlePaint(f.page, f), { settled: true, waitedMs: 0 });
  assert.equal(f.polls(), 1);
});

test("waits out a running transition and a document still loading", async () => {
  const f = fakes([{ loaded: false, running: 0 }, { loaded: true, running: 2 }, { loaded: true, running: 1 }, { loaded: true, running: 0 }]);
  assert.deepEqual(await settlePaint(f.page, { ...f, pollMs: 50 }), { settled: true, waitedMs: 150 });
});

test("gives up at the bound and records the last reading", async () => {
  const f = fakes([{ loaded: true, running: 1 }]);
  const result = await settlePaint(f.page, f);
  assert.equal(result.settled, false);
  assert.ok(result.waitedMs >= SETTLE_MAX_MS);
  assert.equal(result.running, 1);
  assert.equal(result.loaded, true);
  assert.equal(paintSettleProblem(result), null);
});

test("a recorded settle result must be well formed", () => {
  assert.equal(paintSettleProblem({ settled: true, waitedMs: 12 }), null);
  assert.match(paintSettleProblem(null), /object/);
  assert.match(paintSettleProblem({ waitedMs: 1 }), /whether/);
  assert.match(paintSettleProblem({ settled: true, waitedMs: -1 }), /wait/);
});
