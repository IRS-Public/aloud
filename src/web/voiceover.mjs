import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { LISTEN_MS, READER_STEP_COMMANDS, listenKey } from "./config.mjs";
import { webDependency } from "./dependencies.mjs";

// Experimental macOS VoiceOver capture for Safari, parallel to nvda.mjs:
// startVoiceOver, voiceOverCommand, voiceOverListen, settleVoiceOver and
// stopVoiceOver.
// Ported from the USWDS accessibility harness's native driver. Guidepup
// captures text around its own commands; these are command logs labelled
// voiceover-guidepup, never raw audio or proof of complete speech delivery.
//
// Every operating-system touch (ps, kill, osascript, timers) goes through an
// injectable `io` so the logic below is unit-tested without VoiceOver.

const run = promisify(execFile);

// Cursor commands a scenario may send through VoiceOver. `press` sends a key
// to Safari; the rest move or act with the VoiceOver cursor. The list lives
// with the config validation, so a step the config accepts is one the
// driver can send.
export const VOICEOVER_COMMANDS = READER_STEP_COMMANDS.voiceover;

// Guidepup starts VoiceOver itself; two attempts, with recovery between them,
// cover a hosted runner where the first launch is not yet ready.
const START_ATTEMPTS = 2;
const START_RETRY_PAUSE_MS = 5000;

// VoiceOver defers its own delayed output (help tags, and hints when on) by
// one second after speech, so a settle waits for one second with no new
// phrase. Continuous speech stops the watch at SETTLE_MAX_MS. Without a live
// phrase, or when reading it fails, a fixed wait is used instead.
export const SETTLE = { quietMs: 1000, pollMs: 100, maxMs: 5000, fixedMs: 1500 };

// Guidepup's capture polls VoiceOver's last phrase and, when nothing new has
// been said after about 600 ms, records the phrase it already knew and
// returns. So a command's log that holds only the phrase its settle left is
// a capture that heard nothing, and an answer VoiceOver gives later, which a
// busy hosted machine has done for a Space that toggled a checkbox, is lost
// or lands in the next command's log. After such a capture the command keeps
// polling the last phrase for LATE_SPEECH_MS and, once a new phrase arrives,
// until a quiet second, and returns the late speech alone: the repeated
// phrase was not spoken after the command.
export const LATE_SPEECH_MS = 3000;

// The VoiceOver preferences each start applies over Guidepup's own: hints
// off, and the mouse pointer ignoring the VoiceOver cursor, Apple's default
// (see startVoiceOver).
export const VOICEOVER_SETTINGS = Object.freeze({
  SCRShouldOutputVOInstructions: false,
  SCRConfigurationCursorTrackingMToVO: 0,
});

// A timed-out Guidepup or AppleScript action cannot be cancelled. Once one
// times out, this process never starts another reader or sends it commands.
let timedOut = false;
const sessions = new WeakMap();

const text = (value) => typeof value === "string" && value.trim().length > 0;

// Never start a reader or change accessibility settings on a developer's
// Mac. Mirrors the harness: only a disposable GitHub-hosted runner that
// explicitly opts in. These variables prevent accidents; they are not a
// security boundary.
export function assertNativeDesktop({ env = process.env, platform = process.platform } = {}) {
  if (platform !== "darwin") {
    throw new Error("Experimental VoiceOver capture requires macOS; use --screen-reader none for structural checks");
  }
  const allowed =
    env.GITHUB_ACTIONS === "true" &&
    env.RUNNER_ENVIRONMENT === "github-hosted" &&
    env.ALOUD_ALLOW_NATIVE_DESKTOP === "1";
  if (!allowed) {
    throw new Error(
      "Experimental VoiceOver capture runs only on a disposable GitHub-hosted macOS runner: " +
      "it needs GITHUB_ACTIONS=true, RUNNER_ENVIRONMENT=github-hosted and ALOUD_ALLOW_NATIVE_DESKTOP=1. " +
      "Use --screen-reader none for structural checks on this machine; runner setup: " +
      "https://github.com/IRS-Public/aloud/blob/main/docs/web.md#voiceover-command-capture-safari",
    );
  }
}

