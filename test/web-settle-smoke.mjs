import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadConfig } from "../src/config.mjs";
import { readWebReport } from "../src/web/evidence.mjs";
import { captureWeb } from "../src/web/run.mjs";

// A button that rests at white on navy (about 16:1) but reaches that color
// through a 1.2 second transition started just after load, as when a class
// or stylesheet arrives late. Scanned mid-transition, axe reports a contrast
// failure that the page never has at rest.
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Late transition</title>
<style>button{font:16px system-ui;padding:12px;border:0;color:#a6acb7;background:#aab3c1;transition:color 1.2s linear,background-color 1.2s linear}
.ready button{color:#fff;background:#001c48}.spinner{width:10px;height:10px;animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(1turn)}}</style>
</head><body><main><h1>Continue</h1><button>Continue</button><div class="spinner" aria-hidden="true"></div></main>
<script>requestAnimationFrame(()=>requestAnimationFrame(()=>document.body.classList.add('ready')))</script></body></html>`;

test("axe runs after a late transition finishes, and an endless spinner does not hold it up", { timeout: 60000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "aloud-web-settle-"));
  const server = createServer((_req, res) => { res.setHeader("Content-Type", "text/html"); res.end(page); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const screens = join(dir, "screens.json");
  writeFileSync(screens, JSON.stringify([{ id: "settle", screens: [{ id: "late-transition", url: "/" }] }]));
  try {
    const cfg = loadConfig(undefined, { out: dir, web: { url, screens } });
    const report = await captureWeb(cfg, { flow: ["settle"] });
    const capture = readWebReport(report).screens["late-transition"];
    assert.equal(capture.paintSettle.settled, true, JSON.stringify(capture.paintSettle));
    assert.ok(capture.paintSettle.waitedMs >= 900, `waited ${capture.paintSettle.waitedMs} ms`);
    assert.ok(capture.paintSettle.waitedMs < 3000, "the infinite spinner must not be waited for");
    assert.equal(capture.axe.violations.find((rule) => rule.id === "color-contrast"), undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
