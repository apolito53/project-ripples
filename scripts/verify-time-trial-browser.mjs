import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { buildAppUrl, createHarnessConfig, ensureServersReady } from "./ripple-smoke-harness.mjs";
import {
  GAMEPAD_BUTTON,
  advanceUntilVisualState,
  advanceWithGamepadInput,
  captureVisualState,
  connectMockGamepad,
  installDeterministicGamepad,
  tapGamepadButton
} from "./gamepad-fixture-harness.mjs";

// This is a gameplay integration check, not a shortcut into the race rules:
// the mocked controller steers the real PlayerRig around the captured course.
const OUTPUT_DIRECTORY = path.resolve("parity-results", "time-trial-smoke");
const MAX_RACE_TICKS = 12_000;
const RACE_DEADLINE_MS = 8 * 60_000;
const DRIVE_CHUNK_TICKS = 6;
const LOOK_AHEAD_SEGMENTS = 6;
const TRACK_IDS = ["ripple-loop", "jetstream", "undertow", "switchback"];
const args = process.argv.slice(2);
const backendOption = args.find((value) => value.startsWith("--renderer="))?.slice("--renderer=".length) ??
  args.find((value) => !value.startsWith("-")) ?? "both";
if (!["both", "webgl", "webgpu"].includes(backendOption)) {
  throw new Error(`Unsupported renderer ${JSON.stringify(backendOption)}; use both, webgl, or webgpu.`);
}
const backendIds = backendOption === "both" ? ["webgl", "webgpu"] : [backendOption];
const diagnosticWebGpu = args.includes("--diagnostic-webgpu");
const config = createHarnessConfig();
const serverScope = await ensureServersReady(config);
const report = {
  startedAt: new Date().toISOString(),
  browserMode: diagnosticWebGpu ? "diagnostic WebGPU flags" : "stock Chrome flags",
  appUrl: config.appUrl,
  results: []
};
let browser;

try {
  await mkdir(OUTPUT_DIRECTORY, { recursive: true });
  browser = await launchBrowser();
  for (const backendId of backendIds) {
    try {
      report.results.push(await verifyBackend(browser, backendId));
    } catch (error) {
      const message = error instanceof Error ? error.stack || error.message : String(error);
      report.results.push({ backendId, passed: false, error: message });
      console.error(`[time-trial:${backendId}] FAILED: ${message}`);
    }
  }
} finally {
  await browser?.close();
  // The shared harness only shuts down children it started, never an existing pair.
  serverScope.shutdown();
  report.finishedAt = new Date().toISOString();
  for (const result of report.results) {
    await writeFile(path.join(OUTPUT_DIRECTORY, `${result.backendId}-report.json`),
      `${JSON.stringify({ ...report, results: [result] }, null, 2)}\n`);
  }
}

if (report.results.some((result) => !result.passed)) process.exitCode = 1;

