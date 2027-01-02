# Experimental web audits

`aloud web` captures named states in Chromium, runs axe-core, and writes an
HTML evidence page. Opt-in NVDA capture adds command output and interaction
assertions on a dedicated Windows desktop. Opt-in VoiceOver capture drives
Safari on a disposable GitHub-hosted macOS runner, where its fixtures have
passed repeatedly ([recorded results](#validation-and-promotion)).
This milestone is **report-only**:
there is no browser baseline or regression gate yet. Every web component in
the OpenACR draft remains `not-evaluated`.

## Install and run

Browser packages are optional peers. Installing Aloud for mobile does not
install browser packages or download browsers. Repository development installs
include the packages so contributors can run the fixtures.

```sh
npm install --save-dev playwright@1.63.0 @axe-core/playwright@4.13.0
npx playwright install chromium
npx aloud web --url http://127.0.0.1:3000
```

Open `aloud-report/web/index.html`. `--headed` shows the browser. The default
uses headless Chromium with no screen reader; it produces structural evidence
and explicitly says that no speech was captured. It never computes speech.
The CLI records the browser, OS, tool versions, locale, viewport, and mode.
Version pins are checked at startup; upgrades require rerunning the fixtures.

Use `examples/aloud.web.config.example.json` and
`examples/screens-web.example.json` to audit multiple states:

```sh
npx aloud web --config examples/aloud.web.config.example.json --flow account
```

Configure a base `web.url` and a `web.screens` manifest path. Config paths
resolve relative to the config file; CLI paths resolve from the current
directory. Flows and screen IDs use the same format as mobile manifests.
`--screen-id` names a single-URL capture, defaulting to `current`.

Each screen specifies a URL, optional visible `ready` selector, and up to
100 steps. After the steps, and before the snapshot, axe and the screenshot,
aloud waits for paint to settle: the document has loaded and no finite CSS
animation or transition is running, for at most three seconds. axe reads
computed colors, so a transition still running reports an in-between color
and a contrast failure the page never has at rest. Infinite animations, such
as spinners, are not waited for. Each capture records the result as
`paintSettle` (`settled`, `waitedMs`, and on a timeout the last reading). Navigation requires a successful HTTP response. The final URL must
match the screen URL, or its explicit `expectedUrl`. An unexpected login or
error redirect fails capture. No site crawling or link following is inferred.

```json
{
  "id": "form-error",
  "url": "/account",
  "ready": "#email",
  "steps": [
    { "action": "click", "selector": "#email" },
    { "action": "press", "key": "Tab", "expect": { "focused": "#submit" } },
    { "action": "press", "key": "Enter", "expect": { "focused": "#email" } },
    { "action": "wait", "selector": "#error:text-is('Enter an email address')" }
  ]
}
```

`click`, `fill` (with `value`), and `wait` (visible selector) are browser setup
actions. `press` uses Playwright keyboard input in structural mode and NVDA
keyboard commands in NVDA mode. `expect.focused` observes DOM keyboard focus,
including open shadow roots; it does not assert the screen reader's browse
cursor identity. Arbitrary JS evaluation is not a manifest action.

For authenticated test accounts, pass `--storage-state path/to/auth.json`
or set `web.storageState` to a Playwright storage-state file. Its contents are
not copied into artifacts. Keep that file out of source control. Page content,
URLs, axe HTML snippets, screenshots, and manifest step values are preserved
verbatim in evidence; use test data and authenticate through storage state
instead of embedding credentials in `fill` steps.

## NVDA command capture

NVDA is an experimental adapter with recorded Windows fixture acceptance below.
The driver is also a library: `@irs-public/aloud/web/nvda` exports
`startNvda`, `nvdaCommand` (`press`, `type` and Guidepup's cursor
commands), `nvdaListen` (a letter, a digit or a named key sent through
Windows inside one capture held open for a window of 1000 to 30000 ms),
`nvdaPassNextKey`, `settleNvda` and `stopNvda`, which waits for nvda.exe
to exit; the operating system is reached through an injectable `io`.
`settleNvda` lets pending speech finish inside its own capture, a fixed
1.5 seconds (`NVDA_SETTLE_MS`) since NVDA's capture restarts its own wait
on each phrase, and returns it; `nvdaCommand`, `nvdaListen` and
`nvdaPassNextKey` settle first when given `{ settle: true }`.
`captureContext(phrases)` gives, for a capture one of them returned, the
command that produced it and the speech its settle discarded, the shape
the VoiceOver driver's `captureContext` has without the cursor item. `startNvda`
gives Guidepup's start two attempts of up to a minute each (`timeoutMs`),
long enough for Guidepup's own two 30-second waits for nvda.exe. Guidepup
refuses another start, and a stop, while one is pending, so a start that
misses its deadline gets 15 more seconds to settle (`settleMs`); one still
pending then ends startup with an error. Every failed attempt, the last
included, is stopped and waited out, so a failed start does not leave
nvda.exe running for the next start to refuse. A command that times out is
not retried, and its reader refuses further commands until it is started
again: Guidepup's action keeps running, and its log waits for it. The USWDS
accessibility harness has driven its NVDA suites through these exports
since 2026-10-10.
Its validation applies to the recorded environment and scripted scenarios. Use
a dedicated Windows test desktop. Aloud refuses to start if NVDA is already
running, so Guidepup cannot replace an everyday screen-reader session. Setup modifies the
test machine and installs Guidepup's supported NVDA assets:

```sh
npm install --save-dev @guidepup/guidepup@0.34.0
npx --yes @guidepup/setup@0.25.3 setup
npx --yes @guidepup/setup@0.25.3 install
npx aloud web --url http://127.0.0.1:3000 --screen-reader nvda
```

NVDA always uses headed Chromium. After browser navigation Aloud checks that
the page owns keyboard focus and records `Control+Home` as its initial command.
It does not claim that this proves the beginning of a complete traversal.
Use `press`, or `nvda` with `command` set to `next`, `previous`, `nextHeading`,
`nextLandmark`, `nextLink`, or `act`, for captured interactions:

```json
{ "action": "press", "key": "Enter", "expect": { "speechIncludes": "Enter an email address" } }
```

`speechIncludes` is a case-sensitive substring assertion against an individual
returned command-log entry. It is allowed only on captured commands. Plain
Playwright setup actions do not capture speech. Failed expectations fail the
run and retain the raw steps; movement is never retried.

Guidepup 0.34.0 captures around its commands, joins speech fragments, and
normalizes whitespace upstream. Aloud preserves that output, including empty
entries, repeated text, and long strings. It is labeled `nvda-guidepup`, not
raw NVDA speech or recorded audio. Capture windows can miss delayed live
announcements, and silence is not proof of successful delivery or traversal.
The adapter does not independently verify browse-cursor identity or OS-wide
notification provenance. These limits keep the integration report-only.

The runner stops its reader and closes its browser on ordinary success or
failure. Cleanup failure prevents a completed report. A forced kill, hung
native command, or machine failure can require recovery of the disposable
desktop. Firefox, JAWS, and mobile browsers are not part of this milestone.

## VoiceOver command capture (Safari)

`--screen-reader voiceover` (or `web.screenReader: "voiceover"`) runs the
same scenarios in Safari with macOS VoiceOver, through Guidepup 0.34.0. It is
ported from the USWDS accessibility harness's native driver. The
[web VoiceOver workflow](../.github/workflows/web-voiceover.yml) ran green on
a hosted macOS runner for the pull requests that brought the harness's
refinements (#46) and the late-speech wait (#47), and since 2026-10-06 the
harness drives all of its VoiceOver suites through this driver on hosted
runners; the fixture smoke below is the validation this repository holds
itself ([recorded results](#validation-and-promotion)).

Starting VoiceOver changes the machine's accessibility settings, so Aloud
refuses to run it on a developer's Mac. It requires macOS and all of
`GITHUB_ACTIONS=true`, `RUNNER_ENVIRONMENT=github-hosted`, and
`ALOUD_ALLOW_NATIVE_DESKTOP=1`, and checks them before touching any output.
These variables prevent accidents; they are not a security boundary. It also
refuses to start when VoiceOver is already running, and at cleanup it stops
only the VoiceOver processes it started (matched by process id and start
time). The runner needs the pinned Guidepup and `@axe-core/playwright` peers
(the adapter is not loaded, but its pinned axe-core build is what Aloud
injects into Safari; Playwright itself is not needed), Guidepup's setup,
Safari's "Allow JavaScript from Apple Events", and full keyboard access:

```sh
npm install --save-dev @guidepup/guidepup@0.34.0 @axe-core/playwright@4.13.0
export ALOUD_ALLOW_NATIVE_DESKTOP=1
node node_modules/@irs-public/aloud/src/web/voiceover-setup.mjs
defaults write com.apple.Safari AllowJavaScriptFromAppleEvents -bool true
defaults write NSGlobalDomain AppleKeyboardUIMode -int 2
npx aloud web --url http://127.0.0.1:3000 --screen-reader voiceover
```

The setup step (`setupVoiceOver`, from `@irs-public/aloud/web/voiceover-setup`)
runs Guidepup's `setup --ci` (preferences, permissions, Do Not Disturb)
through `npx --yes @guidepup/setup@0.25.3`, or a command you pass as
`guidepup`, behind the same guard. It refuses to run beside an existing
VoiceOver session. Hosted machines sometimes fail Guidepup's permission or
Do Not Disturb writes on the first try, so setup gets a second attempt after
it stops every VoiceOver the first one started (matched by process id and
start time), then runs `install`. On some machines no attempt can pass:
they refuse every Apple event to System Events, their VoiceOver cannot be
stopped, or GitHub's release host rate-limited their Guidepup download
(`setupRefusal`). On those, setup stops early and prints
`VOICEOVER_SETUP_UNAVAILABLE: <reason>` (`SETUP_UNAVAILABLE`), which a workflow
can match to rerun the job on a fresh machine. The final cleanup runs even
when setup failed, and a VoiceOver still running after it names the machine
too. The job log gets tccd's Apple event decisions after a passing setup,
and, after a failing one, the setup process's ancestry and the System
Events grants as well, so comparing a refusing machine's log with a passing
one names the missing client.

These commands belong in a workflow step: GitHub sets `GITHUB_ACTIONS` and
`RUNNER_ENVIRONMENT` on its hosted runners, so the last command is refused
anywhere else. The [web VoiceOver workflow](../.github/workflows/web-voiceover.yml)
is a working example; it runs this repository's fixture smoke rather than a
URL of yours, and maintainers can also dispatch it from the Actions page. On a
developer's Mac, `--screen-reader none` (the default) runs the structural
audit without starting VoiceOver.

Safari WebDriver blocks native keys, so Aloud does not use Playwright here.
It opens its own Safari window and observes it through Apple Events. That
changes what the evidence can say:

- `click`, `fill`, and `wait` run as page JavaScript. Their events are not
  trusted input, and selectors are plain CSS (no Playwright selector
  extensions, no piercing of shadow roots).
- `press` goes to Safari through VoiceOver. Safari's tab-to-links preference
  is ignored on hosted runners, so `Tab` and `Shift+Tab` are sent as
  `Option+Tab` and `Option+Shift+Tab`; each step records the key actually
  sent as `sentKey`.
- When the Safari document does not own keyboard focus, or loses it before
  a step, the error carries the page's `focusDiagnostics()`: full keyboard
  access and Safari's tab-to-links preferences (`KEYBOARD_PREFERENCES`, read
  with `readPreference`; "unset" when a key is absent), the page URL, the
  owned window's id beside Safari's front window, and the frontmost
  application. A reading that fails is named in place of its value.
- VoiceOver starts with hints off and the mouse pointer ignoring the
  VoiceOver cursor, Apple's default (`VOICEOVER_SETTINGS`). Guidepup's own
  preferences make the pointer follow the cursor, which hovers whatever the
  cursor reaches.
- `voiceover` steps send a VoiceOver cursor command: `next`, `previous`,
  `nextHeading`, `nextLandmark`, `nextLink`, `act`, `interact`, or
  `stopInteracting`. `speechIncludes` works on these and on `press` steps.
- Before each command, Aloud waits until VoiceOver's last phrase has been
  unchanged for one second (at most five), so earlier speech does not land
  in the command's log. After navigation no command is sent, unlike NVDA's
  `Control+Home`: Aloud records only what VoiceOver said during that settle,
  after the page loaded and Safari was brought forward. Speech from earlier
  in the load, such as the page title, is not captured, so an empty
  initial log does not mean nothing was announced.
- Guidepup ends a capture about a second after speech goes quiet. For an
  announcement a product delays longer (a debounced live region), add
  `listenMs` (1000 to 30000) to a `press` step: the key is typed through
  System Events inside one capture held open that long. Only a letter, a
  digit, `Backspace`, `Enter`, or `Space` can be sent this way.
  `{ "action": "press", "key": "x", "listenMs": 2500, "expect": { "speechIncludes": "characters over" } }`
- A capture that heard nothing within about 600 ms comes back from Guidepup
  as the phrase the settle left. After such a capture Aloud keeps polling
  VoiceOver's last phrase for three seconds and, once a new phrase arrives,
  until a quiet second, and records the late speech alone, so an answer a
  busy machine delays (a state VoiceOver announces after a Space) is not lost
  to the next command. A command whose capture has its own speech never
  waits.
- A `press` of one character that is not a letter or a digit (`:`, `/`) is
  typed through VoiceOver instead of pressed: Guidepup's press has key codes
  for only a handful of punctuation and sends nothing for the rest.
- Apple Events cannot see HTTP status, so a direct request from Node checks
  the URL first (bounded by `web.timeoutMs`), and Safari's navigation timing
  is checked too when Safari reports a status. Node must be able to reach and
  trust the URL: a local HTTPS certificate that only Safari's Keychain trusts
  fails this request. A URL that differs from the current page only by its
  fragment is an in-page navigation; Aloud waits for the URL to change.
- The structural snapshot is a DOM outline computed in the page
  (`safari-dom-outline`): roles, simple names, and common states. It is not
  Safari's accessibility tree.
- axe-core runs from the same pinned build that `@axe-core/playwright` uses,
  injected into the page. Frames are not injected.
- Safari's language comes from the system; a `web.locale` that differs fails
  the run. The window is sized so the page area matches `web.viewport`, and
  the run fails if the screen is too small for it. Hosted macOS runners have a
  1024 × 768 display, so use a viewport such as 1024 × 600 there.
- The screenshot is `screencapture` of the window's screen rectangle and
  needs Screen Recording permission on the runner.
- Playwright storage state cannot be loaded, so `storageState` is refused.

Speech is labelled `voiceover-guidepup`, with the same limits as NVDA's
command logs: formatted by Guidepup, not audio, and silent windows prove
nothing. A timed-out command is never retried, and no further reader is
started in that process.

The driver is also a library: `@irs-public/aloud/web/voiceover` exports
`startVoiceOver`, `voiceOverCommand` (`press`, `type`, and the cursor
commands), `voiceOverListen`, `voiceOverPassNextKey` (VoiceOver passes the
next key to Safari untouched; like the other commands it settles first and
returns its capture), `settleVoiceOver` (with an optional action,
such as a navigation, run inside the settle's capture), and `stopVoiceOver`,
with the same guards. `captureContext(phrases)` gives, for a capture a
command returned, the command that produced it, the speech its settle
discarded, and the item under the VoiceOver cursor when it ended, for
failure messages that say more than the words heard.

VoiceOver's cursor normally follows keyboard focus into Safari's web
content, but now and then it stays on the web content area itself, after a
page load or a key: VoiceOver announces the area ("<title> web content"),
every reading command repeats that, and a key that changes a control's
state is not announced. Give `voiceOverCommand`, `voiceOverListen` or
`voiceOverPassNextKey` a `{ focus }` option, a function that returns the
page's `{ title, focused }`, and before the command the driver reads the
item under the cursor and VoiceOver's last phrase (`voiceOverCursor`) and,
when either names the area (`onWebArea`) while an element other than the
body has focus, moves the cursor to keyboard focus with VoiceOver's own
command (`alignVoiceOverCursor`). The command's settle discards what the
move made VoiceOver say, and the capture's context records the move as
`cursorMove`. A cursor still on the area after the move fails the command
with both readings. A cursor on a control or on the scroll area around the
page is left alone, and so is a page focused on its body. `aloud web` passes
the Safari page's focus. `hostRefusal` names a
machine that refuses Apple events, on which startup stops after one attempt;
Guidepup wraps that refusal in its "VoiceOver cannot be started", so startup
reads each failure with its causes.
The NVDA driver is at `@irs-public/aloud/web/nvda`. The USWDS accessibility
harness imports both drivers, the Safari helpers and the dependency pins
from a pinned aloud checkout; see [the harness integration guide](harness-integration.md).

## Paint measurements

axe-core does not examine the pixels that a browser paints. It cannot
measure a focus ring, a border or a color that comes from a screenshot.
Two library modules supply these measurements. They do not start a browser.
They do not read files.

- `@irs-public/aloud/web/color` calculates the WCAG relative luminance and
  contrast ratio. It also parses resolved CSS colors and composites a
  translucent color over its background.
- `@irs-public/aloud/web/pixels` measures decoded RGBA screenshots. It finds
  the pixels that a state change adds, a focus ring on each side, and the
  thickness of each side of a border.

```mermaid
flowchart LR
  A[Screenshot before focus] --> D[Decode to RGBA]
  B[Screenshot after focus] --> D
  D --> M["focusRingPaint()"]
  M --> P["focusRingProblems()"]
  P -->|empty list| OK[Ring painted on 4 sides]
  P -->|messages| F[Finding with each problem]
```

The caller decodes each PNG. Use a decoder that gives `{ width, height,
data }`, for example pngjs or canvas `ImageData`. Each measurement returns
numbers and pixel positions. Each `*Problems` function compares a
measurement with the minimums. It returns one message for each problem. An
empty list shows that the paint is correct.

| Function | Measures | Minimum |
| --- | --- | --- |
| `contrast(a, b)` | WCAG contrast ratio of two opaque colors | `TEXT_CONTRAST_MINIMUM` 4.5, `LARGE_TEXT_CONTRAST_MINIMUM` 3, `NON_TEXT_CONTRAST_MINIMUM` 3 |
| `focusRingPaint(before, after, color)` | New pixels of the ring color, their bounds, and each edge | More than 20 pixels, wider and taller than 15px, more than 8 pixels and an unbroken middle third on each edge |
| `borderThickness(image, color)` | Thickness of each side, from the middle of the edge inward | The width that the caller gives to `borderProblems` |

Two colors match when each red, green and blue channel is within 2 of the
other. This tolerance absorbs antialiasing and color rounding between two
screenshots. Each function accepts a different tolerance as its last
argument.

These modules give the same results as the USWDS accessibility harness
checks that they come from. Their unit tests use synthetic images. Each
test has a broken ring or border that the measurement must report.

### Text contrast from computed styles

`@irs-public/aloud/web/paint` measures text contrast on a live page. Each
function takes a Playwright `Locator` for one element. aloud does not load
Playwright for this module; the caller gives the `Locator`.

```mermaid
flowchart LR
  L[Locator] --> S["paintStyles(): computed styles of the element and its ancestors"]
  S --> Q{"solidColorProblems() empty?"}
  Q -->|no| N[Problems: the colors are not valid]
  Q -->|yes| C["solidColors(): composite each background from a white canvas"]
  C --> R["contrast() against the minimum"]
  R --> P[Ratio, minimum, colors and problems]
```

- `textContrast(locator)` returns the ratio, the minimum, the colors and a
  problem list. The minimum is 3:1 for large text (24px, or 18.67px and
  bold) and 4.5:1 for other text. Give `minimum` to use a different value.
- `inputTextContrast(locator, { placeholder })` measures the entered value
  or the placeholder of a field. The placeholder opacity multiplies its
  color.
- The calculation is correct only when each ancestor paints a solid,
  opaque background. `solidColorProblems` names each style that breaks
  this rule. Examples are a background image, opacity, a filter, a blend
  mode, hidden visibility and a text shadow. When the list is not empty,
  `textContrast` returns these problems and no ratio.

`test/web-paint-smoke.mjs` runs these functions in Chromium on a page with
known colors. `npm run test:web` includes it.

### Focus ring in screenshot pixels

`@irs-public/aloud/web/focus-ring` measures the focus ring of a focused
control on a live page. The ring must be a CSS outline. A ring drawn with
box-shadow, a border or a pseudo-element is not an outline, and the
measurement reports it as missing.

```mermaid
flowchart LR
  F[Focused Locator] --> O["outlineState(): color, width, offset, opacity, box"]
  O --> C["outlineClip(): box + outline + 6px of surface"]
  C --> S[One screenshot, decoded with pngjs]
  S --> E[Expected ring color over the surface]
  E --> X["outlineSides(): samples on each side"]
  X --> P[Problems]
```

`outlineRingPaint(page, locator)` returns the outline state, the expected
ring color, the samples on each side and a problem list. It reports a
problem when:

- DOM focus is not on the control.
- The outline style is `none` or its width is 0.
- The ring color differs from the surface by 10 or less in each channel.
- A side shows the ring at fewer than 3 sample points. Samples are 2px
  apart and start 8px from each corner.

The control's opacity applies to the ring too, so the expected color
includes it. Screenshots are decoded with the pinned pngjs peer. Install
it with `npm install --save-dev pngjs@7.0.0`, or give a `decode` function.

### Target size on a live page

`@irs-public/aloud/web/target-size` applies WCAG 2.5.8 Target Size
(Minimum) on a live page. The mobile engines apply the same 24px minimum.

```mermaid
flowchart TB
  T[Target] --> C{Covered at its center?}
  C -->|yes| F1[Problem]
  C -->|no| S{Holds an uncovered 24x24 square?}
  S -->|yes| P[Pass]
  S -->|no| B{Box partly covered?}
  B -->|yes| F2[Problem: the box is not the target]
  B -->|no| R{24px circle meets a neighbor box or an undersized neighbor circle?}
  R -->|no| P
  R -->|yes| F3[Problem]
```

- `targetSizeReport(targets, { others, spacing })` hit-tests each
  visible, enabled target in the browser. It returns the measurements and
  one message for each problem, with the measured box. Disabled controls
  are not targets. With `spacing: false`, only the 24px square counts.
- `inlineTargetReport(targets)` applies the inline exception to links in
  running text. A link passes when it is laid out inline among other
  words, no line is taller than the text around it, and the pointer
  reaches the center of each line.
- `targetSizeProblems` and `inlineTargetProblems` are the pure rules. They
  take one measurement and return its problems.

### Forced colors

`@irs-public/aloud/web/forced-colors` makes forced-colors checks valid.
Emulate forced colors with Playwright:
`page.emulateMedia({ forcedColors: "active" })`.

```mermaid
flowchart LR
  E[emulateMedia forcedColors active] --> P["forcedColorsProbe()"]
  P --> Q{"forcedColorsProblems() empty?"}
  Q -->|no| N[Do not trust the check: colors are not forced]
  Q -->|yes| C[Run the forced-colors checks]
  C --> G["grayTextReport(): disabled controls use GrayText"]
  C --> D["darkCanvasProblems(): dark palette"]
```

- `forcedColorsProblems(await forcedColorsProbe(page))` finds a browser
  that matches `(forced-colors: active)` but keeps authored colors.
  Playwright WebKit does this. Chromium and Firefox replace authored
  colors with Canvas and CanvasText.
- `grayTextReport(page, { selector })` requires the GrayText system color
  on the text and border of native disabled and `aria-disabled="true"`
  matches. Enabled matches must not use GrayText. Each part of a selector
  list is matched as a whole.
- `darkCanvasProblems(page)` requires Canvas to resolve to black. Chromium
  gives a dark palette when the page also prefers a dark color scheme.
  Firefox keeps its light palette.
- `systemColor(page, keyword)` resolves a CSS system color keyword.

## Evidence and re-aggregation

The run writes `web-run.json`, per-state `*.web.json`, screenshots, a summary,
and a self-contained HTML page. `web-run.json` records the run's provenance
(commit, dirty state, machine, CI run, and the axe-core, Chromium or Safari,
and NVDA or VoiceOver versions, plus Playwright for Chromium runs; see
[how-it-works](how-it-works.md)), even for a failed run, and the summary and
HTML page state it. Before each final checkpoint it records a structural
snapshot (a Playwright ARIA snapshot in Chromium, the DOM outline in Safari);
after axe and screenshot capture it checks that the URL and snapshot still
match. This detects exposed structural changes,
not every visual or layout change. Axe may examine content outside the
captured viewport. Frames and shadow content retain axe's own applicability
results; neither the snapshot nor successful execution proves all content
was examined.

The run inventory is written before capture. Failed runs preserve raw data
but produce no successful summary. Existing output is moved to a uniquely
named `web.previous-*` directory before another run. Review or remove these
archives when they are no longer needed.

```sh
npx aloud report --dir aloud-report/web
npx aloud openacr --report-web aloud-report/web
```

OpenACR also needs `app.name` and `app.version` in the config. It can combine
web evidence with `--report` (Android) and `--report-ios` inputs, keeping web
and software components separate. Every web criterion remains unevaluated.
Re-aggregation and OpenACR verify the run inventory, capture identities,
assertion results, raw axe structure, and artifact hashes. Missing, failed,
changed, or interrupted evidence cannot be promoted through a summary file.
`aloud report --gate` and `aloud baseline` reject web evidence.

## Fields that rewrite what you type

Some fields put a date or a phone number in its format while someone is still
typing. The screen reader still reads each typed key correctly, so nothing in
the speech shows that the value has changed somewhere else.

`test/web-fixture/typing.html` has two date fields and
`test/web-fixture/typing.mjs` has the keys: someone changes only the day of
`04 / 28 / 1979`, from 28 to 15, then leaves the field and comes back.

| Field | What is left in it |
|---|---|
| Rewrites its value on every key | `04 / 21 / 9715` |
| Rewrites its value when you leave | `04 / 15 / 1979` |

So when you test such a field, change something in the middle, and check the
value as well as the speech. In a manifest, leave the field and come back with
`Shift+Tab`, because both screen readers then read the whole value.

The pattern comes from a real field. In
[GSA-TTS/identity-idp#14238](https://github.com/GSA-TTS/identity-idp/pull/14238),
the old date field turned the same change into `04 / 19 / 7915`. On 2027-01-02
its old and new versions were typed into with NVDA 2026.2 in Chromium 153 and
with VoiceOver in Safari 27.2 on macOS 15
([recorded run](https://github.com/slavingia/login-gov-sign-ins/actions/runs/53288948172)):

- Neither screen reader repeated or dropped a typed digit, before or after the
  change.
- NVDA said only the key. VoiceOver also read the number it is part of: `8. 198`
  before, and `8. 0428198` after, because the slashes now come later.
- Neither said anything when the value was rewritten on leaving.

VoiceOver on an iPhone and TalkBack were not tried.

## Validation and promotion

```sh
npm test
npx playwright install chromium
npm run test:web
```

The real Chromium suite exercises validation errors, dialog focus return,
live content, typing, axe findings, empty pages, redirects, HTTP failures, failed
assertions, evidence regeneration, and conservative OpenACR output. The
separate unit suite exercises malformed artifacts and command-log handling.

Run `npm run test:web:voiceover` only through the **Experimental web
VoiceOver evidence** workflow (manual dispatch, or pull requests that touch
the Safari driver). It repeats the NVDA fixture
scenarios in Safari, plus VoiceOver cursor commands, and retains raw
artifacts. The unit suite `test/web-voiceover.test.mjs` covers the driver
and its wiring with fakes; it never starts Safari or VoiceOver.

Run `npm run test:web:nvda` on the prepared Windows desktop, or dispatch the
**Experimental web evidence** workflow with the NVDA input enabled. It repeats
form, dialog, live-region, duplicate-label, and long-output cases and retains
raw artifacts. Dispatched workflows also run the live TodoMVC React application
through task creation, completion, and keyboard filtering, twice per mode.
Run that external suite locally with `npm run test:web:external`, or set
`ALOUD_WEB_READER=nvda` on a prepared Windows desktop. Each checkpoint creates
its own task because this deployment resets its in-memory state on navigation.
The app is independently hosted and mutable; it is not a pinned golden baseline.
Browser gates need their own reviewed coverage policy, environment-specific
baselines, and negative fixtures before activation.

On 2026-09-20, all 288 device-free tests passed after integration with the latest
report-evidence validation on `main`. The Chromium CLI suite also passed using
Node 26.3.1, Darwin 25.5.0, Chromium 153.0.8010.12, Playwright 1.63.0, and axe-core
4.13.0. A clean packaged install was checked on 2026-09-18: mobile commands load
without the optional browser dependencies.

[Windows acceptance run 35528690779](https://github.com/IRS-Public/aloud/actions/runs/35528690779)
completed both fixture passes with Chromium 153.0.8010.12, Windows 10.0.26100,
Guidepup 0.34.0, and Guidepup's NVDA bundle `0.2.1-2026.2`. Both runs recorded
successful cleanup, verified artifact receipts, and passed every focus and
speech assertion. Review of the retained logs confirmed three distinct
`Repeat, button` entries and the entire long accessible name, including its
final verification phrase. The form error, returned dialog focus, and live
status announcement were captured in both runs.
Regenerating a report and OpenACR from the downloaded Windows artifacts also
passed: the OpenACR schema and catalog validators accepted the output, and all
87 web components remained `not-evaluated`.

[Combined acceptance run 35528852547](https://github.com/IRS-Public/aloud/actions/runs/35528852547)
passed the Windows fixtures again and the live
[TodoMVC React app](https://todomvc.com/examples/react/dist/) twice in each mode:
headless Chromium on Linux and headed Chromium with NVDA on Windows. Each
external run captured all three named states with verified receipts and
successful cleanup. NVDA returned the toggle-all label, `checked` after task
completion, and `Completed, link` during keyboard filtering. The suite retains
the app's actual axe findings (`heading-order`, `label`, and `region`); these
are findings in the target app, not failures of evidence capture.

The same external suite passed twice locally in structural mode. This validates
scripted interactions on a public sample application; authenticated apps,
frames, shadow content, and broader production application coverage remain
unvalidated. Neither the fixture nor external passes establish full traversal
or audible delivery. Raw CI captures, screenshots, and reports are retained in
the linked runs' artifacts for 14 days.

[VoiceOver acceptance run 37845354715](https://github.com/IRS-Public/aloud/actions/runs/37845354715),
for the late-speech wait (#47) on 2026-10-08, completed both fixture passes
on a GitHub-hosted `macos-15` runner (Darwin 24.6.0, arm64) with Safari
26.6.1, Guidepup 0.34.0 (which reports VoiceOver as `0.0.1-VoiceOver4`),
axe-core 4.13.0, and a 1024x600 viewport. Both passes recorded successful
cleanup and passed every focus and speech assertion. Review of the retained
command logs, screenshots, and Safari DOM outlines confirmed
`heading level 1 Account settings` and `Email` from the cursor commands, the
form error, `Open preferences button main` after the dialog closed, the live
status announcement, three `Repeat button` entries, and the entire long
accessible name with its final verification phrase. Every initial
navigation log was empty, as [described above](#voiceover-command-capture-safari).
The one axe finding, `button-name`, is the fixture's deliberately unnamed
button. The same workflow passed for the driver refinements (#46,
[run 37361735589](https://github.com/IRS-Public/aloud/actions/runs/37361735589))
and on three other pull requests from 2026-10-01. These runs cover the
fixture only: no external or authenticated site has been run with
VoiceOver, and they establish neither full traversal nor audible delivery.
Hosted runner images update Safari and macOS on their own schedule, so a
later run can differ from this record without a driver change.
