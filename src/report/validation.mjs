import { validateScreenId } from "../screen-id.mjs";
import {
  RECLASSIFIED,
  RULES,
  splitReclassified,
  validateFindingRule,
  validateGatingRuleIds,
} from "../rules/catalog.mjs";
import { keepAccepted, validateAccepted } from "./accepted.mjs";
import { validateProvenance, validateSummaryProvenance } from "../provenance.mjs";

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isRuleId = (value) => typeof value === "string" && value.trim().length > 0;

// Validate persisted summaries without changing the walker's accepted values.
export function validateGate(gate, field, { platform } = {}) {
  if (!isRecord(gate)) throw new Error(`${field} must be an object`);
  if (!Number.isSafeInteger(gate.errors) || gate.errors < 0) {
    throw new Error(`${field}.errors must be a non-negative safe integer`);
  }
  if (!Array.isArray(gate.ruleIds) || !gate.ruleIds.every(isRuleId) ||
      new Set(gate.ruleIds).size !== gate.ruleIds.length) {
    throw new Error(`${field}.ruleIds must be an array of unique non-empty strings`);
  }
  if ((gate.errors === 0) !== (gate.ruleIds.length === 0) || gate.ruleIds.length > gate.errors) {
    throw new Error(`${field}.ruleIds must agree with the error count`);
  }
  validateGatingRuleIds(gate.ruleIds, { platform, field });
  return gate;
}

// Validate a baseline as written, then return it in the current rule
// classification. Baselines written before a reclassification (see
// RECLASSIFIED in src/rules/catalog.mjs) list ids that are now report-only
// warnings. Those ids leave the entry, and the entry keeps the old count
// less one per retired id: the most the other rules could have had (see
// splitReclassified). An unchanged app so still passes, the ratchet keeps
// holding every other rule, and a screen that now trips the successor rule
// fails as a new rule id.
// `migrated` lists each changed screen with its old and new allowance, for
// a note to the user; the input is not modified.
//
// An entry may also list the reasons its errors are accepted (see
// src/report/accepted.mjs). Each must name one of the entry's rule ids as
// written; a reason for a reclassified id leaves the entry along with it.
export function readBaseline(baseline, field = "baseline", { platform } = {}) {
  if (!isRecord(baseline)) throw new Error(`${field} must be an object keyed by screen id`);
  const current = {};
  const migrated = [];
  let inferred = platform ?? null;
  for (const [screen, gate] of Object.entries(baseline)) {
    validateScreenId(screen, `${field} screen id`);
    const context = `${field} screen "${screen}"`;
    validateGate(gate, context, { platform: inferred ?? undefined });
    if (!inferred && gate.ruleIds.length) inferred = RULES[gate.ruleIds[0]].platform;
    if (gate.accepted !== undefined) validateAccepted(gate.accepted, gate.ruleIds, `${context}.accepted`);
    const { errors, ruleIds, retired } = splitReclassified(gate);
    const { accepted: written, ...rest } = gate;
    const { kept } = keepAccepted(written, ruleIds);
    current[screen] = { ...rest, errors, ruleIds, ...(kept.length ? { accepted: kept } : {}) };
    if (retired.length) migrated.push({ screen, retired, was: gate.errors, now: errors });
  }
  return { baseline: current, migrated, platform: inferred };
}

// The migrated baseline alone, for callers that need no note.
export function validateBaseline(baseline, field = "baseline", options = {}) {
  return readBaseline(baseline, field, options).baseline;
}

// One line naming the screens readBaseline migrated and what each entry
// now allows, or "" when none were migrated.
export function migrationNote(migrated, field = "baseline", advice = "Run `aloud baseline` to rewrite the file.") {
  if (!migrated.length) return "";
  const ids = [...new Set(migrated.flatMap(({ retired }) => retired))];
  const allowances = migrated.map(({ screen, was, now }) => `${screen} ${was} -> ${now}`).join(", ");
  return `note: ${field} lists ${ids.join(", ")} as gating error(s) on ${migrated.length} screen(s) ` +
    `(${migrated.map(({ screen }) => screen).join(", ")}); ` +
    `${ids.map((id) => RECLASSIFIED[id].change).join("; ")}. ` +
    "Each entry now allows its old count less one error per retired rule id, " +
    `the most the remaining rules could have had (${allowances}). ${advice}`;
}

export function validateTreeReport(report, field = "tree report", { platform } = {}) {
  if (!isRecord(report)) throw new Error(`${field} must be an object`);
  validateScreenId(report.screen, `${field}.screen`);
  const context = `${report.screen}: ${field}`;
  const gate = validateGate(
    report.gate,
    `${report.screen}: no completed tree checks with invalid ${field}.gate`,
    { platform },
  );
  if (!Array.isArray(report.violations)) throw new Error(`${context}.violations must be an array`);
  let inferred = platform ?? (gate.ruleIds.length ? RULES[gate.ruleIds[0]].platform : null);
  const errors = [];
  const severitiesByRule = new Map();
  const retiredErrors = new Set();
  for (const [index, violation] of report.violations.entries()) {
    if (!isRecord(violation) || !isRuleId(violation.ruleId) ||
        !["error", "warn"].includes(violation.severity)) {
      throw new Error(`${context}.violations[${index}] needs a non-empty ruleId and severity error or warn`);
    }
    const rulePlatform = validateFindingRule(violation.ruleId, violation.severity, {
      platform: inferred ?? undefined,
      field: `${context}.violations[${index}]`,
    });
    if (!inferred) inferred = rulePlatform;
    if (!severitiesByRule.has(violation.ruleId)) severitiesByRule.set(violation.ruleId, new Set());
    severitiesByRule.get(violation.ruleId).add(violation.severity);
    if (violation.severity === "error") {
      errors.push(violation);
      if (Object.hasOwn(RECLASSIFIED, violation.ruleId)) retiredErrors.add(violation.ruleId);
    }
  }
  for (const oldId of retiredErrors) {
    if (severitiesByRule.get(oldId).size > 1) {
      throw new Error(
        `${context}: mixes legacy error and current warning severities for reclassified rule "${oldId}"`,
      );
    }
    const { successor } = RECLASSIFIED[oldId];
    if (severitiesByRule.has(successor)) {
      throw new Error(
        `${context}: cannot mix legacy reclassified error "${oldId}" with its successor "${successor}"`,
      );
    }
  }
  const ruleIds = new Set(errors.map((violation) => violation.ruleId));
  if (gate.errors !== errors.length || gate.ruleIds.length !== ruleIds.size ||
      !gate.ruleIds.every((rule) => ruleIds.has(rule))) {
    throw new Error(`${context}.gate does not match the error findings in violations`);
  }
  return report;
}