async function verifyBackend(browserInstance, backendId) {
  const context = await browserInstance.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1
  });
  await installDeterministicGamepad(context);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.stack || error.message}`));
  page.on("crash", () => errors.push("renderer process crashed"));
  const url = buildAppUrl(config, {
    renderer: backendId,
    smokeRun: `time-trial-${backendId}-${Date.now()}`,
    visualCapture: "1"
  });

  try {
    await openApp(page, url, backendId);
    await configureRaceFromMenu(page, backendId);
    await connectMockGamepad(page);
    await page.locator("#start-track-button").click();
    await verifyTrackPicker(page, backendId);
    await tapGamepadButton(page, GAMEPAD_BUTTON.primary);
    await page.locator("#main-menu").waitFor({ state: "hidden" });
    await page.locator(".time-trial__countdown:not([hidden])").waitFor();
    const start = await captureVisualState(page);
    assert.equal(start.backendId, backendId);
    assert.equal(start.playMode, "track");
    assert.equal(start.trackId, "ripple-loop");
    assert.equal(start.timeTrial?.status, "countdown");
    assert.equal(start.timeTrial.lap, 1);
    assert.equal(start.timeTrial.checkpoint, 0);
    assert.equal(start.timeTrial.totalLaps, 3);
    assert.equal(start.timeTrial.totalCheckpoints, 7);
    assert.equal(start.timeTrial.bestSeconds, null, `${backendId} clean browser context already had a best.`);
    assert.equal(start.timeTrialGate?.index, 1);
    assert.ok(start.course?.centerlineSamples?.length >= 8, "The captured course has no navigation samples.");

    const locked = await advanceWithGamepadInput(page, { axes: [0.8, -0.8, 0.8, 0] }, 60);
    assert.equal(locked.timeTrial.status, "countdown");
    assert.equal(locked.timeTrial.elapsedSeconds, 0);
    assertNear(planarDistance(locked.player.position, start.player.position), 0, 0.001, "countdown movement lock");
    assertNear(angleDistance(locked.player.facingYawRadians, start.player.facingYawRadians), 0, 0.001, "countdown steering lock");
    assertNear(planarDistance(locked.camera.position, start.camera.position), 0, 0.001, "countdown camera lock");
    await page.screenshot({ path: screenshotPath(backendId, "countdown") });

    const racing = await assertCountdownBoundary(page, locked);
    assert.equal(racing.timeTrial.checkpoint, 0);
    await page.locator(".time-trial__hud:not([hidden])").waitFor();
    await assertPauseFreezesRace(page, racing);
    await assertVisualChangeKeepsRace(page);

    const completed = await withDeadline(driveRace(page, backendId), RACE_DEADLINE_MS, `${backendId} race`);
    const trial = completed.snapshot.timeTrial;
    assert.equal(trial.status, "finished");
    assert.equal(trial.lap, 3);
    assert.equal(trial.lapTimesSeconds.length, 3);
    assert.ok(trial.lapTimesSeconds.every((value) => Number.isFinite(value) && value > 0));
    assertNear(trial.lapTimesSeconds.reduce((sum, value) => sum + value, 0), trial.elapsedSeconds, 0.0001, "split sum");
    assert.equal(trial.isNewBest, true);
    assertNear(trial.bestSeconds, trial.elapsedSeconds, 0.0001, "first-run personal best");
    assert.equal(trial.storageStatus, "available");
    assert.deepEqual(completed.transitions.map((transition) => transition.ordinal), Array.from({ length: 24 }, (_, i) => i + 1));
    await assertResultsUi(page, trial);
    await page.screenshot({ path: screenshotPath(backendId, "results") });

    assert.equal(await page.locator("[data-trial-retry]").evaluate((element) => document.activeElement === element), true,
      "Results did not focus the Race Again button.");
    await tapGamepadButton(page, GAMEPAD_BUTTON.primary);
    const retry = await captureVisualState(page);
    assert.equal(retry.timeTrial.status, "countdown");
    assert.equal(retry.timeTrial.lap, 1);
    assert.equal(retry.timeTrial.checkpoint, 0);
    assert.equal(retry.timeTrial.elapsedSeconds, 0);
    assert.deepEqual(retry.timeTrial.lapTimesSeconds, []);
    assertNear(retry.timeTrial.bestSeconds, trial.bestSeconds, 0.0001, "best after retry");
    await page.locator(".time-trial__results").waitFor({ state: "hidden" });

    // Reload the real app in the same isolated browser context; no record is
    // injected or edited. Reapply the same player-visible setup to select the
    // same setup-scoped record.
    await page.reload({ waitUntil: "domcontentloaded", timeout: 45_000 });
    await waitForApp(page, backendId);
    await configureRaceFromMenu(page, backendId);
    await connectMockGamepad(page);
    await page.locator("#start-track-button").click();
    await page.locator('[data-track-id="ripple-loop"]').click();
    const reloaded = await captureVisualState(page);
    assert.equal(reloaded.timeTrial.status, "countdown");
    assertNear(reloaded.timeTrial.bestSeconds, trial.bestSeconds, 0.0001, "best after reload");
    assert.equal(reloaded.timeTrial.storageStatus, "available");
    assert.equal((await page.locator("[data-trial-best-time]").textContent())?.trim(), formatTime(trial.bestSeconds));

    await verifyRetryAndSetupScope(page, reloaded, trial.bestSeconds);
    const otherTracks = await driveOtherTracks(page, backendId, reloaded);
    await smokeArena(page, backendId);
    await verifyTouchReset(browserInstance, backendId, url);
    assert.deepEqual(errors, [], `${backendId} emitted browser errors: ${errors.join("\n")}`);
    console.log(`[time-trial:${backendId}] OK: 4 tracks, 96 ordered gates, 12 laps, retry, pause and independent bests`);
    return {
      backendId,
      passed: true,
      raceTicks: completed.ticks,
      timeSeconds: trial.elapsedSeconds,
      lapTimesSeconds: trial.lapTimesSeconds,
      otherTracks,
      checks: [
        "menu entry, countdown input lock and movement-clock synchronization at GO",
        "pause freezes clock and player; resume advances clock",
        "quality changes preserve the running trial",
        "all gates crossed forward and within their width in order",
        "three lap splits, results and first personal best",
        "results controller selection, pause retry and keyboard retry",
        "personal best persists after reload and is scoped to the handling setup",
        "track picker, distinct playable layouts, Change Track and independent records",
        "held touch capture is released on retry and only a fresh touch moves the player",
        "Training and Arena entry, and player changelog"
      ],
      transitions: completed.transitions,
      screenshots: [screenshotPath(backendId, "countdown"), screenshotPath(backendId, "results")]
    };
  } catch (error) {
    await page.screenshot({ path: screenshotPath(backendId, "failure") }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}

async function openApp(page, url, backendId) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await waitForApp(page, backendId);
}

async function verifyTrackPicker(page, backendId) {
  const cards = page.locator(".track-card");
  assert.deepEqual(await cards.evaluateAll((items) => items.map((card) => card.dataset.trackId)), TRACK_IDS);
  assert.equal(await page.locator("#menu-toggle").isVisible(), false);
  await page.screenshot({ path: screenshotPath(backendId, "tracks") });
  await tapGamepadButton(page, GAMEPAD_BUTTON.dpadRight);
  assert.equal(await page.locator(":focus").getAttribute("data-track-id"), "jetstream");
  await tapGamepadButton(page, GAMEPAD_BUTTON.secondary);
  assert.equal(await page.locator(":focus").getAttribute("id"), "start-track-button");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator(":focus").getAttribute("data-track-id"), "undertow");
  await page.keyboard.press("Escape");
  await tapGamepadButton(page, GAMEPAD_BUTTON.primary);
  assert.equal(await page.locator(":focus").getAttribute("data-track-id"), "ripple-loop");
}

async function driveOtherTracks(page, backendId, original) {
  const results = [];
  const digests = new Set([original.course.wallDigest]);
  const masks = new Set([original.course.maskDigest]);
  await page.locator("#menu-toggle").click();
  await page.locator("#exit-to-main-menu-button").click();
  await page.locator("#start-track-button").click();
  for (const id of TRACK_IDS.slice(1)) {
    const card = page.locator(`[data-track-id="${id}"]`);
    assert.equal(await card.locator("b").textContent(), "—");
    await card.click();
    const initial = await captureVisualState(page);
    assert.equal(initial.trackId, id);
    assert.equal(new URL(page.url()).searchParams.get("track"), id);
    assert.equal(await page.locator(".time-trial__map .track-map").isVisible(), true);
    assert.equal(initial.timeTrial.status, "countdown");
    assert.equal(initial.timeTrial.bestSeconds, null, `${id} inherited another track's best`);
    assertNear(planarDistance(initial.player.position, initial.course.centerlineSamples[0]), 0, 0.001, "track spawn");
    assert.equal(digests.has(initial.course.wallDigest), false, `${id} kept another track's walls`);
    assert.equal(masks.has(initial.course.maskDigest), false, `${id} kept another track's mask`);
    digests.add(initial.course.wallDigest);
    masks.add(initial.course.maskDigest);
    await assertCountdownBoundary(page, initial);
    if (id === "switchback") {
      await assertVisualChangeKeepsRace(page);
      const resized = await captureVisualState(page);
      assert.equal(resized.course.wallDigest, initial.course.wallDigest);
      assert.equal(resized.course.maskDigest, initial.course.maskDigest);
    }
    const label = `${backendId}:${id}`;
    const completed = await withDeadline(driveRace(page, label), RACE_DEADLINE_MS, label);
    const trial = completed.snapshot.timeTrial;
    assert.equal(trial.isNewBest, true);
    assert.equal(trial.storageStatus, "available");
    assert.deepEqual(completed.transitions.map((item) => item.ordinal), Array.from({ length: 24 }, (_, i) => i + 1));
    await assertResultsUi(page, trial);
    await page.locator("[data-trial-tracks]").click();
    // Leave the last steering input held past the controller repeat interval.
    await page.waitForTimeout(380);
    assert.equal(await page.locator(":focus").getAttribute("data-track-id"), id);
    assert.equal(await card.locator("b").textContent(), formatTime(trial.elapsedSeconds));
    results.push({ id, timeSeconds: trial.elapsedSeconds, transitions: completed.transitions });
  }
  const originalCard = page.locator('[data-track-id="ripple-loop"]');
  assert.equal(await originalCard.locator("b").textContent(), formatTime(original.timeTrial.bestSeconds));
  await page.screenshot({ path: screenshotPath(backendId, "records") });
  await page.locator(".track-picker__back").click();
  await page.locator("#start-training-button").click();
  const training = await captureVisualState(page);
  assert.equal(training.course.wallDigest, original.course.wallDigest, "Training must use the original layout");
  assert.equal(training.timeTrial, null);
  await page.locator("#menu-toggle").click();
  await page.locator("#exit-to-main-menu-button").click();
  await page.locator("#start-track-button").click();
  await originalCard.click();
  const restored = await captureVisualState(page);
  assert.equal(restored.course.wallDigest, original.course.wallDigest);
  assert.equal(restored.course.maskDigest, original.course.maskDigest);
  assert.equal(restored.timeTrial.bestSeconds, original.timeTrial.bestSeconds);
  return results;
}

