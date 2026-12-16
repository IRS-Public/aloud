/**
 * Cross-stage enforcement of src/rules/catalog.mjs across persisted tree
 * reports, baselines, report aggregation, and OpenACR drafts.
 *
 * The rule catalog is the single source of truth for rule ids, severities,
 * platforms, and reclassifications. Persisted evidence that disagrees with it
 * must fail closed in report, baseline, and OpenACR rather than passing a
 * screen silently or dropping a known failure. Device-free.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { validateAccepted } from "../src/report/accepted.mjs";
import { mergeBaseline } from "../src/report/baseline-merge.mjs";
import { readBaseline, validateTreeReport } from "../src/report/validation.mjs";
import { buildAloudAcr, normalizeAudit } from "../src/acr/from-aloud.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ANDROID_ERR = "native-interactive-unlabeled";
const ANDROID_SIZE = "native-target-size-minimum";
const ANDROID_OLD = "native-touch-target-small";
const ANDROID_WARN = "native-duplicate-speakable";
const IOS_ERR = "ios-interactive-unlabeled";
const IOS_SIZE = "ios-target-size-minimum";
const IOS_OLD = "ios-touch-target-small";
const IOS_WARN = "ios-toggle-raw-value";

const clean = { errors: 0, ruleIds: [] };
const finding = (ruleId, severity = "error") => ({ ruleId, severity });
const tree = (overrides = {}) => ({
  screen: "home",
  violations: [finding(ANDROID_ERR)],
  gate: { errors: 1, ruleIds: [ANDROID_ERR] },
  ...overrides,
});

function fixture(t, { dirName = "android", reports = [tree()], transcripts = [], baseline = { home: clean } } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "aloud-catalog-enforce-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const out = join(cwd, dirName);
  mkdirSync(out, { recursive: true });
  reports.forEach((report, index) => {
    writeFileSync(join(out, `${index}.tree.json`), JSON.stringify(report));
  });
  transcripts.forEach((tr, index) => {
    writeFileSync(join(out, `${index}.transcript.json`), JSON.stringify(tr));
  });
  const baselinePath = join(cwd, "baseline.json");
  if (baseline !== undefined) {
    writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  }
  const readBaselineFile = () => (existsSync(baselinePath) ? readFileSync(baselinePath, "utf8") : null);
  const run = (command, extra = []) =>
    spawnSync(
      process.execPath,
      [
        join(ROOT, "bin/aloud.mjs"),
        command,
        ...(command === "report" ? ["--dir", out] : [out]),
        "--baseline",
        baselinePath,
        "--out",
        join(cwd, "config"),
        ...extra,
      ],
      { cwd, encoding: "utf8", env: { ...process.env, ALOUD_CONFIG: "" } },
    );
  return { cwd, out, baselinePath, readBaselineFile, run };
}

function assertRejectsReportAndBaseline(f, pattern) {
  const before = f.readBaselineFile();
  const gated = f.run("report", ["--gate"]);
  assert.equal(gated.status, 1, `expected report --gate failure:\n${gated.stdout}${gated.stderr}`);
  assert.doesNotMatch(gated.stdout, /508 gate passed/);
  assert.equal(existsSync(join(f.out, "summary.json")), false);
  assert.equal(existsSync(join(f.out, "index.html")), false);
  if (pattern) assert.match(gated.stderr, pattern);

  const baseline = f.run("baseline");
  assert.equal(baseline.status, 1, `expected baseline failure:\n${baseline.stdout}${baseline.stderr}`);
  assert.equal(f.readBaselineFile(), before);
  if (pattern) assert.match(baseline.stderr, pattern);
}

describe("persisted tree reports enforce catalog rule ids and severities", () => {
  for (const [label, dirName, ruleId] of [
    ["Android unlabeled interactive rule", "android", ANDROID_ERR],
    ["Android 2.5.8 target size rule", "android", ANDROID_SIZE],
    ["iOS unlabeled image rule", "ios", "ios-image-unlabeled"],
  ]) {
    it(`rejects ${label} downgraded to warn in report, report --no-gate, and baseline`, (t) => {
      const f = fixture(t, {
        dirName,
        reports: [tree({ violations: [finding(ruleId, "warn")], gate: clean })],
        baseline: { home: clean },
      });
      assertRejectsReportAndBaseline(f, new RegExp(ruleId));

      // Even without --gate, summary.json must not be written: otherwise
      // `aloud openacr --report` would report zero violations for the criterion.
      const ungated = f.run("report");
      assert.equal(ungated.status, 1, `expected ungated report failure:\n${ungated.stdout}${ungated.stderr}`);
      assert.equal(existsSync(join(f.out, "summary.json")), false);
    });
  }

  it("rejects report-only warning rules promoted to error in tree reports", (t) => {
    for (const [dirName, warnRule] of [
      ["android", ANDROID_WARN],
      ["ios", IOS_WARN],
    ]) {
      const f = fixture(t, {
        dirName,
        reports: [tree({ violations: [finding(warnRule, "error")], gate: { errors: 1, ruleIds: [warnRule] } })],
        baseline: { home: { errors: 1, ruleIds: [warnRule] } },
      });
      assertRejectsReportAndBaseline(f, new RegExp(warnRule));
    }
  });

  it("rejects unknown rule ids in tree reports as error or warn", (t) => {
    for (const [severity, gate] of [
      ["error", { errors: 1, ruleIds: ["native-made-up-rule"] }],
      ["warn", clean],
    ]) {
      const f = fixture(t, {
        reports: [tree({ violations: [finding("native-made-up-rule", severity)], gate })],
        baseline: { home: gate },
      });
      assertRejectsReportAndBaseline(f, /native-made-up-rule/);
    }
  });

  it("still accepts current guideline warnings alongside their successor error", (t) => {
    const f = fixture(t, {
      reports: [
        tree({
          violations: [finding(ANDROID_SIZE, "error"), finding(ANDROID_OLD, "warn"), finding(ANDROID_WARN, "warn")],
          gate: { errors: 1, ruleIds: [ANDROID_SIZE] },
        }),
      ],
      baseline: { home: { errors: 1, ruleIds: [ANDROID_SIZE] } },
    });
    const gated = f.run("report", ["--gate"]);
    assert.equal(gated.status, 0, gated.stdout + gated.stderr);
    assert.match(gated.stdout, /508 gate passed/);
  });
});

describe("baselines enforce catalog rule ids and accepted rules", () => {
  for (const [name, dirName, ruleId, pattern] of [
    ["unknown rule id", "android", "native-made-up-rule", /native-made-up-rule/],
    ["prototype property name", "android", "constructor", /constructor/],
    ["report-only Android warning rule", "android", ANDROID_WARN, /report-only warning/],
    ["report-only iOS warning rule", "ios", IOS_WARN, /report-only warning/],
  ]) {
    it(`rejects ${name} in readBaseline, report --gate, and aloud baseline`, (t) => {
      const badBaseline = { home: { errors: 1, ruleIds: [ruleId] } };
      assert.throws(() => readBaseline(badBaseline), pattern);

      const f = fixture(t, {
        dirName,
        reports: [tree({ violations: [], gate: clean })],
        baseline: badBaseline,
      });
      assertRejectsReportAndBaseline(f, pattern);
    });
  }

  it("rejects report-only warning rules in validateAccepted", () => {
    assert.throws(
      () =>
        validateAccepted(
          [{ ruleId: ANDROID_WARN, kind: "accepted-risk", summary: "Repeated labels in a list" }],
          [ANDROID_WARN],
          "home.accepted",
        ),
      /report-only warning/,
    );
  });
});

describe("cross-platform rule and evidence consistency across report and baseline", () => {
  it("rejects a single tree report mixing Android and iOS rules", () => {
    assert.throws(
      () =>
        validateTreeReport(
          tree({
            violations: [finding(ANDROID_ERR, "error"), finding(IOS_ERR, "error")],
            gate: { errors: 2, ruleIds: [ANDROID_ERR, IOS_ERR] },
          }),
        ),
      /iOS|Android/,
    );
    assert.throws(
      () =>
        validateTreeReport(
          tree({
            violations: [finding(ANDROID_ERR, "error"), finding(IOS_WARN, "warn")],
            gate: { errors: 1, ruleIds: [ANDROID_ERR] },
          }),
        ),
      /iOS|Android/,
    );
  });

  it("rejects a baseline mixing Android and iOS rule ids across screens", (t) => {
    const mixed = {
      home: { errors: 1, ruleIds: [ANDROID_ERR] },
      pay: { errors: 1, ruleIds: [IOS_ERR] },
    };
    assert.throws(() => readBaseline(mixed), /iOS|Android/);

    const f = fixture(t, {
      dirName: "run",
      reports: [tree({ violations: [], gate: clean })],
      baseline: mixed,
    });
    assertRejectsReportAndBaseline(f, /iOS|Android/);
  });

  it("rejects Android evidence in an ios report dir and iOS evidence in an android report dir", (t) => {
    const iosDirWithAndroidTree = fixture(t, {
      dirName: "ios",
      reports: [tree({ violations: [finding(ANDROID_ERR)], gate: { errors: 1, ruleIds: [ANDROID_ERR] } })],
      baseline: { home: { errors: 1, ruleIds: [ANDROID_ERR] } },
    });
    assertRejectsReportAndBaseline(iosDirWithAndroidTree, /Android/);

    const androidDirWithIosTree = fixture(t, {
      dirName: "android",
      reports: [tree({ violations: [finding(IOS_ERR)], gate: { errors: 1, ruleIds: [IOS_ERR] } })],
      baseline: { home: { errors: 1, ruleIds: [IOS_ERR] } },
    });
    assertRejectsReportAndBaseline(androidDirWithIosTree, /iOS/);

    const iosDirWithTalkBack = fixture(t, {
      dirName: "ios",
      reports: [tree({ violations: [], gate: clean })],
      transcripts: [{ screen: "home", source: "talkback", transcript: ["Home"] }],
      baseline: { home: clean },
    });
    const r = iosDirWithTalkBack.run("report", ["--gate"]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /Android|talkback/i);
  });

  it("rejects an opposite-platform baseline even when the new run has zero errors or uses --prune", (t) => {
    const f = fixture(t, {
      dirName: "ios",
      reports: [tree({ violations: [], gate: clean })],
      baseline: { other: { errors: 1, ruleIds: [ANDROID_OLD] } },
    });
    assertRejectsReportAndBaseline(f, /Android/);

    const before = f.readBaselineFile();
    const pruned = f.run("baseline", ["--prune"]);
    assert.equal(pruned.status, 1, pruned.stdout + pruned.stderr);
    assert.equal(f.readBaselineFile(), before);
  });

  it("rejects mixed platforms inside a neutral report dir and neutral dir vs opposite baseline", (t) => {
    const mixedTrees = fixture(t, {
      dirName: "run",
      reports: [
        tree({ screen: "a", violations: [finding(ANDROID_ERR)], gate: { errors: 1, ruleIds: [ANDROID_ERR] } }),
        tree({ screen: "b", violations: [finding(IOS_ERR)], gate: { errors: 1, ruleIds: [IOS_ERR] } }),
      ],
      baseline: { a: { errors: 1, ruleIds: [ANDROID_ERR] }, b: { errors: 1, ruleIds: [IOS_ERR] } },
    });
    assertRejectsReportAndBaseline(mixedTrees, /iOS|Android/);

    // Even a warning-only Android finding identifies the dir as Android and
    // must refuse an iOS baseline.
    const warnVsIosBaseline = fixture(t, {
      dirName: "run",
      reports: [tree({ screen: "home", violations: [finding(ANDROID_WARN, "warn")], gate: clean })],
      baseline: { home: clean, other: { errors: 1, ruleIds: [IOS_ERR] } },
    });
    assertRejectsReportAndBaseline(warnVsIosBaseline, /iOS|Android/);

    // A neutral dir holding consistent iOS evidence with an explicit iOS
    // baseline still passes.
    const consistentIos = fixture(t, {
      dirName: "app_ios",
      reports: [tree({ screen: "home", violations: [finding(IOS_ERR)], gate: { errors: 1, ruleIds: [IOS_ERR] } })],
      transcripts: [{ screen: "home", source: "computed-voiceover", transcript: ["Home"] }],
      baseline: { home: { errors: 1, ruleIds: [IOS_ERR] } },
    });
    assert.equal(consistentIos.run("report", ["--gate"]).status, 0);
    assert.equal(consistentIos.run("baseline").status, 0);
  });

  it("rejects Apple audit evidence in an Android report dir and Android trees paired with iOS transcripts", (t) => {
    const appleInAndroid = fixture(t, {
      dirName: "android",
      reports: [
        tree({
          violations: [],
          gate: clean,
          appleAudit: { status: "completed", issues: [] },
        }),
      ],
      baseline: { home: clean },
    });
    assertRejectsReportAndBaseline(appleInAndroid, /Apple audit.*iOS/);

    const treeVsTranscript = fixture(t, {
      dirName: "run",
      reports: [tree({ violations: [finding(ANDROID_ERR)], gate: { errors: 1, ruleIds: [ANDROID_ERR] } })],
      transcripts: [{ screen: "home", source: "computed-voiceover", transcript: ["Home"] }],
      baseline: { home: { errors: 1, ruleIds: [ANDROID_ERR] } },
    });
    const res = treeVsTranscript.run("report", ["--gate"]);
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(res.stderr, /iOS|Android/);
    assert.equal(existsSync(join(treeVsTranscript.out, "summary.json")), false);
  });

  it("warns and ignores a wrong-platform baseline without --gate, while failing with --gate", (t) => {
    const f = fixture(t, {
      dirName: "run",
      reports: [tree({ violations: [finding(ANDROID_ERR)], gate: { errors: 1, ruleIds: [ANDROID_ERR] } })],
      baseline: { other: { errors: 1, ruleIds: [IOS_ERR] } },
    });
    const ungated = f.run("report");
    assert.equal(ungated.status, 0, ungated.stdout + ungated.stderr);
    assert.match(ungated.stderr, /ignoring the baseline.*iOS.*Android/);

    const gated = f.run("report", ["--gate"]);
    assert.equal(gated.status, 1, gated.stdout + gated.stderr);
    assert.match(gated.stderr, /iOS.*Android/);
  });

  it("rejects merging opposite-platform gates in mergeBaseline directly", () => {
    assert.throws(
      () =>
        mergeBaseline(
          { other: { errors: 1, ruleIds: [IOS_ERR] } },
          { home: { errors: 1, ruleIds: [ANDROID_ERR] } },
        ),
      /Android|iOS/,
    );
  });
});

describe("reclassified and successor rule contradictions across report, baseline, and OpenACR", () => {
  it("rejects a tree report combining a legacy reclassified error with its successor or current warn", (t) => {
    const withSuccessor = fixture(t, {
      reports: [
        tree({
          violations: [finding(ANDROID_OLD, "error"), finding(ANDROID_SIZE, "error")],
          gate: { errors: 2, ruleIds: [ANDROID_OLD, ANDROID_SIZE] },
        }),
      ],
      baseline: { home: { errors: 2, ruleIds: [ANDROID_OLD, ANDROID_SIZE] } },
    });
    assertRejectsReportAndBaseline(withSuccessor, /native-touch-target-small.*native-target-size-minimum/);

    const mixedSeverity = fixture(t, {
      reports: [
        tree({
          violations: [finding(ANDROID_OLD, "error"), finding(ANDROID_OLD, "warn")],
          gate: { errors: 1, ruleIds: [ANDROID_OLD] },
        }),
      ],
      baseline: { home: { errors: 1, ruleIds: [ANDROID_OLD] } },
    });
    assertRejectsReportAndBaseline(mixedSeverity, /native-touch-target-small/);
  });

  it("rejects a baseline combining a reclassified rule with its successor in report, baseline, and OpenACR", (t) => {
    for (const [platform, oldId, newId] of [
      ["android", ANDROID_OLD, ANDROID_SIZE],
      ["ios", IOS_OLD, IOS_SIZE],
    ]) {
      const bad = { home: { errors: 2, ruleIds: [oldId, newId] } };
      assert.throws(() => readBaseline(bad), new RegExp(`${oldId}.*${newId}`));

      const f = fixture(t, {
        dirName: platform,
        reports: [tree({ violations: [], gate: clean })],
        baseline: bad,
      });
      assertRejectsReportAndBaseline(f, new RegExp(`${oldId}.*${newId}`));

      assert.throws(
        () =>
          buildAloudAcr({
            [platform]: normalizeAudit(bad),
            appName: "Example App",
            productVersion: "1.0.0",
            date: "2026-12-16",
          }),
        new RegExp(`${oldId}.*${newId}`),
      );
    }
  });

  it("rejects OpenACR summaries that mark 2.5.8 unchecked while also failing the 2.5.8 successor rule", () => {
    assert.throws(
      () =>
        buildAloudAcr({
          android: normalizeAudit({
            screens: {
              home: { errors: 1, ruleIds: [ANDROID_SIZE], uncheckedCriteria: ["2.5.8"] },
            },
          }),
          appName: "Example App",
          productVersion: "1.0.0",
          date: "2026-12-16",
        }),
      /2\.5\.8|native-target-size-minimum/,
    );
  });

  it("keeps a known 2.5.8 failure failing in OpenACR when another screen is stale from before reclassification", () => {
    const acr = buildAloudAcr({
      android: normalizeAudit({
        pay: { errors: 1, ruleIds: [ANDROID_SIZE] },
        legacy: { errors: 1, ruleIds: [ANDROID_OLD] },
      }),
      appName: "Example App",
      productVersion: "1.0.0",
      date: "2026-12-16",
    });
    const c258 = acr.chapters.success_criteria_level_aa.criteria.find((c) => c.num === "2.5.8").components[0].adherence;
    assert.equal(c258.level, "partially-supports");
    assert.match(c258.notes, /Android pay: native-target-size-minimum/);
    assert.match(c258.notes, /Evidence on 1 Android screens predates the current rules/);
  });
});