// Safari on the hosted runner ignores its tab-to-links preference, so plain
// Tab skips links. Option+Tab is Safari's own key for Tabbing to every item,
// links included, so Tab and Shift+Tab reach the same stops that Chromium
// reaches under NVDA. Every other key is sent unchanged.
export const safariKey = (key) => key.replace(/^(Shift\+)?Tab$/, "Option+$1Tab");

// AppleScript that types one key into Safari through System Events, outside
// Guidepup's command queue, so it can run inside a longer capture. Ported
// from the harness's os-key.mjs. The operating system delivers the key like
// typing: VoiceOver hears it and Safari receives a trusted key event. Only
// letters, digits and the named keys below are accepted (see LISTEN_KEYS),
// so no caller text reaches the script.
const MACOS_KEY_CODES = { Backspace: 51, Enter: 36, Space: 49 };
export function macosKeyScript(key) {
  if (typeof key !== "string" || !listenKey(key)) throw new Error(`unsupported operating system key: ${JSON.stringify(key)}`);
  const typed = Object.hasOwn(MACOS_KEY_CODES, key) ? `key code ${MACOS_KEY_CODES[key]}` : `keystroke "${key}"`;
  return ['tell application "Safari" to activate', `tell application "System Events" to ${typed}`].join("\n");
}

// Guidepup's log, checked and copied. Anything but an array of strings is a
// broken capture, never an empty one.
export function speechLog(phrases) {
  if (!Array.isArray(phrases) || !phrases.every((phrase) => typeof phrase === "string")) {
    throw new Error("invalid Guidepup speech log");
  }
  return [...phrases];
}

// A single character that is not a letter or a digit, such as ":" or "/".
// Guidepup's press has key codes for a platform-specific handful of
// punctuation and silently sends nothing for the rest, so the driver types
// such a character through the reader's type command instead. Ported from
// the harness's isTypedCharacter.
export const isTypedCharacter = (key) => typeof key === "string" && key.length === 1 && !/^[A-Za-z0-9]$/.test(key);

// Failure context for each capture a command returned, keyed by the
// returned array: the command, the speech the settle before it discarded
// (after a silent settle Guidepup can repeat the previous phrase, so this is
// context, not proof of late speech) and the item under the VoiceOver cursor
// when the capture ended, which tells a cursor that moved silently from one
// that never moved, plus `cursorMove` when the cursor was first moved off the
// web content area (see alignVoiceOverCursor). Ported from the harness's
// settledBefore and cursorAfter.
const contexts = new WeakMap();
export const captureContext = (phrases) => contexts.get(phrases);

async function recordContext(reader, phrases, command, settled, cursorMove) {
  let cursor;
  if (typeof reader.itemText === "function") {
    try {
      cursor = await reader.itemText();
    } catch (error) {
      cursor = `unavailable (${error.message})`;
    }
  }
  contexts.set(phrases, { command, settled, cursor, ...(cursorMove && { cursorMove }) });
  return phrases;
}