async function waitForApp(page, backendId) {
  await page.waitForFunction(() => window.__rippleVisualCapture?.enabled === true, undefined, { timeout: 30_000 });
  await page.evaluate(() => window.__rippleVisualCapture.ready());
  await page.locator(`canvas[data-renderer-backend="${backendId}"]`).waitFor({ state: "visible", timeout: 30_000 });
  await page.locator("#main-menu:not([hidden])").waitFor();
}

async function configureRaceFromMenu(page, backendId) {
  // Use the actual Training and pause menu controls; this also exercises the
  // unaffected mode before entering the race. These settings make the browser
  // drive bounded while leaving the course and handling entirely in-game.
  await page.locator("#start-training-button").click();
  await page.locator("#training-hud:not([hidden])").waitFor();
  const training = await captureVisualState(page);
  assert.equal(training.playMode, "training", `${backendId} Training did not start.`);
  assert.equal(training.training?.stepId, "camera-orbit");
  await page.locator("#menu-toggle").click();
  await page.locator("#scene-menu-backdrop:not([hidden])").waitFor();
  await page.locator("#quality-select").selectOption("clean");
  await page.locator("#settings-tab-field").click();
  await page.locator("#arena-radius-slider").press("Home");
  await page.locator("#settings-tab-movement").click();
  await page.locator("#base-speed-slider").press("End");
  assert.equal(await page.locator("#arena-radius-slider").inputValue(), "100");
  assert.equal(await page.locator("#base-speed-slider").inputValue(), "30");
  await page.waitForTimeout(400); // The existing field slider debounces its rebuild.
  await page.locator("#exit-to-main-menu-button").click();
  await page.locator("#main-menu:not([hidden])").waitFor();
}

