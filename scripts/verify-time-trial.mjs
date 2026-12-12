import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

async function loadModule(name) {
  const sourcePath = path.resolve("src", name);
  const source = await readFile(sourcePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: sourcePath
  }).outputText;
  // A data URL has no parent directory for resolving bare package imports.
  const code = transpiled.replace('from "three"', `from "${import.meta.resolve("three")}"`);
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

const { TimeTrial, formatTimeTrialTime } = await loadModule("timeTrial.ts");
const { TRACK_LAYOUTS, RIPPLE_LOOP, resolveTrackLayout, createTrackCurve, getTrackWidthMeters, createTimeTrialSetupKey } =
  await loadModule("trackLayouts.ts");

const settings = {
  arenaRadiusMeters: 200,
  playerSpeed: { baseSpeedMetersPerSecond: 10, boostSpeedMetersPerSecond: 37 },
  surfaceGrip: 1
};
assert.equal(resolveTrackLayout(null), RIPPLE_LOOP);
assert.equal(resolveTrackLayout("unknown"), RIPPLE_LOOP);
assert.equal(createTimeTrialSetupKey(settings, RIPPLE_LOOP, 92),
  '["ripple-loop-v1",200,92,56.66666666666667,0.46,10,37,1]', "Preserve the original personal best key");
const keys = new Set();
for (const layout of TRACK_LAYOUTS) {
  assert.equal(resolveTrackLayout(layout.id), layout);
  keys.add(createTimeTrialSetupKey(settings, layout, 92));
  for (const radius of [100, 200, 400]) {
    const label = `${layout.name} at ${radius} m`;
    const curve = createTrackCurve(layout, radius);
    const halfWidth = getTrackWidthMeters(layout, radius) / 2;
    const points = curve.getSpacedPoints(384);
    assert.ok(points[0].distanceTo(points.at(-1)) < 1e-6, `${label} isn't closed`);
    for (const [i, point] of points.entries()) {
      const { x, z } = curve.getTangentAt(i / 384);
      for (const side of [-1, 1]) {
        const wall = point.clone();
        wall.x -= side * z * halfWidth;
        wall.z += side * x * halfWidth;
        // At minimum radius the legacy outer edge extends past the field.
        if (layout !== RIPPLE_LOOP) assert.ok(wall.length() <= radius, `${label} leaves the field at ${i}`);
        // A closer section would swallow this wall, letting a pod cut the bend.
        assert.ok(points.every((other) => wall.distanceToSquared(other) >= halfWidth ** 2 - 1e-6),
          `${label} has overlapping track at sample ${i}`);
      }
    }
  }
}
assert.equal(keys.size, TRACK_LAYOUTS.length, "Each layout needs an independent best");

const circle = {
  samplePointAt(fraction) {
    const angle = fraction * Math.PI * 2;
    return { x: 100 * Math.cos(angle), z: 100 * Math.sin(angle) };
  },
  getFacingYawAt(fraction) { return -fraction * Math.PI * 2; },
  getTrackWidthMeters() { return 8; },
  getSceneUnitsPerMeter() { return 2; }
};
const startPosition = circle.samplePointAt(0);

function makeStorage() {
  const values = new Map();
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); }
  };
}

function startRace(trial, setup = "circle", position = startPosition) {
  trial.start(circle, setup, position);
  assert.equal(trial.getSnapshot().status, "countdown");
  assert.equal(trial.getSnapshot().countdownSeconds, 3);
  trial.update(3, position);
  assert.equal(trial.getSnapshot().status, "racing");
}

// Travel along a repeatable polyline with each crossing halfway between
// samples. Subdividing each straight segment must not change the result.
function completeRace(trial, speedFactor = 1, subdivisions = 1) {
  let previous = startPosition;
  for (let sample = 0; sample <= 24; sample += 1) {
    const position = circle.samplePointAt((1 + 2 * sample) / 16);
    const duration = (sample === 0 ? 1 : 2) * speedFactor;
    for (let part = 1; part <= subdivisions; part += 1) {
      const ratio = part / subdivisions;
      trial.update(duration / subdivisions, {
        x: previous.x + (position.x - previous.x) * ratio,
        z: previous.z + (position.z - previous.z) * ratio
      });
    }
    previous = position;
  }
  return trial.getSnapshot();
}