// Cursor readings compared as letters and digits only, lower case, since
// VoiceOver's item text and its spoken phrase punctuate the same words
// differently ("Checkbox test web content", "Checkbox test, web content").
const words = (value) => String(value ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Whether a VoiceOver cursor reading names the web content area itself: the
// item under the cursor ends in "web content", or VoiceOver's last phrase is
// the area's announcement, the page title followed by "web content".
// Without the title only the item counts. A cursor on a control, or on the
// scroll area around the page, does not. Ported from the harness's
// onWebArea.
export function onWebArea({ item, phrase, title } = {}) {
  if (/\bweb content$/.test(words(item))) return true;
  return title !== undefined && words(phrase) === words(`${title} web content`);
}

// Where VoiceOver's cursor is: the item under it, VoiceOver's last phrase,
// and, from `focus`, the page's title and whether an element other than the
// body has keyboard focus. A reading that fails is named in place of its
// value, never thrown: this is a check before a command and the context of
// its failure. A page that refuses scripts gives no title and no focus.
export async function voiceOverCursor(reader, { focus, io = sessions.get(reader)?.io } = {}) {
  let page = { title: undefined, focused: false };
  if (focus) {
    try {
      const { title, focused } = await focus();
      page = { title: typeof title === "string" ? title : undefined, focused: focused === true };
    } catch {
      // The phrase check needs the title; without it only the item counts.
    }
  }
  let phrase;
  try {
    phrase = io?.lastPhrase ? cleanPhrase(await io.lastPhrase()) : undefined;
  } catch (error) {
    phrase = `unavailable (${error.message})`;
  }
  let item;
  try {
    item = await reader.itemText();
  } catch (error) {
    item = `unavailable (${error.message})`;
  }
  return { item, phrase, ...page };
}

// Moves VoiceOver's cursor to keyboard focus when it sits on the web content
// area while the page has a focused element (see onWebArea), with
// VoiceOver's own command, and returns { before, after } readings; returns
// undefined when the cursor was left alone. A cursor anywhere inside the
// content is left alone, and so is a page whose focus is on its body, where
// there is nothing to move to. A cursor still on the area after the move
// throws, naming both readings: every reading command would repeat the
// area's announcement. Never retried.
export async function alignVoiceOverCursor(reader, { focus, timeoutMs, label = "the command" }) {
  const state = session(reader);
  const before = await voiceOverCursor(reader, { focus, io: state.io });
  if (!before.focused || !onWebArea(before)) return undefined;
  await deadline(
    reader.perform(reader.keyboardCommands.moveCursorToKeyboardFocus, { capture: true, application: state.application }),
    timeoutMs,
    "VoiceOver cursor to keyboard focus",
    state,
  );
  const after = await voiceOverCursor(reader, { focus, io: state.io });
  if (onWebArea(after)) {
    throw new Error(`VoiceOver's cursor stayed on the web content area after the move to keyboard focus, before ${label}: ${JSON.stringify({ before, after })}`);
  }
  return { before, after };
}

// Some hosted macOS machines refuse every Apple event to System Events for
// the whole job (-1743 is errAEEventNotPermitted); a second attempt on the
// same machine has never passed. Returns the reason when `output` shows that
// refusal. Ported from the harness's setup-attempts.
export function hostRefusal(output) {
  return /Not authorized to send Apple events to System Events|\(-1743\)/.test(String(output ?? ""))
    ? "this machine refuses Apple events to System Events"
    : undefined;
}

// Guidepup rethrows a failed start as "VoiceOver cannot be started" with
// the reason, such as a refused Apple event, as its cause, so a failure is
// read with its causes.
function withCauses(error) {
  const parts = [];
  for (let each = error; each != null && parts.length < 5; each = each.cause) parts.push(each.message ?? String(each));
  return parts.join(": ");
}

// `ps -axo pid=,lstart=,comm=` lines for VoiceOver, as pid -> "start command".
// The start time is part of the identity, so a later process that reuses a
// pid is never mistaken for this run's reader.
export function parseVoiceOverProcesses(output) {
  const processes = new Map();
  for (const line of output.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(.+\s+\/\S*VoiceOver\.app\/\S*\/VoiceOver)\s*$/);
    if (match) processes.set(Number(match[1]), match[2].trim());
  }
  return processes;
}

// The processes in `current` that are still exactly the ones in `owned`.
export function matchingOwnedProcesses(current, owned) {
  return [...current].filter(([pid, identity]) => owned.get(pid) === identity);
}