async function assertCountdownBoundary(page, locked) {
  const input = { axes: [0, -1, 0, 0] };
  const stepSeconds = locked.fixedStepSeconds;
  const leadTicks = Math.max(0, Math.floor(locked.timeTrial.countdownSeconds / stepSeconds) - 1);
  let previous = leadTicks ? await advanceWithGamepadInput(page, input, leadTicks) : locked;
  assert.equal(previous.timeTrial.status, "countdown");
  assert.equal(previous.timeTrial.elapsedSeconds, 0);
  assertNear(planarDistance(previous.player.position, locked.player.position), 0, 0.000001, "movement before GO");

  let firstRacing = null;
  for (let count = 0; count < 4 && !firstRacing; count += 1) {
    const next = await advanceWithGamepadInput(page, input, 1);
    if (next.timeTrial.status === "countdown") {
      assert.equal(next.timeTrial.elapsedSeconds, 0);
      assertNear(planarDistance(next.player.position, locked.player.position), 0, 0.000001, "last countdown movement");
    } else {
      assert.equal(next.timeTrial.status, "racing");
      const racingRemainder = Math.max(0, stepSeconds - previous.timeTrial.countdownSeconds);
      assertNear(next.timeTrial.elapsedSeconds, racingRemainder, 0.000001, "GO frame race-clock remainder");
      if (racingRemainder > 0.000001) {
        assert.ok(planarDistance(next.player.position, previous.player.position) > 0.0000001,
          "The GO frame credited race time while the held movement input was still frozen.");
      }
      firstRacing = next;
    }
    previous = next;
  }
  assert.ok(firstRacing, "Countdown did not finish at the expected fixed-step boundary.");
  const following = await advanceWithGamepadInput(page, input, 1);
  assertNear(following.timeTrial.elapsedSeconds - firstRacing.timeTrial.elapsedSeconds, stepSeconds, 0.000001, "first full racing frame");
  assert.ok(planarDistance(following.player.position, firstRacing.player.position) > 0.0000001,
    "Held movement input did not move the player after GO.");
  return following;
}

