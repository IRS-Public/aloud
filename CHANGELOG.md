# Changelog

All notable changes to `@irs-public/aloud`. Versions follow
[semantic versioning](https://semver.org/); while the version is 0.x, a
minor release may change output. Changes that can alter an existing
adopter's results are listed under "Behavior changes".

## Unreleased

### Behavior changes

- **Persisted tree reports and baselines are validated against the rule catalog.**
  `aloud report` and `aloud baseline` previously checked only that a tree
  report's error count matched its own findings, without consulting
  `src/rules/catalog.mjs`. A catalog error downgraded to `warn` passed the
  gate and wrote a zero-error baseline; unknown rules, report-only warnings,
  cross-platform mixes, and legacy reclassified rules paired with their
  successor also passed and could drop a 2.5.8 failure in `aloud openacr`.
  Both commands now enforce catalog rule ids, severities, single-platform
  consistency, and reclassification consistency across tree reports and
  baselines, and `aloud openacr` rejects contradictory reclassified/unchecked
  entries instead of dropping failures (#72).

- **Two evidence files for one screen are an error.** `aloud report` and
  `aloud baseline` keyed each `*.tree.json` by its `screen` field and let
  the file that sorted last replace the earlier one, so a copied or renamed
  report, or two report dirs merged into one, could hide a failing report
  behind a clean one. Both commands now fail and name the two files and the
  screen, and `aloud baseline` writes nothing. `aloud report` does the same
  for two `*.transcript.json` files. A tree report and a transcript for one
  screen still combine, under any file names (#69).
- **The mouse pointer no longer follows VoiceOver's cursor.** Guidepup's
  VoiceOver preferences make the pointer follow the cursor, where Apple's
  default ignores it, so a web page under test received mouse events that
  no user with default settings causes. A list that takes focus on hover
  (the USWDS combo box and time picker) took it while VoiceOver typed, and
  later keys were lost. `startVoiceOver` now starts VoiceOver with
  `SCRConfigurationCursorTrackingMToVO: 0` beside hints off
  (`VOICEOVER_SETTINGS`).

## 0.2.1 (2026-12-03)

### Packaging

- **The README tells how to install.** A new "Install" section gives the
  install command, lists the optional web peers, and the demo runs with
  `npx -p github:IRS-Public/aloud aloud demo`.

## 0.2.0 (2026-12-03)

aloud becomes a shared Section 508 evidence -> OpenACR engine: its own
native audits and other tools (such as the USWDS accessibility harness)
build drafts through one findings contract and one level policy.

### Behavior changes

- **aloud web moves VoiceOver's cursor off the web content area.** Before
  each VoiceOver step it reads the item under the cursor and VoiceOver's
  last phrase and, when either names the web content area while an element
  has focus, moves the cursor to keyboard focus with VoiceOver's own
  command. A cursor still on the area afterwards fails the step. The
  library commands do this only when given a `{ focus }` option. New
  exports `onWebArea`, `voiceOverCursor` and `alignVoiceOverCursor`;
  `captureContext` adds `cursorMove` when the cursor was moved.
- **VoiceOver's pass-next-key command settles and returns its capture.**
  `voiceOverPassNextKey` lets pending speech finish first, as every other
  command does, and returns the speech captured around VoiceOver's
  ignore-next-key command, with `captureContext`, where it returned
  nothing before.
- **A silent VoiceOver capture waits for late speech.** When a command's
  capture holds only the phrase its settle left, Guidepup's repeat of a
  capture that heard nothing, `voiceOverCommand` polls VoiceOver's last
  phrase for up to three seconds more and, once a new phrase arrives, until
  a quiet second, and returns the late speech alone, cleaned as Guidepup
  cleans the phrases it captures (AppleScript's "missing value" is no
  speech). Such a command takes up to three seconds longer; a command whose
  capture has its own speech is unchanged. New exports `LATE_SPEECH_MS`, `isSilentCapture` and
  `awaitLateSpeech`.
- **WCAG 2.5.8 target size is checked at its 24-unit minimum.** New error
  rules `native-target-size-minimum` (24dp) and `ios-target-size-minimum`
  (24pt) carry 2.5.8 and apply the spacing exception.
  `native-touch-target-small` (48dp) and `ios-touch-target-small` (44pt)
  keep their ids but become report-only warnings with no criterion,
  labeled "Platform guideline". Old baselines still validate: each entry
  that lists a retired id drops it and one error per retired id, with a
  note (for example 5 errors across `native-interactive-unlabeled` and
  `native-touch-target-small` becomes 4 errors for
  `native-interactive-unlabeled`). That is what the old entry already
  allowed the remaining rules, so an unchanged app keeps passing. A new
  24-unit violation fails as a new rule id. Old tree reports that gated on a
  retired id leave 2.5.8 unchecked, so the gate fails that screen until it
  is re-run. The demo now fails on 1 error with 1 warning.
- **OpenACR draft wording changed.** Drafts are built by the shared
  builder: adherence notes open with the level policy's sentence;
  uncovered criteria say "Not evaluated: no finding covers this criterion
  for the Software component. Needs human review."; the failing-screen list
  comes last, and a note over 3000 characters ends with "(truncated; see
  evidence)" instead of being cut silently at 1500; the hardware chapter
  note reads "<app> is not a hardware product. Hardware criteria do not
  apply."; the default untested note says no automated test establishes
  whether the criterion is met. Notes also state provenance and any
  accepted baseline reasons.
- **Native drafts no longer claim "supports".** A criterion aloud's
  error rules map to (1.1.1, 1.3.1, 2.5.8, 4.1.2) with clean, complete
  tree checks is `partly-tested` (`not-evaluated`) instead of `met`
  (`supports`): the rules check part of each criterion only, so a person
  must review the rest. A criterion only one platform's rules check
  (1.3.1, Android-only) is `incomplete` for the single software component
  when an iOS audit is also supplied. Failures still read as
  `partially-supports`.
- **Rule mapping.** `native-image-button-unlabeled` and
  `native-edittext-unlabeled` declare the 1.1.1 and 1.3.1 criteria they
  already drove; the duplicate-label warnings declare 2.4.6. Findings gain
  a `criteria` array beside `wcag`. Rule ids are unchanged.
- **Strict flags in the internal scripts.** The walkers, report, baseline,
  web capture, and demo scripts stop on an unknown, value-less, or
  repeated flag instead of ignoring it.
- **iOS report dirs are named "ios" or "*-ios".** Run directly,
  `src/report/report.mjs` and `src/report/baseline.mjs` used to count any
  path ending in "ios" as iOS; they now share the `aloud` CLI's rule, so
  "radios" or "myios" is Android. When they would take the baseline from
  `ALOUD_CONFIG` for a dir whose name ends in a separate word "ios" in any
  case ("out/app_ios", "app.ios", "build/iOS"), they stop and ask for
  `--baseline <file>` rather than gate iOS evidence against the Android
  baseline. Rename such a dir (for example to "app-ios") or pass
  `--baseline`. The `aloud` CLI always passes `--baseline` and is
  unaffected.
- **`node src/report/openacr.mjs` no longer runs a command.** Use
  `aloud openacr`. The module exports the same names, but two changed
  contents: `RULES` and `AUTOMATED_CRITERIA` are now frozen views of the
  rule catalog, so adding or changing a key throws in strict mode.
  `RULES` lists the error rules only, so `native-touch-target-small` and
  `ios-touch-target-small` are gone (reading `.what` on them throws) and
  `native-target-size-minimum` and `ios-target-size-minimum` are new; each
  entry gains `severity` and `criteria` beside `platform` and `what`.
  In `AUTOMATED_CRITERIA`, 2.5.8 now lists the two target-size-minimum
  rules and checks the 24-unit minimum, every `covers` text is reworded,
  and 4.1.2 gains an `extra` field naming related report-only warnings.
- **`aloud openacr --catalog`** must keep the bundled catalog's chapters
  and criteria, since the draft names that catalog.
- **Mixed evidence is refused.** Reports, baselines, and drafts refuse to
  combine evidence from different commits unless `--allow-mixed` is passed.
- **Impossible dates are rejected** (`--date 2026-02-31`).
- **Package exports.** `package.json` now has an `exports` map (see
  Packaging). Every file path under `src/` and `bin/`, and
  `examples/*.json`, still resolves; other files in the package can no
  longer be imported by path.

### Added

- **Forced colors.** `@irs-public/aloud/web/forced-colors` finds a browser
  that matches `(forced-colors: active)` but keeps authored colors
  (`forcedColorsProblems`), requires GrayText on disabled controls
  (`grayTextReport`) and checks for a dark palette (`darkCanvasProblems`).
  See [Forced colors](docs/web.md#forced-colors).
- **Target size on a live page.** `@irs-public/aloud/web/target-size`
  applies WCAG 2.5.8 in the browser: the uncovered 24px square, the
  spacing exception, covered targets and the inline exception for links
  in running text (`targetSizeReport`, `inlineTargetReport`). See
  [Target size on a live page](docs/web.md#target-size-on-a-live-page).
- **Focus ring in screenshot pixels.** `@irs-public/aloud/web/focus-ring`
  measures the outline focus ring of a focused control on a live page and
  reports each side that the ring does not paint (`outlineRingPaint`).
  pngjs 7.0.0 is a new optional web peer for screenshot decoding. See
  [Focus ring in screenshot pixels](docs/web.md#focus-ring-in-screenshot-pixels).
- **Text contrast from computed styles.** `@irs-public/aloud/web/paint`
  measures text contrast on a live page from a Playwright `Locator`: the
  ratio, the WCAG minimum for the text size and weight, the colors, and a
  problem list (`textContrast`, `inputTextContrast`). It refuses to
  calculate over a background image, opacity, a filter, a blend mode,
  hidden visibility or a text shadow, and names each one
  (`solidColorProblems`). See
  [Text contrast from computed styles](docs/web.md#text-contrast-from-computed-styles).
- **Web paint measurements.** `@irs-public/aloud/web/color` calculates
  WCAG relative luminance and contrast ratios and parses resolved CSS
  colors. `@irs-public/aloud/web/pixels` measures decoded RGBA screenshots:
  the pixels that a state change adds, a focus ring on each of its four
  sides (`focusRingPaint`, `focusRingProblems`) and the thickness of each
  side of a border (`borderThickness`, `borderProblems`). Neither module
  starts a browser or needs an image library. See
  [Paint measurements](docs/web.md#paint-measurements).
- **VoiceOver runner setup.** `src/web/voiceover-setup.mjs`
  (`@irs-public/aloud/web/voiceover-setup`, or run with node) runs Guidepup's
  setup with a cleanup and a second attempt, then its install. It names a
  machine that cannot run VoiceOver with `VOICEOVER_SETUP_UNAVAILABLE`
  (`setupRefusal`), cleans up even after a failure, and logs Apple event
  and permission diagnostics. The web VoiceOver workflow uses it.
  `withAttempts` gains `log` and `messages`, and a recovery that fails for
  an unrecoverable reason now names the machine. Ported from the USWDS
  harness.
- **NVDA settle and capture context.** `settleNvda` lets pending speech
  finish inside its own capture (`NVDA_SETTLE_MS`, 1.5 s); NVDA commands
  run it first when given `{ settle: true }`, and `captureContext` from
  `nvda.mjs` names each capture's command and the speech its settle
  discarded. Without the option NVDA commands are unchanged.
- **Safari focus diagnostics.** The Safari page gains
  `focusDiagnostics()`, and aloud web's focus errors on Safari carry it:
  keyboard preferences (`KEYBOARD_PREFERENCES`, `readPreference`), the page
  URL, the owned and front windows and the frontmost application. Ported
  from the USWDS harness.
- **NVDA driver: the harness refinements.** `src/web/nvda.mjs` gains an
  injectable `io` (tasklist, cscript, timers), `nvdaCommand` with `type`
  and typed lone punctuation, `nvdaListen` (a key sent through Windows
  inside one capture held open for a window), `nvdaPassNextKey`,
  `windowsKeyScript`, `isTypedCharacter`, a `startNvda` that gives
  Guidepup's start two attempts under a one-minute deadline each, lets a
  start that missed its deadline settle for up to 15 seconds (Guidepup
  refuses another start until then), stops NVDA and waits for nvda.exe to
  exit after every failed attempt, the last included, and takes options
  for tests, and a
  `stopNvda` that waits up to ten seconds for nvda.exe to exit, since the
  next start refuses to replace a running NVDA. A reader whose command
  timed out refuses further commands until it is started again, since
  Guidepup's log waits for the timed-out action. Ported from the USWDS
  accessibility harness, which becomes a thin layer over these exports.
  Unit tests in `test/web-nvda.test.mjs`.
- **Harness guide: current report statuses and integration.** The example
  adapter (`examples/harness-to-findings.example.mjs`), the status table
  in `docs/harness-integration.md` and the harness fixture follow the USWDS
  harness's report as it now is. `standard-interpretation`, a row the
  standard's own published interpretation satisfies (4.1.1 Parsing for
  HTML), maps to the finding status of the same name with the row's reason
  as its citation. `human-reviewed` now means a person recorded a review
  in the component's `reviews.csv`, so it maps to `human-reviewed` with a
  "Reviewed by" note naming the reviewer, the date and their judgment, and
  a row without its review throws. The new `awaiting-review` (wording the
  tests keep, not yet judged) maps to `partly-tested` with a note that it
  awaits a person's review. A `shared` row's "Left to each site" clause
  becomes its own note, and a check skipped where a feature does not exist
  (an `absent-feature` known issue, such as high contrast in Safari) gets
  a "Not applicable in" note instead of a finding issue. The guide also
  describes the harness's integration as it is: its own two-argument copy
  of the adapter, and its report job, which drafts every run with known
  bugs off with `aloud acr` at the commit its screen reader jobs pin and
  keeps the drafts only from full runs, in place of the proposed matrix
  and release jobs. It records that the harness now drives NVDA, Safari
  and VoiceOver through aloud's drivers, with a 60-second NVDA start
  attempt, and `docs/web.md` records the VoiceOver driver's reviewed
  hosted run.
- **`standard-interpretation` finding status.** A passing status for a
  criterion the standard's own published interpretation says is always
  satisfied for the content: WCAG 2.0 and 2.1's 4.1.1 Parsing on HTML,
  per the W3C errata. It maps to `supports` with a note that says the
  level rests on the interpretation, not a test; the finding must cite the
  interpretation in its `notes`, and like every passing status it may list
  no known issues (a markup defect that breaks a relationship, a name, or
  a state belongs to 1.3.1 or 4.1.2).
- **Shared OpenACR engine** (`src/acr/`): a findings contract
  (`src/acr/findings.schema.json`, `validateFindings`), a status
  vocabulary and conservative level policy (`src/acr/levels.mjs`; only
  passing evidence reaches "supports", and no override can make a failure
  or unproven evidence read as a pass, and a passing finding must name the
  evidence, covers text, or notes it rests on), and `buildAcr`/`validateAcr`, which
  emit every catalog criterion for every component and check the result
  against the `@openacr/openacr` schema and catalog.
- **`aloud acr --findings <file.json>`** builds a draft from any findings
  document, with `--out`, `--policy`, `--catalog`, `--date`, and
  `--step-summary <file>` (append a Markdown count of conformance levels).
  `aloud openacr` now builds its drafts through the same engine. Both
  commands create missing `--out` parent directories once the draft is
  valid.
- **GitHub Action** (`action.yml`, "aloud acr"): runs `aloud acr` in any
  repository with Node 24, outputs the draft's path, and adds the level
  count to the job summary. See docs/ci.md.
- **One rule catalog** (`src/rules/catalog.mjs`) for every tree rule's
  platform, severity, WCAG criteria, and "covers" text. The rule engines
  and the draft read it, and a traceability test keeps them in step.
- **Accepted baseline reasons**: baseline entries may record why an error
  is accepted (`product-bug`, `platform-gap`, `accepted-risk`), with
  `aloud baseline --accept <screen>:<ruleId> --kind --summary [--issue]`.
  `--prune` drops screens a run did not cover. Reasons appear in the
  evidence page and as issues in the draft.
- **Provenance** on every evidence file: app commit and dirty state,
  aloud version and commit, machine, Node.js, CI run, and tool versions,
  stated in reports and drafts.
- **Experimental Safari + VoiceOver web driver**
  (`aloud web --screen-reader voiceover`, `src/web/voiceover.mjs`,
  `src/web/safari.mjs`), parallel to the NVDA driver. It runs only on a
  disposable GitHub-hosted macOS runner that opts in; its hosted fixture
  workflow has passed repeatedly. `dependencies.mjs` gains `axeCoreSource`.
  The driver carries the USWDS harness's failure context (`captureContext`: the
  command, the speech its settle discarded, the cursor item), types a lone
  punctuation character through the reader, can tell VoiceOver to pass the
  next key to Safari (`voiceOverPassNextKey`), lets a settle run an action
  inside its capture, and stops startup at once on a machine that refuses
  Apple events (`hostRefusal`, read from Guidepup's error and the causes
  it wraps).
- One shared report-platform helper and shared rule-engine helpers, so
  every entry point agrees on android, ios, or web.
- **Documentation for the findings engine.** [docs/openacr.md](docs/openacr.md)
  covers the findings contract field by field, the status vocabulary, the
  default policy and its rationale, overrides, the never-a-silent-pass
  guarantees, and a checklist for finishing a draft.
  [docs/harness-integration.md](docs/harness-integration.md) maps the USWDS
  accessibility harness's report onto findings, with a tested adapter
  (`examples/harness-to-findings.example.mjs`), and describes how the
  harness drafts with it.
  `examples/findings.example.json` uses every field and status; tests keep
  the examples, the docs' tables, and every relative link in step.

### Packaging

- Version 0.2.0.
- `exports`: `@irs-public/aloud` (the OpenACR engine, `src/index.mjs`),
  `/acr`, `/findings.schema.json`, `/rules`, `/web/nvda`,
  `/web/voiceover`, `/web/dependencies`, `/package.json`, and the
  pre-0.2.0 `src/*`, `bin/*`, and `examples/*.json` paths.
  `src/web/nvda.mjs` and `src/web/dependencies.mjs` keep their paths and
  exports.
- `files` adds `action.yml` and `CHANGELOG.md`, and names the findings
  schema.

## 0.1.0

The first version: TalkBack and VoiceOver mobile audits, tree rules with a
ratchet baseline, the evidence page, experimental Chromium and NVDA web
evidence, and a draft OpenACR.