// The real operating system. Tests pass their own.
export function systemIo() {
  return {
    now: () => Date.now(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    kill: (pid, signal) => process.kill(pid, signal),
    voiceOverProcesses: async () => {
      const { stdout } = await run("/bin/ps", ["-axo", "pid=,lstart=,comm="], { encoding: "utf8", timeout: 2000 });
      return parseVoiceOverProcesses(stdout);
    },
    // Asynchronous, so Guidepup keeps polling speech while osascript runs.
    sendKey: async (key) => {
      await run("/usr/bin/osascript", ["-e", macosKeyScript(key)], { encoding: "utf8", timeout: 15000 });
    },
    lastPhrase: async () => {
      const { stdout } = await run("/usr/bin/osascript", ["-e", 'tell application "VoiceOver" to return content of last phrase'],
        { encoding: "utf8", timeout: 5000 });
      return stdout.trim();
    },
  };
}

// Stop only processes this run started: pid and start time must both match.
// An existing session, or a later process reusing a pid, is never signalled.
export async function stopOwnedVoiceOver(owned, io) {
  const remaining = async () => matchingOwnedProcesses(await io.voiceOverProcesses(), owned);
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    for (const [pid] of await remaining()) {
      try {
        io.kill(pid, signal);
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    for (let attempt = 0; attempt < 10; attempt++) {
      if ((await remaining()).length === 0) return;
      await io.sleep(100);
    }
  }
  throw new Error("VoiceOver started by this run did not stop; the disposable desktop needs recovery");
}

// Wait until VoiceOver's last phrase has not changed for SETTLE.quietMs,
// reading it every SETTLE.pollMs, for at most SETTLE.maxMs. The phrase
// changes when an utterance starts, not when it ends; Guidepup's own polling
// after the enclosing capture then waits out that utterance.
export async function awaitQuiet(lastPhrase, { now, sleep }) {
  const started = now();
  if (!lastPhrase) return sleep(SETTLE.fixedMs);
  try {
    let phrase = await lastPhrase();
    let changed = started;
    while (now() - changed < SETTLE.quietMs && now() - started < SETTLE.maxMs) {
      await sleep(SETTLE.pollMs);
      const next = await lastPhrase();
      if (next !== phrase) {
        phrase = next;
        changed = now();
      }
    }
  } catch {
    await sleep(Math.max(0, SETTLE.fixedMs - (now() - started)));
  }
}

// True when `phrases`, a command's capture, is only the phrase the settle
// before it left behind: Guidepup's repeat of a capture that heard nothing.
export const isSilentCapture = (phrases, settled) =>
  phrases.length === 1 && settled.length > 0 && phrases[0] === settled.at(-1);

// VoiceOver's last phrase, or undefined when it cannot be read.
async function currentPhrase(io) {
  if (!io.lastPhrase) return undefined;
  try {
    return await io.lastPhrase();
  } catch {
    return undefined;
  }
}

// A phrase read straight from VoiceOver, cleaned as Guidepup cleans the
// phrases it captures (cleanSpokenPhrase): AppleScript's "missing value" is
// no phrase, VoiceOver's modifier placeholder is named, and runs of
// whitespace collapse.
const cleanPhrase = (phrase) => typeof phrase === "string"
  ? phrase.trim().replace(/^missing value$/, "").replaceAll("@VOModifier()", "Control-Option").replace(/\s\s+/g, " ")
  : phrase;

// After a silent capture, polls VoiceOver's last phrase for a change from
// `baseline`, the phrase read before the command: up to LATE_SPEECH_MS for
// the first new phrase, then until it has been quiet for SETTLE.quietMs, and
// never past SETTLE.maxMs more. Returns the new phrases in order; [] when
// none came, or when the baseline or a poll could not be read.
export async function awaitLateSpeech({ lastPhrase, now, sleep }, baseline) {
  if (!lastPhrase || baseline === undefined) return [];
  const heard = [];
  try {
    let phrase = cleanPhrase(baseline);
    const started = now();
    let changed = started;
    for (;;) {
      const next = cleanPhrase(await lastPhrase());
      if (next !== phrase) {
        phrase = next;
        changed = now();
        if (text(next)) heard.push(next);
      }
      const limit = heard.length ? SETTLE.quietMs : LATE_SPEECH_MS;
      if (now() - changed >= limit || now() - started >= LATE_SPEECH_MS + SETTLE.maxMs) break;
      await sleep(SETTLE.pollMs);
    }
  } catch {
    // The capture stands as Guidepup returned it.
  }
  return heard;
}

function session(reader) {
  const state = sessions.get(reader);
  if (!state) throw new Error("VoiceOver reader was not started by startVoiceOver");
  if (state.timedOut) throw new Error("a VoiceOver command timed out; refusing further commands on this desktop");
  return state;
}

// Rejects after `ms`. A timeout marks the session and the process, so a
// reader whose action is still running is never driven again.
async function deadline(operation, ms, label, state) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          if (state) state.timedOut = true;
          reject(new Error(`${label} timed out; capture is incomplete`));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Runs `operation` up to `attempts` times, recovering with `between` after
// each failure. A failed recovery stops further attempts, and so does a
// failure `unrecoverable` gives a reason for (another attempt on this
// machine cannot help); a recovery that fails for such a reason names the
// machine too. The reason is kept as `unavailable` on the thrown
// AggregateError, with every error. `log` receives each failed attempt, for
// a job log; `messages` words the thrown error.
export async function withAttempts(operation, {
  attempts, between = async () => {}, unrecoverable = () => undefined, log = () => {},
  messages = { failed: "VoiceOver did not start", unavailable: "VoiceOver cannot start here" },
}) {
  const errors = [];
  let unavailable;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      errors.push(error);
      unavailable = unrecoverable(error);
      log({ attempt, attempts, message: error.message, code: error.code, signal: error.signal, status: error.status, unavailable });
    }
    if (unavailable) break;
    if (attempt < attempts) {
      try {
        await between(attempt);
      } catch (error) {
        errors.push(error);
        unavailable = unrecoverable(error);
        break;
      }
    }
  }
  const reasons = errors.map(withCauses).join("; ");
  throw Object.assign(
    new AggregateError(errors, unavailable ? `${messages.unavailable}, ${unavailable}: ${reasons}` : `${messages.failed}: ${reasons}`),
    { unavailable },
  );
}