async function verifyTouchReset(browserInstance, backendId, url) {
  const touchContext = await browserInstance.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true
  });
  await installDeterministicGamepad(touchContext);
  const page = await touchContext.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.stack || error.message));
  const touch = await touchContext.newCDPSession(page);
  const stick = page.locator('[data-stick="move"]');

  try {
    await openApp(page, url, backendId);
    await page.locator("#start-track-button").tap();
    await page.locator('[data-track-id="undertow"]').tap();
    await advanceUntilVisualState(page, {}, (snapshot) => snapshot.timeTrial?.status === "racing", "touch countdown", {
      maxTicks: 200, chunkTicks: 10
    });
    await page.locator("#mobile-controls:not([hidden])").waitFor();
    const box = await stick.boundingBox();
    assert.ok(box, "The move touch stick is not visible.");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await stick.evaluate((element) => {
      element.addEventListener("pointerdown", (event) => {
        element.dataset.smokePointerId = String(event.pointerId);
      }, { once: true });
    });
    const start = await captureVisualState(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 30, id: 1 }] });
    const pointerId = Number(await stick.getAttribute("data-smoke-pointer-id"));
    assert.ok(Number.isInteger(pointerId) && pointerId > 0, "Touch did not produce a pointerdown on the move stick.");
    assert.equal(await stick.evaluate((element, id) => element.hasPointerCapture(id), pointerId), true,
      "Move stick did not capture the active touch.");
    const moving = await advanceWithGamepadInput(page, {}, 20);
    assert.ok(planarDistance(moving.player.position, start.player.position) > 0.01, "Touch stick did not move the player.");

    await page.keyboard.press("r");
    const retry = await captureVisualState(page);
    assert.equal(retry.timeTrial.status, "countdown");
    assertNear(planarDistance(retry.player.position, start.player.position), 0, 0.001, "touch retry spawn");
    assert.equal(await stick.evaluate((element, id) => element.hasPointerCapture(id), pointerId), false,
      "Retry retained pointer capture for the old touch.");
    const afterGo = await advanceUntilVisualState(page, {}, (snapshot) => snapshot.timeTrial?.status === "racing", "touch retry countdown", {
      maxTicks: 200, chunkTicks: 10
    });
    await page.locator("#mobile-controls:not([hidden])").waitFor();
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 10, y: y - 35, id: 1 }] });
    const staleMove = await advanceWithGamepadInput(page, {}, 20);
    assertNear(planarDistance(staleMove.player.position, afterGo.player.position), 0, 0.000001,
      "old held touch moved the player after retry");
    assertNear(staleMove.player.speed, 0, 0.000001, "old held touch speed after retry");
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 2 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 30, id: 2 }] });
    const freshMove = await advanceWithGamepadInput(page, {}, 20);
    assert.ok(planarDistance(freshMove.player.position, staleMove.player.position) > 0.01,
      "A fresh touch did not regain movement after retry.");
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.deepEqual(errors, [], `${backendId} touch verification emitted page errors.`);
  } catch (error) {
    await page.screenshot({ path: screenshotPath(backendId, "touch-failure") }).catch(() => {});
    throw error;
  } finally {
    await touch.detach().catch(() => {});
    await touchContext.close();
  }
}