function pointAtGate(gate, forward, lateral = 0) {
  const dx = Math.sin(gate.facingYaw);
  const dz = Math.cos(gate.facingYaw);
  return {
    x: gate.position.x + dx * forward + dz * lateral,
    z: gate.position.z + dz * forward - dx * lateral
  };
}

function close(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${label}: expected ${expected}, got ${actual}`);
}

// Full run, ordered events, interpolation, finish lock, persistence, and setup isolation.
const storage = makeStorage();
const events = [];
const trial = new TimeTrial({ storage, onEvent: (event) => events.push(event) });
startRace(trial);
const initialGate = trial.getNextGate();
assert.equal(initialGate.index, 1);
assert.equal(initialGate.fraction, 1 / 8);
assert.equal(initialGate.widthSceneUnits, 16);
const result = completeRace(trial);
assert.equal(result.status, "finished");
assert.equal(result.lap, 3);
assert.equal(result.checkpoint, 7);
close(result.elapsedSeconds, 48, "finish crossing time");
assert.equal(result.lapTimesSeconds.length, 3);
result.lapTimesSeconds.forEach((time, index) => close(time, 16, `lap ${index + 1}`));
assert.equal(result.isNewBest, true);
close(result.bestSeconds, 48, "first best");
assert.equal(result.storageStatus, "available");
assert.equal(trial.readBest("circle").bestSeconds, 48);
assert.equal(trial.readBest("another setup").bestSeconds, null);
assert.deepEqual(trial.getSnapshot(), result, "Reading the track list changed the race");
assert.equal(trial.getNextGate(), null);
assert.deepEqual(events.map((event) => event.type).reduce((counts, type) => {
  counts[type] = (counts[type] ?? 0) + 1;
  return counts;
}, {}), { start: 1, checkpoint: 21, lap: 3, finish: 1 });
assert.equal(events[0].snapshot.status, "countdown");
close(events.at(-1).snapshot.elapsedSeconds, 48, "event uses crossing time");
trial.update(100, startPosition);
close(trial.getSnapshot().elapsedSeconds, 48, "finished time freezes");

const reloaded = new TimeTrial({ storage });
startRace(reloaded);
close(reloaded.getSnapshot().bestSeconds, 48, "fresh instance loads personal best");
completeRace(reloaded, 1.25);
assert.equal(reloaded.getSnapshot().isNewBest, false);
close(reloaded.getSnapshot().bestSeconds, 48, "slower result preserves best");
startRace(reloaded, "another setup");
assert.equal(reloaded.getSnapshot().bestSeconds, null);
startRace(reloaded);
completeRace(reloaded, 0.75);
close(new TimeTrial({ storage }).getSnapshot().elapsedSeconds, 0, "new instance starts inactive");
const fasterReload = new TimeTrial({ storage });
startRace(fasterReload);
close(fasterReload.getSnapshot().bestSeconds, 36, "faster best persisted");

const subdivided = new TimeTrial({ storage: null });
startRace(subdivided);
const dividedResult = completeRace(subdivided, 1, 4);
close(dividedResult.elapsedSeconds, result.elapsedSeconds, "subdivided finish");
dividedResult.lapTimesSeconds.forEach((time, index) => close(time, result.lapTimesSeconds[index], `subdivided lap ${index + 1}`));

// Reverse crossings and crossing outside the entire gate width do not count.
const probe = new TimeTrial({ storage: null });
startRace(probe);
const firstGate = probe.getNextGate();
const before = pointAtGate(firstGate, -2);
const after = pointAtGate(firstGate, 2);
startRace(probe, "reverse", after);
probe.update(1, before);
assert.equal(probe.getSnapshot().checkpoint, 0);
probe.update(1, after);
assert.equal(probe.getSnapshot().checkpoint, 1);

const outsideBefore = pointAtGate(firstGate, -2, 8.01);
const outsideAfter = pointAtGate(firstGate, 2, 8.01);
startRace(probe, "outside", outsideBefore);
probe.update(1, outsideAfter);
assert.equal(probe.getSnapshot().checkpoint, 0);
// Boundary crossings count at the actual, full-width edge.
const edgeBefore = pointAtGate(firstGate, -2, 8);
const edgeAfter = pointAtGate(firstGate, 2, 8);
startRace(probe, "edge", edgeBefore);
probe.update(1, edgeAfter);
assert.equal(probe.getSnapshot().checkpoint, 1);

// A checkpoint ahead of the expected one, and repeated finish crossings,
// cannot be used to skip the required order or farm laps.
const nextYaw = circle.getFacingYawAt(2 / 8);
const secondGate = { position: circle.samplePointAt(2 / 8), facingYaw: nextYaw };
startRace(probe, "wrong-order", pointAtGate(secondGate, -2));
probe.update(1, pointAtGate(secondGate, 2));
assert.equal(probe.getSnapshot().checkpoint, 0);
const finishGate = { position: circle.samplePointAt(0), facingYaw: circle.getFacingYawAt(0) };
startRace(probe, "finish-farming", pointAtGate(finishGate, -2));
for (let count = 0; count < 4; count += 1) {
  probe.update(1, pointAtGate(finishGate, 2));
  probe.update(1, pointAtGate(finishGate, -2));
}
assert.equal(probe.getSnapshot().checkpoint, 0);
assert.equal(probe.getSnapshot().lap, 1);
assert.deepEqual(probe.getSnapshot().lapTimesSeconds, []);

// Countdown overshoot counts only time after GO; no update means paused.
startRace(probe, "pause");
probe.update(2.5, startPosition);
assert.equal(probe.getSnapshot().countdownSeconds, 0);
close(probe.getSnapshot().elapsedSeconds, 2.5, "elapsed after GO");
const pausedSnapshot = probe.getSnapshot();
assert.deepEqual(probe.getSnapshot(), pausedSnapshot);
probe.start(circle, "restart", startPosition);
probe.update(3.5, startPosition);
close(probe.getSnapshot().elapsedSeconds, 0.5, "countdown frame remainder");
probe.reset("menu");
assert.equal(probe.getSnapshot().status, "inactive");
assert.equal(probe.getNextGate(), null);
probe.update(100, startPosition);
assert.equal(probe.getSnapshot().elapsedSeconds, 0);

// Callers cannot mutate the trial's state through a snapshot or gate.
startRace(probe, "copies");
const copiedGate = probe.getNextGate();
copiedGate.position.x = 999;
assert.notEqual(probe.getNextGate().position.x, 999);
completeRace(probe);
const copiedSnapshot = probe.getSnapshot();
copiedSnapshot.lapTimesSeconds[0] = 999;
assert.notEqual(probe.getSnapshot().lapTimesSeconds[0], 999);

// A denied store remains playable and retains the best in this instance.
const deniedStorage = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
const denied = new TimeTrial({ storage: deniedStorage });
startRace(denied);
assert.equal(denied.getSnapshot().storageStatus, "unavailable");
completeRace(denied);
assert.equal(denied.getSnapshot().status, "finished");
startRace(denied);
close(denied.getSnapshot().bestSeconds, 48, "denied storage retains in-memory best");

const writeDenied = new TimeTrial({ storage: { getItem() { return null; }, setItem() { throw new Error("denied"); } } });
startRace(writeDenied);
completeRace(writeDenied);
assert.equal(writeDenied.getSnapshot().storageStatus, "unavailable");

for (const corrupt of ["{", "null", '{"version":1,"bestSeconds":null}', '{"version":1,"bestSeconds":1e999}', '{"version":1,"bestSeconds":1e308}', '{"version":1,"bestSeconds":-1}', '{"version":2,"bestSeconds":1}']) {
  let written = null;
  const badStorage = { getItem() { return corrupt; }, setItem(_key, value) { written = value; } };
  const badTrial = new TimeTrial({ storage: badStorage });
  startRace(badTrial);
  assert.equal(badTrial.getSnapshot().storageStatus, "invalid", `corrupt record ${corrupt}`);
  assert.equal(badTrial.getSnapshot().bestSeconds, null);
  completeRace(badTrial);
  assert.equal(badTrial.getSnapshot().storageStatus, "available");
  close(JSON.parse(written).bestSeconds, 48, "corrupt record replaced with valid best");
}

assert.equal(formatTimeTrialTime(0), "0:00.000");
assert.equal(formatTimeTrialTime(59.9996), "1:00.000");
assert.equal(formatTimeTrialTime(123.456), "2:03.456");
assert.equal(formatTimeTrialTime(Number.NaN), "--:--.---");
assert.equal(formatTimeTrialTime(1e308), "--:--.---");
console.log(`[ripple-field-lab:time-trial] ${TRACK_LAYOUTS.length} layouts, rules, timing, order, pause and persistence passed`);