// Start VoiceOver with Guidepup. Refuses to replace an existing session:
// any VoiceOver process after startup is then this run's own, and only
// those are stopped at cleanup. Returns the Guidepup reader.
export async function startVoiceOver({ env = process.env, platform = process.platform, io = systemIo(), guidepup } = {}) {
  assertNativeDesktop({ env, platform });
  if (timedOut) throw new Error("a native operation timed out; refusing to start another reader in this process");
  const refuseExisting = async () => {
    if ((await io.voiceOverProcesses()).size) {
      throw new Error("VoiceOver is already running; use a disposable runner so capture does not replace an existing screen-reader session");
    }
  };
  await refuseExisting();
  const { voiceOver, MacOSApplications } = guidepup ?? await webDependency("@guidepup/guidepup");
  // Recheck immediately before Guidepup can start or stop any process.
  await refuseExisting();
  try {
    // Guidepup bounds its own AppleScript and readiness polling; its retries
    // option counts attempts. Hints ("To click this button, press
    // Control-Option-Space.") arrive a second after an item and spill into
    // the next capture, so they are turned off; descriptions stay on.
    // Guidepup's preferences make the mouse pointer follow the VoiceOver
    // cursor, where Apple's default ignores it. A pointer that follows lands
    // on whatever the cursor reaches, so the page gets mouse events no user
    // with default settings causes: a list that takes focus on hover takes
    // it while the user types. The pointer is put back to Apple's default.
    await withAttempts(
      () => voiceOver.start({ capture: true, timeout: 10000, retries: 1, settings: { ...VOICEOVER_SETTINGS } }),
      {
        attempts: START_ATTEMPTS,
        between: async () => {
          await stopOwnedVoiceOver(await io.voiceOverProcesses(), io);
          await io.sleep(START_RETRY_PAUSE_MS);
        },
        unrecoverable: (error) => hostRefusal(withCauses(error)),
      },
    );
  } catch (error) {
    // The caller never receives this reader, so stop what startup left.
    // Guidepup's stop() is not called: no start() resolved, and Guidepup
    // already tore down its own failed start; its stop() would only report
    // that VoiceOver is not running. Any process left behind is stopped
    // here instead.
    try {
      await stopOwnedVoiceOver(await io.voiceOverProcesses(), io);
    } catch (stopError) {
      throw new AggregateError([error, stopError], `${error.message}; cleanup after failed startup also failed`);
    }
    throw error;
  }
  // No reader existed before, so every VoiceOver process now is this run's.
  let owned;
  try {
    owned = await io.voiceOverProcesses();
  } catch (error) {
    // The caller never receives this reader either, so Guidepup's stop ends it.
    try {
      await deadline(voiceOver.stop({ timeout: 3000, retries: 1 }), 10000, "VoiceOver cleanup");
    } catch (stopError) {
      throw new AggregateError([error, stopError], `${error.message}; cleanup after startup also failed`);
    }
    throw error;
  }
  sessions.set(voiceOver, { io, owned, application: MacOSApplications.Safari, timedOut: false });
  return voiceOver;
}