async function assertPauseFreezesRace(page, previous) {
  await page.locator("#menu-toggle").click();
  await page.locator("#scene-menu-backdrop:not([hidden])").waitFor();
  const paused = await captureVisualState(page);
  await page.waitForTimeout(700);
  const stillPaused = await captureVisualState(page);
  assertNear(stillPaused.timeTrial.elapsedSeconds, paused.timeTrial.elapsedSeconds, 0.000001, "paused race clock");
  assertNear(planarDistance(stillPaused.player.position, paused.player.position), 0, 0.000001, "paused player position");
  assert.equal(stillPaused.timeTrial.lap, previous.timeTrial.lap);
  await page.locator("#resume-button").click();
  await page.locator("#scene-menu-backdrop").waitFor({ state: "hidden" });
  const resumed = await advanceWithGamepadInput(page, {}, 12);
  assert.ok(resumed.timeTrial.elapsedSeconds > paused.timeTrial.elapsedSeconds, "Race clock did not resume.");
}

async function assertVisualChangeKeepsRace(page) {
  for (const quality of ["pretty", "clean"]) {
    await page.locator("#menu-toggle").click();
    await page.locator("#settings-tab-graphics").click();
    const before = await captureVisualState(page);
    await page.locator("#quality-select").selectOption(quality);
    await page.waitForTimeout(400);
    await page.locator("#resume-button").click();
    const after = await advanceWithGamepadInput(page, {}, 1);
    assert.equal(after.qualityId, quality);
    assert.equal(after.timeTrial.status, "racing", `Changing quality to ${quality} restarted the trial.`);
    assert.equal(after.timeTrial.lap, before.timeTrial.lap);
    assert.equal(after.timeTrial.checkpoint, before.timeTrial.checkpoint);
    assert.ok(after.timeTrial.elapsedSeconds > before.timeTrial.elapsedSeconds,
      `Changing quality to ${quality} reset or froze the trial clock.`);
  }
}

async function verifyRetryAndSetupScope(page, start, bestSeconds) {
  await advanceUntilVisualState(page, {}, (snapshot) => snapshot.timeTrial?.status === "racing", "reloaded countdown", {
    maxTicks: 190, chunkTicks: 10
  });
  const moved = await advanceWithGamepadInput(page, { axes: [0, -1, 0, 0] }, 45);
  assert.ok(planarDistance(moved.player.position, start.player.position) > 0.1, "The retry fixture did not move before retrying.");
  await page.locator("#menu-toggle").click();
  await page.locator("#retry-time-trial-button").click();
  let retry = await captureVisualState(page);
  assert.equal(retry.timeTrial.status, "countdown");
  assert.equal(retry.timeTrial.elapsedSeconds, 0);
  assertNear(planarDistance(retry.player.position, start.player.position), 0, 0.001, "pause retry spawn");
  assertNear(retry.timeTrial.bestSeconds, bestSeconds, 0.0001, "pause retry best");

  retry = await advanceWithGamepadInput(page, {}, 30);
  assert.ok(retry.timeTrial.countdownSeconds < 3);
  await page.keyboard.press("r");
  retry = await captureVisualState(page);
  assert.equal(retry.timeTrial.status, "countdown");
  assertNear(retry.timeTrial.countdownSeconds, 3, 0.0001, "keyboard retry countdown");
  assertNear(retry.timeTrial.bestSeconds, bestSeconds, 0.0001, "keyboard retry best");

  // Records belong to the chosen handling setup. Changing it starts a fresh
  // trial without importing the old best; restoring it brings that record back.
  await page.locator("#menu-toggle").click();
  await page.locator("#settings-tab-movement").click();
  await page.locator("#base-speed-slider").press("ArrowLeft");
  await page.locator("#resume-button").click();
  let changed = await advanceWithGamepadInput(page, {}, 1);
  assert.equal(changed.timeTrial.status, "countdown");
  assert.equal(changed.timeTrial.bestSeconds, null, "A different setup inherited the previous best.");

  await page.locator("#menu-toggle").click();
  await page.locator("#settings-tab-movement").click();
  await page.locator("#base-speed-slider").press("End");
  await page.locator("#resume-button").click();
  changed = await advanceWithGamepadInput(page, {}, 1);
  assert.equal(changed.timeTrial.status, "countdown");
  assertNear(changed.timeTrial.bestSeconds, bestSeconds, 0.0001, "restored setup best");
}