// The platform implied by one validated tree report, or null when the report
// has no platform-specific evidence (e.g. a clean screen with no findings).
export function treeReportPlatform(report) {
  if (report.androidAtf !== undefined || report.treeSource === "accessibility-node-info") return "Android";
  if (report.appleAudit !== undefined) return "iOS";
  const first = report.violations?.[0]?.ruleId ?? report.gate?.ruleIds?.[0];
  return first && Object.hasOwn(RULES, first) ? RULES[first].platform : null;
}

// A tree report written before a reclassification carries the retired ids
// as errors. Its findings cannot say whether the successor rule would fire
// (a 30dp target failed the old 48dp rule and meets 2.5.8; a 20dp one
// fails both), so the report is read in the current classification with
// the affected criteria marked unchecked: the findings become the warnings
// the catalog now says they are, the gate drops them, and callers refuse
// to gate or baseline the screen and leave those criteria unevaluated.
// Reports with no retired error findings come back unchanged. Call after
// validateTreeReport.
export function migrateTreeReport(report) {
  const stale = report.violations.filter((v) =>
    v.severity === "error" && Object.hasOwn(RECLASSIFIED, v.ruleId));
  if (stale.length === 0) return { report, uncheckedCriteria: [], retired: [] };
  const violations = report.violations.map((v) => {
    if (!stale.includes(v)) return v;
    const { wcag, criteria, ...rest } = v;
    const rule = RULES[v.ruleId];
    return {
      ...rest,
      ...(rule.criteria.length ? { wcag: rule.criteria[0] } : {}),
      ...(criteria !== undefined ? { criteria: [...rule.criteria] } : {}),
      severity: rule.severity,
    };
  });
  const retired = [...new Set(stale.map((v) => v.ruleId))];
  const errors = violations.filter((v) => v.severity === "error");
  const gate = { errors: errors.length, ruleIds: report.gate.ruleIds.filter((id) => !retired.includes(id)) };
  const uncheckedCriteria = [...new Set(retired.flatMap((id) => RECLASSIFIED[id].was.criteria))];
  return { report: { ...report, violations, gate }, uncheckedCriteria, retired };
}

// Findings as the rules produced them before the reclassifications: the
// successor rules did not exist, and the reclassified ids carried their
// old severity and criteria. Used to check an old Android ATF tree report
// against findings recomputed from its raw native evidence; the recomputed
// findings, in the current classification, then replace it. Details and
// element text are unchanged by the reclassification, so they must match.
export function beforeReclassification(violations) {
  const successors = new Set(Object.values(RECLASSIFIED).map((entry) => entry.successor));
  return violations
    .filter((v) => !successors.has(v.ruleId))
    .map((v) => {
      if (!Object.hasOwn(RECLASSIFIED, v.ruleId)) return v;
      const { was } = RECLASSIFIED[v.ruleId];
      return { ...v, wcag: was.criteria[0], criteria: [...was.criteria], severity: was.severity };
    });
}

// The provenance a persisted evidence file (a per-screen tree or
// transcript report) records, validated, or undefined for a file written
// before evidence carried provenance. Such files keep working; report.mjs
// decides whether they may be combined with newer ones.
export function readEvidenceProvenance(report, file) {
  if (!isRecord(report) || report.provenance === undefined) return undefined;
  return validateProvenance(report.provenance, `${file} provenance`);
}

// The provenance a summary.json records (src/provenance.mjs: one record,
// or the mixed form --allow-mixed writes), validated, or undefined for a
// summary written before summaries carried provenance.
export function readSummaryProvenance(summary, field = "summary") {
  if (!isRecord(summary) || summary.provenance === undefined) return undefined;
  return validateSummaryProvenance(summary.provenance, `${field} provenance`);
}

// A report dir holds one tree report and one transcript per screen: the
// walkers write `<screen>.tree.json` and `<screen>.transcript.json`. A
// second file naming the same screen (a copied or renamed report, or two
// report dirs merged into one) would otherwise replace the first, so
// whichever file sorts last would decide the gate and the baseline.
// `claims` is one Map per kind of file; a repeated screen throws, naming
// both files. A tree report and a transcript for one screen are different
// kinds, and still combine.
export function claimScreen(claims, screen, file, kind) {
  const earlier = claims.get(screen);
  if (earlier !== undefined) {
    throw new Error(
      `${earlier} and ${file} are both a ${kind} for screen "${screen}" — ` +
        "a report dir holds one per screen; remove the file that does not belong to this run",
    );
  }
  claims.set(screen, file);
}