// Let pending speech finish inside its own capture, and return it. Commands
// settle first so page loads and earlier announcements never land in the
// next command's log. An `action`, such as a navigation, runs inside the
// capture before the wait, so what it makes VoiceOver say is discarded with
// the rest. The settled phrase stays in Guidepup's log on purpose: its
// VoiceOver clear remembers the last entry and the next capture skips it, so
// the command's own clear must find the log non-empty; a second clear on an
// empty log forgets the entry, and the next capture then begins with the
// item VoiceOver spoke before the command.
export async function settleVoiceOver(reader, timeoutMs, { action = async () => {} } = {}) {
  const state = session(reader);
  return deadline((async () => {
    await reader.clearSpokenPhraseLog();
    await reader.capture(async () => {
      await action();
      await awaitQuiet(state.io.lastPhrase, state.io);
    }, { capture: true });
    return speechLog(await reader.spokenPhraseLog());
  })(), timeoutMs + SETTLE.maxMs, "VoiceOver settle", state);
}

// Send one command and return its captured speech. `press` keys go to
// Safari (Tab becomes Option+Tab, see safariKey), except a single character
// that is not a letter or a digit, which is typed (see isTypedCharacter);
// `type` types text; cursor commands act on VoiceOver's current item and take
// no application. The returned capture's context is in captureContext.
// With `focus`, a function returning the page's { title, focused }, the
// cursor is first moved off the web content area (see alignVoiceOverCursor)
// and the settle discards what the move made VoiceOver say. Never retried.
export async function voiceOverCommand(reader, command, argument, timeoutMs, { focus } = {}) {
  const state = session(reader);
  if (command === "press" || command === "type") {
    if (!text(argument)) throw new Error(`VoiceOver ${command} requires ${command === "press" ? "a key" : "text"}`);
  } else if (!VOICEOVER_COMMANDS.includes(command)) {
    throw new Error(`unsupported VoiceOver command: ${command}`);
  } else if (argument !== undefined) {
    throw new Error(`VoiceOver ${command} takes no argument`);
  }
  const typed = command === "type" || (command === "press" && isTypedCharacter(argument));
  const sent = command === "press" && !typed ? safariKey(argument) : argument;
  const label = typed ? `type ${JSON.stringify(argument)}` : command === "press" ? `press ${sent}` : command;
  const cursorMove = focus ? await alignVoiceOverCursor(reader, { focus, timeoutMs, label }) : undefined;
  const settled = await settleVoiceOver(reader, timeoutMs);
  const baseline = await currentPhrase(state.io);
  await reader.clearSpokenPhraseLog();
  const action = typed
    ? reader.type(argument, { capture: true, application: state.application })
    : command === "press"
      ? reader.press(sent, { capture: true, application: state.application })
      : reader[command]({ capture: true });
  await deadline(action, timeoutMs, `VoiceOver ${command}`, state);
  let phrases = speechLog(await reader.spokenPhraseLog());
  if (isSilentCapture(phrases, settled)) {
    const late = await awaitLateSpeech(state.io, baseline);
    if (late.length) phrases = late;
  }
  return recordContext(reader, phrases, label, settled, cursorMove);
}