async function driveRace(page, backendId) {
  let snapshot = await captureVisualState(page);
  let ticks = 0;
  const transitions = [];
  while (ticks < MAX_RACE_TICKS && snapshot.timeTrial?.status !== "finished") {
    assert.equal(snapshot.timeTrial?.status, "racing", `Race unexpectedly left racing state: ${JSON.stringify(summarize(snapshot))}`);
    const previous = snapshot;
    const target = selectForwardCourseTarget(snapshot);
    const axes = createCameraRelativeMovementAxes(snapshot, target);
    const step = Math.min(DRIVE_CHUNK_TICKS, MAX_RACE_TICKS - ticks);
    snapshot = await advanceWithGamepadInput(page, { axes }, step);
    ticks += step;
    const priorOrdinal = raceOrdinal(previous.timeTrial);
    const ordinal = raceOrdinal(snapshot.timeTrial);
    assert.ok(ordinal >= priorOrdinal && ordinal <= priorOrdinal + 1,
      `${backendId} gate order skipped or reversed: ${JSON.stringify({ previous: summarize(previous), next: summarize(snapshot) })}`);
    if (ordinal !== priorOrdinal) {
      assertCrossedGate(previous.player.position, snapshot.player.position, previous.timeTrialGate);
      transitions.push({ ordinal, lap: snapshot.timeTrial.lap, checkpoint: snapshot.timeTrial.checkpoint, tick: snapshot.tick });
      console.log(`[time-trial:${backendId}] crossed ${ordinal}/24 (lap ${snapshot.timeTrial.lap}, tick ${snapshot.tick})`);
    }
  }
  assert.equal(snapshot.timeTrial?.status, "finished",
    `${backendId} did not finish within ${MAX_RACE_TICKS} ticks: ${JSON.stringify(summarize(snapshot))}`);
  return { snapshot, ticks, transitions };
}

function selectForwardCourseTarget(snapshot) {
  const samples = snapshot.course?.centerlineSamples ?? [];
  assert.ok(samples.length > LOOK_AHEAD_SEGMENTS, "Missing centerline samples while driving.");
  let nearestIndex = 0;
  let nearestDistance = Infinity;
  for (let index = 0; index < samples.length; index += 1) {
    const distance = planarDistance(snapshot.player.position, samples[index]);
    if (distance >= nearestDistance) continue;
    nearestDistance = distance;
    nearestIndex = index;
  }
  return samples[(nearestIndex + LOOK_AHEAD_SEGMENTS) % samples.length];
}

function createCameraRelativeMovementAxes(snapshot, target) {
  const player = snapshot.player.position;
  const camera = snapshot.camera.position;
  const desiredLength = Math.hypot(target.x - player.x, target.z - player.z);
  const cameraLength = Math.hypot(player.x - camera.x, player.z - camera.z);
  assert.ok(desiredLength > 0.0001 && cameraLength > 0.0001, "Cannot calculate controller steering.");
  const directionX = (target.x - player.x) / desiredLength;
  const directionZ = (target.z - player.z) / desiredLength;
  const forwardX = (player.x - camera.x) / cameraLength;
  const forwardZ = (player.z - camera.z) / cameraLength;
  return [directionX * -forwardZ + directionZ * forwardX, -(directionX * forwardX + directionZ * forwardZ), 0, 0];
}

function raceOrdinal(trial) {
  return trial.status === "finished" ? 24 : (trial.lap - 1) * 8 + trial.checkpoint;
}