// Press `key` through the operating system inside one capture that stays
// open `milliseconds` after it, and return that capture's speech. Guidepup
// ends its own captures after about a second of quiet, so an announcement a
// product delays longer (a debounced live region) needs this window. The
// key goes around Guidepup because a key sent through the reader waits
// behind the open capture. Ported from the harness's pressAndListen. `focus`
// works as in voiceOverCommand. Never retried.
export async function voiceOverListen(reader, key, milliseconds, timeoutMs, { focus } = {}) {
  const state = session(reader);
  macosKeyScript(key);
  if (!Number.isInteger(milliseconds) || milliseconds < LISTEN_MS.min || milliseconds > LISTEN_MS.max) {
    throw new Error(`VoiceOver listen window must be an integer from ${LISTEN_MS.min} to ${LISTEN_MS.max} ms`);
  }
  const label = `press ${key} for ${milliseconds} ms`;
  const cursorMove = focus ? await alignVoiceOverCursor(reader, { focus, timeoutMs, label }) : undefined;
  const settled = await settleVoiceOver(reader, timeoutMs);
  await reader.clearSpokenPhraseLog();
  const listen = reader.capture(async () => {
    await state.io.sendKey(key);
    await state.io.sleep(milliseconds);
  }, { capture: true });
  await deadline(listen, milliseconds + timeoutMs, `VoiceOver press ${key} with listen window`, state);
  return recordContext(reader, speechLog(await reader.spokenPhraseLog()), label, settled, cursorMove);
}

// Tell VoiceOver to pass the next key combination to Safari untouched, for
// a key VoiceOver would otherwise take. Sent through Guidepup inside its
// own capture; the key itself follows as a `press`. Like every command it
// settles first, so earlier speech never lands in that capture, and returns
// the capture, with its context in captureContext. Ported from the
// harness's passNextKey. `focus` works as in voiceOverCommand. Never
// retried.
export async function voiceOverPassNextKey(reader, timeoutMs, { focus } = {}) {
  const state = session(reader);
  const label = "pass next key";
  const cursorMove = focus ? await alignVoiceOverCursor(reader, { focus, timeoutMs, label }) : undefined;
  const settled = await settleVoiceOver(reader, timeoutMs);
  await reader.clearSpokenPhraseLog();
  await deadline(
    reader.perform(reader.keyboardCommands.ignoreNextKeyCombination, { capture: true, application: state.application }),
    timeoutMs,
    "VoiceOver pass next key",
    state,
  );
  return recordContext(reader, speechLog(await reader.spokenPhraseLog()), label, settled, cursorMove);
}

// Stop Guidepup's reader, then any process this run started that is still
// running. Both run even when the first fails; any failure is reported.
export async function stopVoiceOver(reader, timeoutMs = 10000) {
  const state = sessions.get(reader);
  if (!state) throw new Error("VoiceOver reader was not started by startVoiceOver");
  sessions.delete(reader);
  const errors = [];
  try {
    await deadline(reader.stop({ timeout: 3000, retries: 1 }), timeoutMs, "VoiceOver cleanup");
  } catch (error) { errors.push(error); }
  try {
    await stopOwnedVoiceOver(state.owned, state.io);
  } catch (error) { errors.push(error); }
  if (errors.length) {
    throw new Error(`VoiceOver cleanup failed; disposable desktop needs recovery: ${errors.map((e) => e.message).join("; ")}`);
  }
}

// Only for tests: forget an earlier timeout in this process.
export function resetVoiceOverTimeoutForTests() {
  timedOut = false;
}