function assertCrossedGate(from, to, gate) {
  assert.ok(gate, "The previous capture had no expected gate.");
  const forwardX = Math.sin(gate.facingYaw);
  const forwardZ = Math.cos(gate.facingYaw);
  const fromX = from.x - gate.position.x;
  const fromZ = from.z - gate.position.z;
  const toX = to.x - gate.position.x;
  const toZ = to.z - gate.position.z;
  const start = fromX * forwardX + fromZ * forwardZ;
  const end = toX * forwardX + toZ * forwardZ;
  assert.ok(start <= 0.0001 && end > -0.0001, `Gate ${gate.index} was not crossed forward.`);
  const fraction = -start / (end - start);
  const x = fromX + (toX - fromX) * fraction;
  const z = fromZ + (toZ - fromZ) * fraction;
  assert.ok(Math.abs(x * forwardZ - z * forwardX) <= gate.widthSceneUnits * 0.5 + 0.01,
    `Gate ${gate.index} was crossed outside its width.`);
}

async function assertResultsUi(page, trial) {
  await page.locator(".time-trial__results:not([hidden])").waitFor();
  assert.equal((await page.locator("#time-trial-result-title").textContent())?.trim(), "New Personal Best");
  assert.equal((await page.locator(".time-trial__result-time").textContent())?.trim(), formatTime(trial.elapsedSeconds));
  const splits = page.locator(".time-trial__splits li");
  assert.equal(await splits.count(), 3);
  for (let index = 0; index < 3; index += 1) {
    assert.equal((await splits.nth(index).locator("span").textContent())?.trim(), `Lap ${index + 1}`);
    assert.equal((await splits.nth(index).locator("strong").textContent())?.trim(), formatTime(trial.lapTimesSeconds[index]));
    assert.equal(await splits.nth(index).isVisible(), true);
  }
}

async function smokeArena(page, backendId) {
  await page.locator("#menu-toggle").click();
  await page.locator("#exit-to-main-menu-button").click();
  await page.locator("#start-arena-button").click();
  const arena = await advanceWithGamepadInput(page, {}, 1);
  assert.equal(arena.playMode, "arena", `${backendId} Arena did not start.`);
  assert.equal(await page.locator("#time-trial").isHidden(), true, `${backendId} showed the race HUD in Arena.`);
  await page.locator("#menu-toggle").click();
  await page.locator("#exit-to-main-menu-button").click();
  await page.locator("#main-menu-version-link").click();
  await page.locator("#changelog-backdrop:not([hidden])").waitFor();
  assert.equal(await page.locator("#changelog-dialog").isVisible(), true);
  assert.ok((await page.locator("#changelog-content").innerText()).includes("Time trial racing"),
    `${backendId} changelog did not show the Time trial racing notes.`);
  assert.ok((await page.locator("#changelog-content").innerText()).includes("Three new tracks"));
  await page.locator("#changelog-close").click();
  await page.locator("#changelog-backdrop").waitFor({ state: "hidden" });
}

function formatTime(seconds) {
  const milliseconds = Math.round(seconds * 1000);
  return `${Math.floor(milliseconds / 60_000)}:${String(Math.floor(milliseconds / 1000) % 60).padStart(2, "0")}.${String(milliseconds % 1000).padStart(3, "0")}`;
}

function screenshotPath(backendId, stage) {
  return path.join(OUTPUT_DIRECTORY, `${backendId}-${stage}.png`);
}

function planarDistance(left, right) {
  return Math.hypot(left.x - right.x, left.z - right.z);
}

function angleDistance(left, right) {
  return Math.abs(Math.atan2(Math.sin(left - right), Math.cos(left - right)));
}

function assertNear(actual, expected, tolerance, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected} +/- ${tolerance}, got ${actual}.`);
}

function summarize(snapshot) {
  return { tick: snapshot.tick, player: snapshot.player, trial: snapshot.timeTrial, gate: snapshot.timeTrialGate };
}

function withDeadline(promise, milliseconds, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} exceeded ${milliseconds}ms.`)), milliseconds); })
  ]).finally(() => clearTimeout(timer));
}

async function launchBrowser() {
  const options = { headless: process.env.RIPPLE_BROWSER_HEADLESS !== "0" };
  if (process.env.RIPPLE_CHROME_CHANNEL) options.channel = process.env.RIPPLE_CHROME_CHANNEL;
  else if (process.platform === "win32") options.channel = "chrome";
  if (diagnosticWebGpu) options.args = ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist"];
  return chromium.launch(options);
}
