import * as THREE from "three";
import { ArenaBarrier } from "./arenaBarrier";
import {
  PlayerRig,
  GAMEPAD_SENSITIVITY_LIMITS,
  PLAYER_SPEED_LIMITS,
  SURFACE_GRIP_LIMITS,
  type PlayAreaConstraint,
  type PlayerJumpEvent,
  getMinimumBoostSpeedMetersPerSecond,
  normalizePlayerSpeedSettings
} from "./controls";
import { debugEvent, debugMeasure, roundMetric, vectorPayload, type RippleDebugPayload } from "./debugLog";
import { EchoZoneStateStore } from "./echoState";
import { EchoZoneField, type TriggeredEchoZone } from "./echoZones";
import { isFieldPaletteId, resolveFieldPaletteForProfile } from "./fieldPalette";
import { applyFieldInstanceBudget, type FieldScaleChangedControl } from "./fieldScaleGuardrails";
import {
  createGlobalFrameHitchEvent,
  formatCompactCount,
  formatVoxelSize
} from "./frameTelemetry";
import { GAMEPAD_BUTTON, GamepadInput, type GamepadNavigationDirection } from "./gamepadInput";
import { cloneDefaultSettings, getQualityPreset } from "./labSettings";
import { ParticleVeil } from "./particleVeil";
import { wirePauseMenuTabs } from "./pauseMenuTabs";
import { PulseLightRig } from "./pulseLights";
import {
  ARENA_RADIUS_MAX_METERS,
  ARENA_RADIUS_MIN_METERS,
  VOXEL_SIZE_MAX_METERS,
  VOXEL_SIZE_MIN_METERS,
  isQualityId,
  type QualityPreset
} from "./qualityPresets";
import { RaceTrack } from "./raceTrack";
import { resolveRendererMode } from "./render/rendererMode";
import {
  ensureStableRendererInstallId,
  evaluateRendererRollout,
  identifyRendererBrowser,
  readRendererRolloutHealthState,
  type RendererRolloutDecision
} from "./render/rendererRollout";
import {
  applyRendererTransitionSettings,
  consumeRendererTransition,
  reportRendererTransitionRestored,
  wireRendererSwitch
} from "./render/rendererTransition";
import {
  applyRenderBenchmarkSettings,
  createRenderBenchmarkMotion,
  isRenderBenchmarkEnabled,
  recordRenderBenchmarkFrame,
  setRenderBenchmarkMetadata
} from "./render/renderBenchmark";
import {
  createVisualCaptureCourseState,
  createVisualCaptureEchoState,
  createVisualCaptureParticleState,
  createVisualCaptureSourceState,
  createRenderVisualCaptureController,
  hashVisualCaptureNumbers
} from "./render/renderVisualCapture";
import { getRenderRandomSource, getRenderRandomSourceDescriptor } from "./render/renderRandom";
import { ThreeRenderRuntime } from "./render/threeRenderRuntime";
import { startWebGpuApp } from "./render/webGpuApp";
import { RippleField } from "./rippleField";
import type { FieldPlacementClipper } from "./rippleFieldLayout";
import { RippleSourceStore, type RippleSourceOptions } from "./rippleSources";
import {
  KEY_LIGHT_FIXTURE,
  RIM_LIGHT_FIXTURE,
  SCENE_SPOT_LIGHT_ANGLE_RADIANS,
  SCENE_SPOT_LIGHT_DECAY,
  SCENE_SPOT_LIGHT_PENUMBRA,
  resolveSceneSpotLightFixture,
  type SceneSpotLightFixtureConfig
} from "./sceneLighting";
import { SKYBOX_OPTIONS, SkyboxManager, isSkyboxId } from "./skybox";
import "./styles.css";
import { sampleFieldHeight } from "./terrain";
import { TrainingRun, type TrainingHudState } from "./trainingRun";
import { TimeTrial } from "./timeTrial";
import { createTimeTrialSetupKey, RIPPLE_LOOP } from "./trackLayouts";
import { TrackPicker } from "./trackPicker";
import {
  createTimeTrialMarkerSnapshot,
  TimeTrialPresentation,
  TimeTrialWorldMarker
} from "./timeTrialPresentation";
import { WakeField } from "./wakeField";
import { getBasePropagationSpeedMetersPerSecond } from "./waveMedium";
import { renderPlayerChangelog } from "./playerChangelog";
import packageMetadata from "../package.json";

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

const app = requireElement<HTMLElement>("#app");
const mainMenu = requireElement<HTMLElement>("#main-menu");
const startTrainingButton = requireElement<HTMLButtonElement>("#start-training-button");
const startTrackButton = requireElement<HTMLButtonElement>("#start-track-button");
const startArenaButton = requireElement<HTMLButtonElement>("#start-arena-button");
const mainMenuVersionLink = requireElement<HTMLButtonElement>("#main-menu-version-link");
const gamepadStatus = requireElement<HTMLElement>("#gamepad-status");
const hud = requireElement<HTMLElement>("#hud");
const statsLine = requireElement<HTMLElement>("#stats-line");
const mediumLine = requireElement<HTMLElement>("#medium-line");
const qualityBadge = requireElement<HTMLElement>("#quality-badge");
const trainingHud = requireElement<HTMLElement>("#training-hud");
const trainingTitle = requireElement<HTMLElement>("#training-title");
const trainingInstruction = requireElement<HTMLElement>("#training-instruction");
const trainingProgress = requireElement<HTMLElement>("#training-progress");
const qualitySelect = requireElement<HTMLSelectElement>("#quality-select");
const skyboxSelect = requireElement<HTMLSelectElement>("#skybox-select");
const fieldPaletteSelect = requireElement<HTMLSelectElement>("#field-palette-select");
const voxelSizeSlider = requireElement<HTMLInputElement>("#voxel-size-slider");
const voxelSizeValue = requireElement<HTMLOutputElement>("#voxel-size-value");
const arenaRadiusSlider = requireElement<HTMLInputElement>("#arena-radius-slider");
const arenaRadiusValue = requireElement<HTMLOutputElement>("#arena-radius-value");
const baseSpeedSlider = requireElement<HTMLInputElement>("#base-speed-slider");
const baseSpeedValue = requireElement<HTMLOutputElement>("#base-speed-value");
const boostSpeedSlider = requireElement<HTMLInputElement>("#boost-speed-slider");
const boostSpeedValue = requireElement<HTMLOutputElement>("#boost-speed-value");
const surfaceGripSlider = requireElement<HTMLInputElement>("#surface-grip-slider");
const surfaceGripValue = requireElement<HTMLOutputElement>("#surface-grip-value");
const leftStickSensitivitySlider = requireElement<HTMLInputElement>("#left-stick-sensitivity-slider");
const leftStickSensitivityValue = requireElement<HTMLOutputElement>("#left-stick-sensitivity-value");
const rightStickSensitivitySlider = requireElement<HTMLInputElement>("#right-stick-sensitivity-slider");
const rightStickSensitivityValue = requireElement<HTMLOutputElement>("#right-stick-sensitivity-value");
const heightSlider = requireElement<HTMLInputElement>("#height-slider");
const radiusSlider = requireElement<HTMLInputElement>("#radius-slider");
const depthSlider = requireElement<HTMLInputElement>("#depth-slider");
const depthSpeedValue = requireElement<HTMLOutputElement>("#depth-speed-value");
const particleSlider = requireElement<HTMLInputElement>("#particle-slider");
const particleToggle = requireElement<HTMLButtonElement>("#particle-toggle");
const bloomSlider = requireElement<HTMLInputElement>("#bloom-slider");
const bloomToggle = requireElement<HTMLButtonElement>("#bloom-toggle");
const perfOverlayToggle = requireElement<HTMLButtonElement>("#perf-overlay-toggle");
const menuToggle = requireElement<HTMLButtonElement>("#menu-toggle");
const sceneMenuBackdrop = requireElement<HTMLDivElement>("#scene-menu-backdrop");
const sceneMenu = requireElement<HTMLElement>("#scene-menu");
const resumeButton = requireElement<HTMLButtonElement>("#resume-button");
const exitToMainMenuButton = requireElement<HTMLButtonElement>("#exit-to-main-menu-button");
const retryTimeTrialButton = requireElement<HTMLButtonElement>("#retry-time-trial-button");
const versionLink = requireElement<HTMLButtonElement>("#version-link");
const changelogBackdrop = requireElement<HTMLDivElement>("#changelog-backdrop");
const changelogDialog = requireElement<HTMLElement>("#changelog-dialog");
const changelogClose = requireElement<HTMLButtonElement>("#changelog-close");
const changelogContent = requireElement<HTMLDivElement>("#changelog-content");
const mobileControls = requireElement<HTMLDivElement>("#mobile-controls");
const pulseButton = requireElement<HTMLButtonElement>("#pulse-button");
const perfOverlay = requireElement<HTMLElement>("#perf-overlay");
const perfOverlayQuality = requireElement<HTMLElement>("#perf-overlay-quality");
const perfFrame = requireElement<HTMLElement>("#perf-frame");
const perfUpdate = requireElement<HTMLElement>("#perf-update");
const perfRender = requireElement<HTMLElement>("#perf-render");
const perfFps = requireElement<HTMLElement>("#perf-fps");
const perfHexes = requireElement<HTMLElement>("#perf-hexes");
const perfParticles = requireElement<HTMLElement>("#perf-particles");
const perfWaves = requireElement<HTMLElement>("#perf-waves");
const perfWake = requireElement<HTMLElement>("#perf-wake");
const perfRenderer = requireElement<HTMLElement>("#perf-renderer");
const APP_VERSION = `v${packageMetadata.version}`;
const RENDERER_ROLLOUT_BUILD_ID = `ripple-field-lab-${packageMetadata.version}`;
const RENDERER_ROLLOUT_PERCENT = 0;
const RENDERER_ROLLOUT_STAGE = "stage-0-disabled";
const PLAYER_BOUNDARY_PADDING = 1.1;
const PLAYER_START_HEIGHT = 1.75;
const TRACK_FIELD_SAFETY_SKIRT_METERS = 10;
const ECHO_ZONE_MAX_ACTIVE = 5;
const ECHO_ZONE_INITIAL_COUNT = 3;
const ECHO_ZONE_SPAWN_ATTEMPTS = 24;
const ECHO_ZONE_SPAWN_INTERVAL_SECONDS = 4.2;
const ECHO_ZONE_RADIUS = 3.05;
const ECHO_ZONE_TRIGGER_RADIUS = 2.45;
const ECHO_ZONE_MIN_PLAYER_DISTANCE = 11;
const ECHO_ZONE_MIN_ZONE_DISTANCE = 12;
const ECHO_ZONE_TRACK_SEED_FRACTIONS = [0.08, 0.39, 0.68] as const;
const ECHO_ZONE_ARENA_SEED_POLAR = [
  { angle: 0.14, radius: 0.36 },
  { angle: 0.52, radius: 0.46 },
  { angle: 0.82, radius: 0.32 }
] as const;
const ECHO_ZONE_BURST_STRENGTH = 0.76;
const ECHO_ZONE_DISC_BURST_RADIUS = 8.6;
const ECHO_DISC_BURST_PARTICLE_CAP_RATIO = 0.16;
const ECHO_DISC_BURST_MIN_PARTICLE_CAP = 5000;
const ECHO_DETONATION_FRAME_LOG_SECONDS = 2;
const ECHO_DEBUG_FRAME_SAMPLE_SECONDS = 0.22;
const ECHO_DEBUG_SLOW_FRAME_MS = 24;
const GLOBAL_FRAME_HITCH_MS = 45;
const GLOBAL_FRAME_HITCH_LOG_INTERVAL_SECONDS = 0.75;
const GLOBAL_FRAME_HITCH_WARMUP_SECONDS = 1;
const SIM_STEP_SECONDS = 1 / 60;
const MAX_SIM_FRAME_SECONDS = 0.25;
const MAX_SIM_STEPS_PER_FRAME = 10;
const MIN_SIM_REMAINING_SECONDS = 0.000001;
const FIELD_REBUILD_DEBOUNCE_MS = 180;
const MANUAL_PULSE_OPTIONS: RippleSourceOptions = {
  kind: "pulse",
  speedMultiplier: 1,
  widthMultiplier: 1,
  dampingMultiplier: 0.92
};
const JUMP_TAKEOFF_OPTIONS: RippleSourceOptions = {
  kind: "pulse",
  speedMultiplier: 0.92,
  widthMultiplier: 0.72,
  dampingMultiplier: 0.78,
  lifetimeSeconds: 4.2
};
const JUMP_LANDING_OPTIONS: RippleSourceOptions = {
  kind: "pulse",
  speedMultiplier: 1.02,
  widthMultiplier: 1.25,
  dampingMultiplier: 0.68,
  lifetimeSeconds: 6.2
};
const ECHO_BURST_OPTIONS: RippleSourceOptions = {
  kind: "pulse",
  speedMultiplier: 1.08,
  widthMultiplier: 2.2,
  dampingMultiplier: 0.58,
  lifetimeSeconds: 8.6
};
const AVATAR_ORBIT_MOTE_COUNT = 36;
const AVATAR_ORBIT_TRAIL_SEGMENTS = 6;
const AVATAR_ORBIT_TRAIL_SECONDS = 0.54;
const AVATAR_FORWARD_AXIS = new THREE.Vector3(0, 0, 1);
// A low visual floor remains while the playable surface is still planar. The
// upcoming sphere pass can delete or replace this without touching RippleField.
const STAGE_FLOOR_Y = -3.2;

type AvatarStyle = "hoverPod" | "legacyGlowOrb";

type PlayerAvatar = {
  readonly object: THREE.Group;
  update(delta: number, time: number, position: THREE.Vector3, movementSpeed: number, facingYaw: number): void;
};

type AppState = "mainMenu" | "playing" | "paused";
type PlayModeId = "arena" | "track" | "training";

type AvatarOrbitTrails = {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly trails: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  readonly positions: Float32Array;
  readonly alphas: Float32Array;
  readonly sizes: Float32Array;
  readonly trailPositions: Float32Array;
  readonly trailColors: Float32Array;
  readonly baseColors: Float32Array;
  readonly baseAngles: Float32Array;
  readonly radii: Float32Array;
  readonly heights: Float32Array;
  readonly speeds: Float32Array;
  readonly phases: Float32Array;
  readonly tilts: Float32Array;
};

type SceneLightSource = {
  readonly object: THREE.Group;
  readonly light: THREE.SpotLight;
  readonly fillLight: THREE.PointLight;
  readonly target: THREE.Object3D;
  readonly plasmaVisual: THREE.Group;
  readonly billboardMaterials: readonly THREE.ShaderMaterial[];
  readonly fixture: SceneSpotLightFixtureConfig;
  readonly phaseOffset: number;
};

function createRendererRolloutDecision(
  requestedMode: "auto" | "webgl" | "webgpu"
): RendererRolloutDecision {
  if (requestedMode !== "auto") return evaluateRendererRollout({ requestedMode });

  const storage = getSafeLocalStorage();
  const installIdResolution = ensureStableRendererInstallId(storage);
  const userAgentData = navigator as Navigator & {
    readonly userAgentData?: { readonly brands?: readonly { readonly brand: string; readonly version: string }[] };
  };
  return evaluateRendererRollout({
    requestedMode: "auto",
    auto: {
      nowMs: Date.now(),
      config: {
        buildId: RENDERER_ROLLOUT_BUILD_ID,
        rolloutPercent: RENDERER_ROLLOUT_PERCENT,
        cohortKey: "ripple-webgpu-v1"
      },
      environment: {
        secureContext: window.isSecureContext,
        navigatorGpuAvailable: Boolean(navigator.gpu),
        storageWritable: installIdResolution.storageWritable,
        browser: identifyRendererBrowser(
          navigator.userAgent,
          userAgentData.userAgentData?.brands ?? []
        ),
        // Stage 0 deliberately avoids adapter discovery. The active runtime is
        // the capability probe once a later build enables a real cohort.
        maxTextureDimension2D: null
      },
      installId: installIdResolution.installId,
      healthState: readRendererRolloutHealthState(storage)
    }
  });
}

function reportRendererRolloutDecision(decision: RendererRolloutDecision): void {
  const payload = {
    rolloutStage: RENDERER_ROLLOUT_STAGE,
    buildId: decision.buildId ?? RENDERER_ROLLOUT_BUILD_ID,
    requestedMode: decision.requestedMode,
    selectedMode: decision.selectedMode,
    policyKind: decision.policyKind,
    decisionCode: decision.decisionCode,
    rolloutPercent: decision.rolloutPercent ?? RENDERER_ROLLOUT_PERCENT,
    cohortBucket: decision.cohortBucket,
    cohortEligible: decision.checks?.cohortEligible ?? null,
    autoEligible: decision.autoEligible,
    blockingReasons: [...decision.blockingReasons],
    cooldownRemainingMs: decision.cooldownRemainingMs,
    defaultEligible: false
  };
  debugEvent("renderer.rollout.decision", "Resolved renderer rollout policy", payload, "info");
  if ((decision.cooldownRemainingMs ?? 0) > 0) {
    debugEvent("renderer.rollout.cooldown", "WebGPU auto rollout is cooling down", payload, "info");
  }
}

function getSafeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const rendererModeSelection = resolveRendererMode();
const activeRendererBackend = rendererModeSelection.requestedMode === "webgpu" ? "webgpu" : "webgl";
const rendererTransition = consumeRendererTransition(activeRendererBackend);
const rendererRolloutDecision = createRendererRolloutDecision(rendererModeSelection.requestedMode);
reportRendererRolloutDecision(rendererRolloutDecision);

if (rendererModeSelection.requestedMode === "webgpu") {
  void startWebGpuApp(
    rendererModeSelection,
    (fieldRadius, arenaRadiusMeters) => new RaceTrack(null, fieldRadius, arenaRadiusMeters),
    rendererTransition
  );
} else {

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020409);
const camera = new THREE.PerspectiveCamera(54, 1, 0.1, 450);
const clock = new THREE.Clock();
const settings = cloneDefaultSettings();
applyRendererTransitionSettings(settings, rendererTransition);
applyRenderBenchmarkSettings(settings);
const renderRuntime = new ThreeRenderRuntime({
  app,
  scene,
  camera,
  initialBloomStrength: settings.bloomStrength,
  fallbackReason: rendererModeSelection.fallbackReason
});
const renderer = renderRuntime.renderer;
const composer = renderRuntime.composer;
const bloomPass = renderRuntime.bloomPass;
const webGlContext = renderer.getContext();
const webGlDebugInfo = webGlContext.getExtension("WEBGL_debug_renderer_info");
setRenderBenchmarkMetadata({
  presentationProfile: "webgl-reference",
  userAgent: navigator.userAgent,
  hardwareConcurrency: navigator.hardwareConcurrency,
  deviceMemoryGiB: (navigator as Navigator & { readonly deviceMemory?: number }).deviceMemory ?? null,
  webGlRenderer: webGlDebugInfo
    ? webGlContext.getParameter(webGlDebugInfo.UNMASKED_RENDERER_WEBGL)
    : webGlContext.getParameter(webGlContext.RENDERER),
  webGlVendor: webGlDebugInfo
    ? webGlContext.getParameter(webGlDebugInfo.UNMASKED_VENDOR_WEBGL)
    : webGlContext.getParameter(webGlContext.VENDOR),
  webGlVersion: webGlContext.getParameter(webGlContext.VERSION)
});
const skybox = new SkyboxManager(scene, renderer);
const fieldStressModeEnabled = isFieldStressModeEnabled();
let preset = getQualityPreset(settings);
let frameCount = 0;
let fpsAccumulatorSeconds = 0;
let measuredFps = 60;
let nextEchoZoneAt = 0.8;
let echoDebugFrameWatchUntil = -Infinity;
let echoDebugLastFrameLogAt = -Infinity;
let lastGlobalFrameHitchLogAt = -Infinity;
let lastFrameUpdateMs = 0;
let lastFrameSnapshotMs = 0;
let lastFrameRenderMs = 0;
let lastRawDeltaMs = 0;
let lastRendererFrameSampleAt = -Infinity;
let simulationTimeSeconds = 0;
let lastSimulatedDeltaSeconds = 0;
let lastSimStepCount = 0;
let fieldRebuildTimeoutId = 0;
const previousWakePlayerPosition = new THREE.Vector3();
const benchmarkPlayerPosition = new THREE.Vector3();
const benchmarkPlayerVelocity = new THREE.Vector3();
const sceneLightSources: SceneLightSource[] = [];
const mobileQuery = window.matchMedia("(pointer: coarse), (hover: none)");
const activeTouchSticks = new Map<number, TouchStickState>();
let appState: AppState = "mainMenu";
let activePlayMode: PlayModeId | null = null;
let menuVisible = false;
let changelogVisible = false;
let perfOverlayVisible = rendererTransition?.perfOverlayVisible ?? false;
let pointerLockWasActive = false;
let lastGamepadStatusText = "";
// Mouse-button release is now normal camera behavior, while Esc/unexpected
// unlocks still mean "pause." This one-shot flag separates those two paths.
let suppressNextPointerUnlockMenu = false;

type TouchStickKind = "move" | "look";

type TouchStickState = {
  readonly element: HTMLElement;
  readonly knob: HTMLElement;
  readonly kind: TouchStickKind;
  readonly originX: number;
  readonly originY: number;
  lastX: number;
  lastY: number;
};

const particleRandom = getRenderRandomSource("particles");
const echoPlacementRandom = getRenderRandomSource("echo-placement");
const echoPhaseRandom = getRenderRandomSource("echo-phase");
const rippleSources = new RippleSourceStore();
const echoState = new EchoZoneStateStore(undefined, echoPhaseRandom);
const echoZones = new EchoZoneField(scene, echoState);
const gamepad = new GamepadInput();
const wakeField = new WakeField(renderer, preset);
const raceTrack = new RaceTrack(scene, preset.fieldRadius, settings.arenaRadiusMeters);
raceTrack.setVisible(false);
let raceTrackArenaSignature = `${RIPPLE_LOOP.id}:${preset.fieldRadius}:${settings.arenaRadiusMeters}`;
const rippleField = new RippleField(scene, preset, wakeField.supportsVertexTextureSampling());
const trainingRun = new TrainingRun(scene, {
  sampleHeight: sampleFieldHeight,
  spawnEchoAtTrackFraction: spawnTrainingEchoAtTrackFraction,
  spawnCelebrationPulse: spawnTrainingCelebrationPulse
});
let timeTrialSetupKey = "";
const timeTrial = new TimeTrial({
  storage: getSafeLocalStorage(),
  onEvent: ({ type, snapshot }) => {
    debugEvent(`timeTrial.${type}`, `Time Trial ${type}`, { backendId: "webgl", trackId: trackPicker.selected.id, ...snapshot }, "info");
    if (type === "finish") {
      player.velocity.set(0, 0, 0);
      releaseTouchControls();
      if (document.pointerLockElement === renderer.domElement) {
        suppressNextPointerUnlockMenu = true;
        document.exitPointerLock();
      }
      gamepad.playHaptic({ durationMs: 220, strongMagnitude: 0.4, weakMagnitude: 0.3 });
    }
  }
});
const trackPicker = new TrackPicker(mainMenu, settings, timeTrial, () => startGame("track"));
const timeTrialPresentation = new TimeTrialPresentation(requireElement<HTMLElement>("#time-trial"), {
  onRetry: retryTimeTrial,
  onChangeTrack: () => {
    showMainMenu(false);
    trackPicker.open();
  },
  onExit: () => showMainMenu()
});
const timeTrialWorldMarker = new TimeTrialWorldMarker(scene);
let particles = new ParticleVeil(scene, preset.particleBudget, getPixelRatio(), particleRandom);
let pulseLights = new PulseLightRig(scene, preset.pulseLightCount);

const avatar = createAvatar();
scene.add(avatar.object);

const player = new PlayerRig({
  canvas: renderRuntime.canvas,
  camera,
  sampleHeight: sampleFieldHeight,
  getBoundaryRadius: () => Math.max(0, preset.fieldRadius - PLAYER_BOUNDARY_PADDING),
  onPulse: (position) => spawnPulse(position, 0.45),
  onQuietPointerUnlock: () => {
    suppressNextPointerUnlockMenu = true;
  },
  onJump: (event) => {
    triggerJumpRipple(event);
    gamepad.playHaptic({ durationMs: 70, strongMagnitude: 0.08, weakMagnitude: 0.22 });
  },
  onLand: (event) => {
    triggerLandingRipple(event);
    gamepad.playHaptic({ durationMs: 125, strongMagnitude: 0.34, weakMagnitude: 0.18 });
  },
  gamepad,
  speedSettings: settings.playerSpeed,
  surfaceGrip: settings.surfaceGrip,
  gamepadSensitivity: settings.gamepadSensitivity,
  isInputEnabled: areSceneInputsEnabled
});
const initialPlayerStart = createArenaSpawnPoint();
player.resetForSession(initialPlayerStart.position, initialPlayerStart.facingYaw);
previousWakePlayerPosition.copy(player.position);

createLighting();
const stageFloor = createStageFloor();
const arenaBarrier = new ArenaBarrier(scene);
skybox.setSkybox(settings.skyboxId);
syncControlValues();
wireControls();
wireRendererSwitch({
  activeBackend: "webgl",
  getPlayMode: () => activePlayMode,
  getSettings: () => settings,
  getPerfOverlayVisible: () => perfOverlayVisible
});
wirePauseMenuTabs();
updateTuningReadouts();
applyQualityPreset(preset, true);
resize();
prewarmRenderPipelines();
window.addEventListener("resize", resize);
window.visualViewport?.addEventListener("resize", resize);
window.visualViewport?.addEventListener("scroll", resize);

const visualCapture = createRenderVisualCaptureController({
  fixedStepSeconds: SIM_STEP_SECONDS,
  describe: describeWebGlVisualCapture,
  waitForGpuIdle: async () => {
    webGlContext.finish();
  }
});

const requestedMode = rendererTransition?.playMode ?? readRequestedPlayMode();
if (requestedMode) {
  startGame(requestedMode, rendererTransition ? "renderer-transition" : "query");
  if (rendererTransition?.restorePaused) setMenuVisible(true);
  reportRendererTransitionRestored(rendererTransition, "webgl");
} else {
  showMainMenu(false, "startup");
}

renderRuntime.setAnimationLoop(animate);

function startGame(mode: PlayModeId, reason = "menu"): void {
  activePlayMode = mode;
  appState = "playing";
  menuVisible = false;
  changelogVisible = false;
  setChangelogVisible(false, false);
  sceneMenuBackdrop.hidden = true;
  cancelScheduledFieldRebuild();
  applyPlayMode(mode, reason);
  updateAppChrome();
  reportWebGlRendererMode();

  debugEvent("mode.select", "Started Ripple Field Lab play mode", {
    mode,
    reason,
    quality: preset.id,
    hexCount: rippleField.getInstanceCount(),
    buildStats: rippleField.getBuildStats()
  }, "info");
}

function showMainMenu(shouldFocus = true, reason = "exit"): void {
  cancelScheduledFieldRebuild();
  releaseTouchControls();
  if (document.pointerLockElement === renderer.domElement) {
    document.exitPointerLock();
  }

  activePlayMode = null;
  appState = "mainMenu";
  menuVisible = false;
  resetSimulationClock();
  resetRuntimeState("main-menu");
  raceTrack.setVisible(false);
  syncCircularArenaShellVisibility();
  player.setPlayAreaConstraint(null);
  const spawn = createArenaSpawnPoint();
  player.resetForSession(spawn.position, spawn.facingYaw);
  previousWakePlayerPosition.copy(player.position);
  updateAppChrome();
  reportWebGlRendererMode();

  debugEvent("mode.menu", "Returned to main menu", {
    reason,
    quality: preset.id
  }, "info");

  if (shouldFocus) startTrainingButton.focus({ preventScroll: true });
}

function applyPlayMode(mode: PlayModeId, reason: string): void {
  if (mode === "arena") {
    // Track mode can safely dial radius and hex size independently because the
    // field is clipped to the course ribbon. Arena mode still renders the full
    // disc, so re-entering Arena from extreme Track settings needs the old
    // safety budget before we rebuild millions of visible cells.
    enforceFieldInstanceBudget("arena-radius");
    preset = getQualityPreset(settings);
    syncFieldScaleControls();
  }

  const usesCourse = isCourseMode(mode);
  const spawn = usesCourse ? createTrackSpawnPoint() : createArenaSpawnPoint();
  const playAreaConstraint: PlayAreaConstraint | null = usesCourse ? raceTrack : null;

  raceTrack.setVisible(usesCourse);
  syncCircularArenaShellVisibility();
  player.setPlayAreaConstraint(playAreaConstraint);
  player.resetForSession(spawn.position, spawn.facingYaw);
  previousWakePlayerPosition.copy(player.position);
  resetSimulationClock();
  resetRuntimeState(`mode-${reason}`);
  rebuildFieldGeometry(preset, `mode-${reason}`, { reseedEchoes: false });
  if (mode === "training") {
    trainingRun.start(simulationTimeSeconds, player.position, player.getTelemetry(), raceTrack);
  } else {
    seedStartupPulses(simulationTimeSeconds);
    seedEchoZones(simulationTimeSeconds);
  }
  if (isTimeTrialMode()) beginTimeTrial();
  updateStats(0, simulationTimeSeconds);
}

function isTimeTrialMode(): boolean {
  return activePlayMode === "track" && !isRenderBenchmarkEnabled();
}

function beginTimeTrial(): void {
  timeTrialSetupKey = createTimeTrialSetupKey(settings, trackPicker.selected, raceTrack.getFieldRadius());
  timeTrialPresentation.setTrack(trackPicker.selected, raceTrack.getFieldRadius());
  timeTrial.start(raceTrack, timeTrialSetupKey, player.position);
}

function restartTimeTrialRun(reason: string): void {
  if (!isTimeTrialMode()) return;
  const spawn = createTrackSpawnPoint();
  releaseTouchControls();
  player.resetForSession(spawn.position, spawn.facingYaw);
  previousWakePlayerPosition.copy(player.position);
  resetSimulationClock();
  resetRuntimeState(reason);
  seedStartupPulses(simulationTimeSeconds);
  seedEchoZones(simulationTimeSeconds);
  beginTimeTrial();
  updateAppChrome();
}

function retryTimeTrial(): void {
  if (!isTimeTrialMode()) return;
  const rebuildPending = fieldRebuildTimeoutId !== 0;
  cancelScheduledFieldRebuild();
  restartTimeTrialRun("retry");
  // A radius drag can still have a debounced rebuild waiting when Retry is pressed.
  if (rebuildPending) rebuildFieldGeometry(preset, "time-trial-retry", { reseedEchoes: false });
  setMenuVisible(false, false);
  renderer.domElement.focus({ preventScroll: true });
}

function syncTimeTrialSetup(): void {
  if (isTimeTrialMode() && timeTrial.getSnapshot().status !== "inactive"
      && timeTrialSetupKey !== createTimeTrialSetupKey(settings, trackPicker.selected, raceTrack.getFieldRadius())) {
    restartTimeTrialRun("setup-change");
  }
}

function timeTrialLocksMovement(): boolean {
  if (!isTimeTrialMode()) return false;
  const status = timeTrial.getSnapshot().status;
  return status === "countdown" || status === "finished";
}

function updateTimeTrialPresentation(): void {
  const enabled = isTimeTrialMode();
  const gate = enabled ? timeTrial.getNextGate() : null;
  retryTimeTrialButton.hidden = !enabled;
  timeTrialPresentation.update(timeTrial.getSnapshot(), enabled, appState === "paused", player.position, gate);
  timeTrialWorldMarker.update(createTimeTrialMarkerSnapshot(gate, sampleFieldHeight), simulationTimeSeconds);
  updateMobileControlsVisibility();
}

function resetSimulationClock(): void {
  simulationTimeSeconds = 0;
  lastSimulatedDeltaSeconds = 0;
  lastSimStepCount = 0;
  lastRendererFrameSampleAt = -Infinity;
}

function resetRuntimeState(reason: string): void {
  rippleSources.clear();
  echoZones.clear();
  trainingRun.reset(reason);
  timeTrial.reset(reason);
  particles.clear();
  pulseLights.clear();
  wakeField.reset(reason);
  nextEchoZoneAt = simulationTimeSeconds + ECHO_ZONE_SPAWN_INTERVAL_SECONDS;
  echoDebugFrameWatchUntil = -Infinity;
  echoDebugLastFrameLogAt = -Infinity;
  lastGlobalFrameHitchLogAt = simulationTimeSeconds;
}

function seedStartupPulses(time: number): void {
  // Put the first visible ripples inside the active playable area. These are
  // visual wake-up beats, not gameplay state, so they are regenerated every
  // time a mode starts.
  if (isCourseMode(activePlayMode)) {
    const first = raceTrack.samplePointAt(0.02, -raceTrack.getSafeEchoJitterMeters(ECHO_ZONE_RADIUS) * 0.12);
    const second = raceTrack.samplePointAt(0.11, raceTrack.getSafeEchoJitterMeters(ECHO_ZONE_RADIUS) * 0.18);
    first.y = sampleFieldHeight(first.x, first.z) + 0.45;
    second.y = sampleFieldHeight(second.x, second.z) + 0.45;
    spawnPulse(first, 0.28, MANUAL_PULSE_OPTIONS, time);
    spawnPulse(second, 0.18, MANUAL_PULSE_OPTIONS, time);
    return;
  }

  spawnPulse(new THREE.Vector3(0, sampleFieldHeight(0, 0) + 0.45, 0), 0.28, MANUAL_PULSE_OPTIONS, time);
  spawnPulse(new THREE.Vector3(9, sampleFieldHeight(9, -7) + 0.45, -7), 0.18, MANUAL_PULSE_OPTIONS, time);
}

function createTrackSpawnPoint(): { position: THREE.Vector3; facingYaw: number } {
  syncRaceTrackArena(preset, "mode-track");
  const point = raceTrack.samplePointAt(0);
  return {
    position: new THREE.Vector3(point.x, sampleFieldHeight(point.x, point.z) + PLAYER_START_HEIGHT, point.z),
    facingYaw: raceTrack.getFacingYawAt(0)
  };
}

function createArenaSpawnPoint(): { position: THREE.Vector3; facingYaw: number } {
  return {
    position: new THREE.Vector3(0, sampleFieldHeight(0, 0) + PLAYER_START_HEIGHT, 0),
    facingYaw: Math.PI * 0.23
  };
}

function readRequestedPlayMode(): PlayModeId | null {
  const requestedMode = new URLSearchParams(window.location.search).get("mode");
  return requestedMode === "arena" || requestedMode === "track" || requestedMode === "training"
    ? requestedMode
    : null;
}

function isCourseMode(mode: PlayModeId | null): boolean {
  return mode === "track" || mode === "training";
}

function syncRaceTrackArena(nextPreset: QualityPreset, reason: string): void {
  const layout = isTimeTrialMode() ? trackPicker.selected : RIPPLE_LOOP;
  const signature = `${layout.id}:${nextPreset.fieldRadius}:${settings.arenaRadiusMeters}`;
  if (raceTrackArenaSignature === signature) return;

  raceTrack.setArena(nextPreset.fieldRadius, settings.arenaRadiusMeters, reason, layout);
  raceTrackArenaSignature = signature;
}

function getPlayModeLabel(): string {
  if (activePlayMode === "arena") return "Arena";
  if (activePlayMode === "track") return isTimeTrialMode() ? trackPicker.selected.name : "Time Trial";
  if (activePlayMode === "training") return "Training";
  return "Menu";
}

function getActiveFieldPlacementClipper(): FieldPlacementClipper | null {
  if (!isCourseMode(activePlayMode)) return null;

  const safetySkirtSceneUnits =
    TRACK_FIELD_SAFETY_SKIRT_METERS * raceTrack.getSceneUnitsPerMeter() + preset.tileSpacing * 2;
  return {
    label: "race-track-ribbon",
    containsPoint: (x, z) => raceTrack.containsPoint(x, z, safetySkirtSceneUnits)
  };
}

function getActiveTrackTexture(): THREE.Texture {
  return isCourseMode(activePlayMode) ? raceTrack.getMaskTexture() : rippleField.getNoOpTrackTexture();
}

function getActiveTrackStrength(): number {
  return isCourseMode(activePlayMode) ? 1 : 0;
}

function updateAppChrome(): void {
  const inGameplayShell = appState !== "mainMenu" && activePlayMode !== null;
  mainMenu.hidden = appState !== "mainMenu";
  hud.hidden = !inGameplayShell;
  menuToggle.hidden = !inGameplayShell;
  sceneMenuBackdrop.hidden = appState !== "paused";
  document.body.classList.toggle("main-menu-open", appState === "mainMenu");
  document.body.classList.toggle("menu-open", appState === "paused");
  menuToggle.setAttribute("aria-expanded", String(appState === "paused"));
  menuToggle.setAttribute("aria-label", appState === "paused" ? "Close pause menu" : "Open pause menu");
  qualityBadge.textContent = inGameplayShell
    ? `${getPlayModeLabel()} / ${preset.label}`
    : preset.label;
  updateTrainingHud();
  updateTimeTrialPresentation();
  updateMobileControlsVisibility();
  setPerfOverlayVisible(perfOverlayVisible);
}

function updateTrainingHud(): void {
  const state = trainingRun.getHudState();
  const visible = activePlayMode === "training" && appState !== "mainMenu" && state.visible;
  trainingHud.hidden = !visible;
  if (!visible) return;

  trainingTitle.textContent = state.title;
  trainingInstruction.textContent = state.complete
    ? state.instruction
    : `${state.stepIndex + 1}/${state.stepCount} - ${state.instruction}`;
  renderTrainingProgress(state);
}

function renderTrainingProgress(state: TrainingHudState): void {
  trainingProgress.replaceChildren();
  for (const chip of state.chips) {
    const chipElement = document.createElement("span");
    chipElement.className = chip.complete
      ? "training-progress__chip training-progress__chip--complete"
      : "training-progress__chip";
    chipElement.textContent = chip.label;
    trainingProgress.append(chipElement);
  }
}

function animate(frameTimestampMs = performance.now()): void {
  // Poll once per rendered frame. Fixed-step simulation may run several times
  // afterward, but consumable button edges still fire only once.
  gamepad.poll();
  handleGamepadUiInput();
  updateGamepadStatus();
  const rawDelta = visualCapture.resolveFrameDelta(clock.getDelta());
  lastRawDeltaMs = rawDelta * 1000;
  const frameStartedAt = performance.now();
  const simulatedDeltaThisFrame = runSimulationFrame(rawDelta);
  visualCapture.recordSimulation(simulatedDeltaThisFrame);
  const updateFinishedAt = performance.now();
  lastFrameUpdateMs = updateFinishedAt - frameStartedAt;

  renderPresentation(rawDelta, simulatedDeltaThisFrame, frameStartedAt, updateFinishedAt, frameTimestampMs);
  visualCapture.afterRender();
}

function runSimulationFrame(rawDelta: number): number {
  lastSimStepCount = 0;
  if (appState !== "playing") {
    lastSimulatedDeltaSeconds = 0;
    return 0;
  }

  syncTimeTrialSetup();

  let remainingDelta = Math.min(Math.max(0, rawDelta), MAX_SIM_FRAME_SECONDS);
  let simulatedDelta = 0;
  while (remainingDelta > MIN_SIM_REMAINING_SECONDS && lastSimStepCount < MAX_SIM_STEPS_PER_FRAME) {
    const stepDelta = Math.min(SIM_STEP_SECONDS, remainingDelta);
    simulationTimeSeconds += stepDelta;
    updateSimulationStep(stepDelta, simulationTimeSeconds);
    simulatedDelta += stepDelta;
    remainingDelta -= stepDelta;
    lastSimStepCount += 1;
  }

  lastSimulatedDeltaSeconds = simulatedDelta;
  return simulatedDelta;
}

function updateSimulationStep(delta: number, time: number): void {
  let movementDelta = delta;
  if (isTimeTrialMode()) {
    const trial = timeTrial.getSnapshot();
    if (trial.status === "countdown") {
      const countdownDelta = Math.min(delta, trial.countdownSeconds);
      // Clear held input while stationary, then unlock movement and the race
      // clock together for any part of this step that falls after GO.
      player.update(0, time - delta + countdownDelta);
      timeTrial.update(countdownDelta, player.position);
      movementDelta -= countdownDelta;
    }
  }
  if (isRenderBenchmarkEnabled()) updateBenchmarkPlayer(delta, time);
  else if (movementDelta > 0) player.update(timeTrialLocksMovement() ? 0 : movementDelta, time);
  if (isTimeTrialMode() && movementDelta > 0) timeTrial.update(movementDelta, player.position);
  const playerTelemetry = player.getTelemetry();
  if (activePlayMode === "training") {
    trainingRun.update({
      time,
      playerPosition: player.position,
      telemetry: playerTelemetry,
      raceTrack
    });
    updateTrainingHud();
  }
  collectEchoZones(time);
  maybeSpawnEchoZone(time);
}

function renderPresentation(
  rawDelta: number,
  simulatedDeltaThisFrame: number,
  frameStartedAt: number,
  updateFinishedAt: number,
  frameTimestampMs: number
): void {
  const time = simulationTimeSeconds;
  const playerSpeed = player.getSpeed();
  const playerGroundContact = player.getGroundContactStrength();
  avatar.update(simulatedDeltaThisFrame, time, player.position, playerSpeed, player.getFacingYaw());
  if (appState === "playing" && settings.particlesEnabled && simulatedDeltaThisFrame > 0) {
    const particleEmissionDelta = simulatedDeltaThisFrame * settings.particleDensity;
    particles.spawnAura(player.position, particleEmissionDelta, playerSpeed / 18);
    particles.spawnWake(player.position, particleEmissionDelta, (playerSpeed / 18) * playerGroundContact, player.velocity);
    particles.update(simulatedDeltaThisFrame);
  }
  raceTrack.update(time);
  arenaBarrier.update(time);
  updateSceneLightSourceVisuals(time);
  echoZones.update(time);
  updateTimeTrialPresentation();
  const effectiveBloomStrength = getEffectiveBloomStrength();
  pulseLights.update(
    rippleSources.getActiveLightSources(time),
    time,
    0.28 + effectiveBloomStrength * 0.42,
    getBasePropagationSpeedMetersPerSecond(settings.waveMedium)
  );
  bloomPass.strength = effectiveBloomStrength;
  const renderStartedAt = performance.now();
  lastFrameSnapshotMs = renderStartedAt - updateFinishedAt;
  renderRuntime.beginFrame();
  if (appState === "playing" && simulatedDeltaThisFrame > 0) {
    wakeField.render({
      time,
      delta: simulatedDeltaThisFrame,
      fieldRadius: preset.fieldRadius,
      playerPosition: player.position,
      previousPlayerPosition: previousWakePlayerPosition,
      playerVelocity: player.velocity,
      playerSpeed,
      playerGroundContact,
      waveMedium: settings.waveMedium,
      activeRippleSourceCount: rippleSources.getActiveSources(time).length,
      renderedRippleSourceCount: rippleField.getRenderedRippleSourceCount(),
      hexCount: rippleField.getInstanceCount(),
      qualityId: preset.id
    });
  }
  const wakeMetrics = wakeField.getMetrics();
  rippleField.update(
    time,
    getEffectiveRenderSettings(),
    preset,
    rippleSources.getRenderSourceSnapshot(time, rippleField.getRecommendedRenderSourceLimit()),
    player.position,
    player.velocity,
    playerSpeed,
    playerGroundContact,
    wakeField.getTexture(),
    wakeMetrics,
    getActiveTrackTexture(),
    preset.fieldRadius,
    getActiveTrackStrength()
  );
  renderSceneFrame();
  lastFrameRenderMs = performance.now() - renderStartedAt;
  recordWebGlBenchmarkFrame(frameTimestampMs);
  previousWakePlayerPosition.copy(player.position);
  updateStats(rawDelta, time);
  emitWebGlRendererFrameSample(time);
  logGlobalFrameHitch(time, simulatedDeltaThisFrame, rawDelta, frameStartedAt);
  logEchoDetonationFrame(time, simulatedDeltaThisFrame, frameStartedAt);
}

function renderSceneFrame(): void {
  renderRuntime.renderCurrentScene(getEffectiveBloomStrength());
}

function updateBenchmarkPlayer(delta: number, time: number): void {
  const motion = createRenderBenchmarkMotion(
    time,
    delta,
    preset.fieldRadius,
    isCourseMode(activePlayMode)
      ? (fraction) => raceTrack.samplePointAt(fraction)
      : null
  );
  benchmarkPlayerPosition.set(
    motion.x,
    sampleFieldHeight(motion.x, motion.z) + PLAYER_START_HEIGHT,
    motion.z
  );
  benchmarkPlayerVelocity.set(motion.velocityX, 0, motion.velocityZ);
  player.applyScriptedPose(
    benchmarkPlayerPosition,
    benchmarkPlayerVelocity,
    motion.facingYawRadians,
    delta,
    time
  );
}

function recordWebGlBenchmarkFrame(frameTimestampMs: number): void {
  const stats = renderRuntime.getStats();
  const activeSources = rippleSources.getActiveSources(simulationTimeSeconds);
  recordRenderBenchmarkFrame({
    backendId: "webgl",
    updateCpuMs: lastFrameUpdateMs,
    snapshotCpuMs: lastFrameSnapshotMs,
    renderCpuMs: lastFrameRenderMs,
    gpuFrameMs: stats.gpuFrameMs ?? null,
    gpuFrameSequence: stats.gpuFrameSequence ?? null,
    gpuTimerMode: stats.gpuTimerMode ?? "unavailable",
    gpuTimerErrorCount: stats.gpuTimerErrorCount ?? 0,
    semantic: {
      playMode: activePlayMode ?? "none",
      qualityId: preset.id,
      fieldInstances: rippleField.getInstanceCount(),
      particleBudget: preset.particleBudget,
      activeParticles: particles.getActiveCount(),
      activeSources: activeSources.length,
      activeEchoes: echoZones.getActiveCount(),
      playerSpeed: player.getSpeed(),
      bloomEnabled: getEffectiveBloomStrength() > 0.02,
      shadowMode: renderer.shadowMap.enabled ? "three-shadow-map" : "disabled",
      viewportWidth: renderRuntime.canvas.width,
      viewportHeight: renderRuntime.canvas.height,
      pixelRatio: stats.pixelRatio,
      deviceLost: false
    }
  }, frameTimestampMs);
}

function describeWebGlVisualCapture(tick: number): Readonly<Record<string, unknown>> {
  camera.updateMatrixWorld();
  const sourceSnapshot = rippleSources.getRenderSourceSnapshot(simulationTimeSeconds);
  const echoSnapshot = echoZones.getRenderSnapshot(simulationTimeSeconds);
  const fieldBuild = rippleField.getBuildStats();
  const courseEnabled = activePlayMode === "track" || activePlayMode === "training";
  const courseMask = courseEnabled ? raceTrack.getMaskSnapshot() : null;
  const courseWalls = courseEnabled ? raceTrack.getWallSnapshot() : null;
  const viewProjectionMatrix = new THREE.Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .toArray();
  const training = activePlayMode === "training"
    ? trainingRun.getPresentationSnapshot()
    : null;
  return {
    backendId: "webgl",
    presentationProfile: "webgl-reference",
    fieldPalette: settings.fieldPaletteId,
    resolvedFieldPalette: resolveFieldPaletteForProfile(settings.fieldPaletteId, "webgl-reference"),
    playMode: activePlayMode ?? "none",
    timeTrial: isTimeTrialMode() ? timeTrial.getSnapshot() : null,
    trackId: isTimeTrialMode() ? trackPicker.selected.id : null,
    timeTrialGate: isTimeTrialMode() ? timeTrial.getNextGate() : null,
    tick,
    simulationTimeSeconds,
    qualityId: preset.id,
    skyboxId: skybox.getActiveOption().id,
    bloomEnabled: getEffectiveBloomStrength() > 0.02,
    shadowMode: renderer.shadowMap.enabled ? "three-shadow-map" : "disabled",
    fieldInstances: rippleField.getInstanceCount(),
    activeSources: sourceSnapshot.activeCount,
    activeEchoes: echoSnapshot.activeEchoes,
    activeParticles: particles.getActiveCount(),
    sourceState: createVisualCaptureSourceState(sourceSnapshot),
    echoState: createVisualCaptureEchoState(echoSnapshot),
    particleState: createVisualCaptureParticleState(
      particles.getSnapshot(),
      getRenderRandomSourceDescriptor("particles")
    ),
    field: {
      mode: fieldBuild.mode,
      fullHexCount: fieldBuild.fullHexCount,
      culledHexCount: fieldBuild.culledHexCount,
      instanceCount: fieldBuild.instanceCount
    },
    course: createVisualCaptureCourseState(courseEnabled, courseMask, courseWalls),
    player: {
      position: exactVectorSnapshot(player.position),
      velocity: exactVectorSnapshot(player.velocity),
      speed: player.getSpeed(),
      groundContact: player.getGroundContactStrength(),
      facingYawRadians: player.getFacingYaw()
    },
    camera: {
      position: exactVectorSnapshot(camera.position),
      quaternion: {
        x: camera.quaternion.x,
        y: camera.quaternion.y,
        z: camera.quaternion.z,
        w: camera.quaternion.w
      },
      viewProjectionMatrix
    },
    training: training ? {
      active: training.active,
      complete: training.complete,
      stepId: training.stepId,
      stepIndex: training.stepIndex,
      markerVisible: training.marker.visible,
      markerPosition: exactVectorSnapshot(new THREE.Vector3(
        training.marker.position.x,
        training.marker.position.y,
        training.marker.position.z
      )),
      markerFacingYawRadians: training.marker.facingYawRadians,
      markerDigest: hashVisualCaptureNumbers([
        training.marker.position.x,
        training.marker.position.y,
        training.marker.position.z,
        training.marker.facingYawRadians
      ])
    } : null,
    viewport: {
      width: renderer.domElement.width,
      height: renderer.domElement.height,
      pixelRatio: renderer.getPixelRatio()
    }
  };
}

function exactVectorSnapshot(value: THREE.Vector3): { readonly x: number; readonly y: number; readonly z: number } {
  return { x: value.x, y: value.y, z: value.z };
}

function spawnPulse(
  position: THREE.Vector3,
  strength: number,
  options = MANUAL_PULSE_OPTIONS,
  startTime = simulationTimeSeconds
): void {
  rippleSources.add(position, startTime, strength, options);

  // Particle density is intentionally decoupled from pulse brightness. A pulse
  // should read as a little cloud of tiny glitter motes, not as one bright blob.
  spawnPulseParticles(position, strength);
}

function spawnPulseParticles(position: THREE.Vector3, strength: number): void {
  const count = Math.max(0, Math.floor(
    preset.burstParticleCount * settings.particleDensity * (0.42 + strength * 1.7)
  ));
  if (settings.particlesEnabled) {
    particles.spawnPulseBurst(position, count, strength);
  }
}

function triggerJumpRipple(event: PlayerJumpEvent): void {
  // Takeoff is a smaller pressure release: visible enough to sell the jump,
  // but intentionally quieter than the landing impact.
  spawnPulse(event.position, event.strength, JUMP_TAKEOFF_OPTIONS);
  debugEvent("player.jump", "Player jumped from field surface", {
    time: roundMetric(simulationTimeSeconds),
    strength: roundMetric(event.strength),
    position: vectorPayload(event.position)
  }, "info");
}

function triggerLandingRipple(event: PlayerJumpEvent): void {
  spawnPulse(event.position, event.strength, JUMP_LANDING_OPTIONS);
  debugEvent("player.jump", "Player landed on field surface", {
    time: roundMetric(simulationTimeSeconds),
    strength: roundMetric(event.strength),
    airtimeSeconds: roundMetric(event.airtimeSeconds),
    impactSpeed: roundMetric(event.impactSpeed),
    position: vectorPayload(event.position)
  }, "info");
}

function seedEchoZones(time: number): void {
  if (activePlayMode === null) return;
  if (activePlayMode === "training") return;
  if (activePlayMode === "arena") {
    seedArenaEchoZones(time);
    return;
  }

  for (let index = 0; index < ECHO_ZONE_INITIAL_COUNT; index += 1) {
    const fraction = ECHO_ZONE_TRACK_SEED_FRACTIONS[index] ?? index / ECHO_ZONE_INITIAL_COUNT;
    const lateralOffsetMeters = index === 1
      ? raceTrack.getSafeEchoJitterMeters(ECHO_ZONE_RADIUS) * 0.34
      : -raceTrack.getSafeEchoJitterMeters(ECHO_ZONE_RADIUS) * 0.22;
    if (!spawnEchoZoneAtTrackFraction(time, fraction, lateralOffsetMeters)) {
      spawnEchoZone(time);
    }
  }
  nextEchoZoneAt = time + ECHO_ZONE_SPAWN_INTERVAL_SECONDS;
}

function seedArenaEchoZones(time: number): void {
  for (let index = 0; index < ECHO_ZONE_INITIAL_COUNT; index += 1) {
    const seed = ECHO_ZONE_ARENA_SEED_POLAR[index] ?? { angle: index / ECHO_ZONE_INITIAL_COUNT, radius: 0.4 };
    const position = createArenaEchoSeedPosition(seed.angle, seed.radius);
    if (!position || !echoZones.isPositionClear(position, ECHO_ZONE_MIN_ZONE_DISTANCE)) {
      spawnEchoZone(time);
      continue;
    }

    addEchoZoneAtPosition(position, time);
  }
  nextEchoZoneAt = time + ECHO_ZONE_SPAWN_INTERVAL_SECONDS;
}

function maybeSpawnEchoZone(time: number): void {
  if (isRenderBenchmarkEnabled()) return;
  if (activePlayMode === "training") return;
  if (time < nextEchoZoneAt) return;
  if (echoZones.getActiveCount() >= ECHO_ZONE_MAX_ACTIVE) {
    nextEchoZoneAt = time + 1;
    return;
  }

  const spawned = spawnEchoZone(time);
  nextEchoZoneAt = time + (spawned ? ECHO_ZONE_SPAWN_INTERVAL_SECONDS : 1.2);
}

function spawnEchoZone(time: number): boolean {
  const position = createEchoZonePosition();
  if (!position) return false;
  addEchoZoneAtPosition(position, time);
  return true;
}

function spawnEchoZoneAtTrackFraction(time: number, fraction: number, lateralOffsetMeters: number): boolean {
  const position = raceTrack.samplePointAt(fraction, lateralOffsetMeters);
  if (!echoZones.isPositionClear(position, ECHO_ZONE_MIN_ZONE_DISTANCE)) return false;

  position.y = sampleFieldHeight(position.x, position.z) + 0.16;
  addEchoZoneAtPosition(position, time);
  return true;
}

function addEchoZoneAtPosition(position: THREE.Vector3, time: number): void {
  echoZones.add(position, time, {
    radius: ECHO_ZONE_RADIUS,
    triggerRadius: ECHO_ZONE_TRIGGER_RADIUS,
    burstStrength: ECHO_ZONE_BURST_STRENGTH,
    discBurstRadius: ECHO_ZONE_DISC_BURST_RADIUS
  });
}

function createEchoZonePosition(): THREE.Vector3 | null {
  if (activePlayMode === null) return null;
  if (activePlayMode === "training") return null;
  if (activePlayMode === "arena") {
    return createArenaEchoZonePosition();
  }

  const maxJitterMeters = raceTrack.getSafeEchoJitterMeters(ECHO_ZONE_RADIUS);

  for (let attempt = 0; attempt < ECHO_ZONE_SPAWN_ATTEMPTS; attempt += 1) {
    const fraction = echoPlacementRandom();
    const lateralOffsetMeters = (echoPlacementRandom() * 2 - 1) * maxJitterMeters;
    const position = raceTrack.samplePointAt(fraction, lateralOffsetMeters);
    const playerDistance = Math.hypot(position.x - player.position.x, position.z - player.position.z);
    if (playerDistance < ECHO_ZONE_MIN_PLAYER_DISTANCE) continue;
    if (!echoZones.isPositionClear(position, ECHO_ZONE_MIN_ZONE_DISTANCE)) continue;

    position.y = sampleFieldHeight(position.x, position.z) + 0.16;
    return position;
  }

  debugEvent("track.echoPlacement", "Failed to find a clear Echo position on the race track", {
    attempts: ECHO_ZONE_SPAWN_ATTEMPTS,
    activeEchoes: echoZones.getActiveCount(),
    trackWidthMeters: roundMetric(raceTrack.getTrackWidthMeters())
  }, "warn");
  return null;
}

function spawnTrainingEchoAtTrackFraction(fraction: number, lateralOffsetMeters: number, time: number): boolean {
  // Training owns exactly one scripted Echo. Clearing first keeps the lesson
  // deterministic even if the user changes settings mid-run and restarts it.
  echoZones.clear();
  nextEchoZoneAt = Infinity;
  return spawnEchoZoneAtTrackFraction(time, fraction, lateralOffsetMeters);
}

function spawnTrainingCelebrationPulse(position: THREE.Vector3, time: number): void {
  spawnPulse(position, 0.46, ECHO_BURST_OPTIONS, time);
}

function createArenaEchoZonePosition(): THREE.Vector3 | null {
  const maxSpawnRadius = Math.max(0, preset.fieldRadius - ECHO_ZONE_RADIUS - PLAYER_BOUNDARY_PADDING);

  for (let attempt = 0; attempt < ECHO_ZONE_SPAWN_ATTEMPTS; attempt += 1) {
    // sqrt keeps the distribution even across a disc instead of clustering at
    // the center, which matters now that Arena mode is a real sandbox again.
    const radius = Math.sqrt(echoPlacementRandom()) * maxSpawnRadius;
    const angle = echoPlacementRandom() * Math.PI * 2;
    const position = new THREE.Vector3(
      Math.cos(angle) * radius,
      0,
      Math.sin(angle) * radius
    );
    const playerDistance = Math.hypot(position.x - player.position.x, position.z - player.position.z);
    if (playerDistance < ECHO_ZONE_MIN_PLAYER_DISTANCE) continue;
    if (!echoZones.isPositionClear(position, ECHO_ZONE_MIN_ZONE_DISTANCE)) continue;

    position.y = sampleFieldHeight(position.x, position.z) + 0.16;
    return position;
  }

  debugEvent("arena.echoPlacement", "Failed to find a clear Echo position in the arena", {
    attempts: ECHO_ZONE_SPAWN_ATTEMPTS,
    activeEchoes: echoZones.getActiveCount(),
    arenaRadiusMeters: roundMetric(settings.arenaRadiusMeters)
  }, "warn");
  return null;
}

function createArenaEchoSeedPosition(angleFraction: number, radiusFraction: number): THREE.Vector3 | null {
  const maxSpawnRadius = Math.max(0, preset.fieldRadius - ECHO_ZONE_RADIUS - PLAYER_BOUNDARY_PADDING);
  const radius = THREE.MathUtils.clamp(radiusFraction, 0, 1) * maxSpawnRadius;
  const angle = angleFraction * Math.PI * 2;
  const position = new THREE.Vector3(
    Math.cos(angle) * radius,
    0,
    Math.sin(angle) * radius
  );
  const playerDistance = Math.hypot(position.x - player.position.x, position.z - player.position.z);
  if (playerDistance < ECHO_ZONE_MIN_PLAYER_DISTANCE) return null;

  position.y = sampleFieldHeight(position.x, position.z) + 0.16;
  return position;
}

function collectEchoZones(time: number): void {
  const triggeredZones = echoZones.collectAt(player.position, time);
  if (triggeredZones.length > 0) {
    gamepad.playHaptic({ durationMs: 240, strongMagnitude: 0.58, weakMagnitude: 0.72 });
    echoDebugFrameWatchUntil = Math.max(echoDebugFrameWatchUntil, time + ECHO_DETONATION_FRAME_LOG_SECONDS);
    debugEvent("echo.collect", "Collected Echo zones this frame", {
      time: roundMetric(time),
      triggeredCount: triggeredZones.length,
      playerPosition: vectorPayload(player.position),
      activeEchoesAfterCollect: echoZones.getActiveCount(),
      activeVisualBursts: echoZones.getCollectBurstCount(),
      particleActiveBeforeGameBurst: particles.getActiveCount(),
      quality: preset.id,
      particleBudget: preset.particleBudget,
      particleDensity: roundMetric(settings.particleDensity)
    });
  }

  for (const echo of triggeredZones) {
    triggerEchoZone(echo, time);
  }
}

function triggerEchoZone(echo: TriggeredEchoZone, time: number): void {
  const detonationStartedAt = performance.now();
  const position = echo.position.clone();
  position.y = sampleFieldHeight(position.x, position.z) + 0.45;
  const effectPosition = echo.effectPosition.clone();

  if (activePlayMode === "training") {
    trainingRun.handleEchoCollected(time, player.getTelemetry(), raceTrack);
    updateTrainingHud();
  }

  // Echoes are map pickups, but once collected they become ordinary pulse
  // sources so the shader, lights, and HUD can reuse the existing wave path.
  debugMeasure(
    "echo.collect",
    "Added Echo ripple source",
    () => rippleSources.add(position, time, echo.burstStrength, ECHO_BURST_OPTIONS),
    {
      time: roundMetric(time),
      strength: echo.burstStrength,
      position: vectorPayload(position)
    },
    2
  );

  const rawParticleCount = Math.max(0, Math.floor(
    preset.burstParticleCount * settings.particleDensity * (0.58 + echo.burstStrength * 0.45)
  ));
  const particleCap = Math.max(
    ECHO_DISC_BURST_MIN_PARTICLE_CAP,
    Math.floor(preset.particleBudget * ECHO_DISC_BURST_PARTICLE_CAP_RATIO)
  );
  const particleCount = Math.min(rawParticleCount, particleCap);
  const activeBeforeParticles = particles.getActiveCount();
  let emittedParticleCount = 0;
  if (settings.particlesEnabled) {
    const particleLogPayload: RippleDebugPayload = {
      rawParticleBudget: rawParticleCount,
      cappedParticleBudget: particleCount,
      particleCap,
      emittedParticleCount,
      activeParticlesBefore: activeBeforeParticles,
      particleBudget: preset.particleBudget,
      quality: preset.id,
      particleDensity: roundMetric(settings.particleDensity),
      discBurstRadius: echo.discBurstRadius,
      effectPosition: vectorPayload(effectPosition)
    };
    debugMeasure(
      "echo.collect",
      "Spawned elevated Echo poof-disc particles",
      () => {
        emittedParticleCount = particles.spawnDiscBurst(
          effectPosition,
          particleCount,
          echo.burstStrength,
          echo.discBurstRadius
        );
        particleLogPayload.emittedParticleCount = emittedParticleCount;
      },
      particleLogPayload,
      10
    );
  }
  debugEvent("echo.collect", "Finished Echo detonation gameplay burst", {
    totalMs: roundMetric(performance.now() - detonationStartedAt),
    rawParticleBudget: rawParticleCount,
    cappedParticleBudget: particleCount,
    emittedParticleCount,
    effectPosition: vectorPayload(effectPosition),
    activeParticlesAfter: particles.getActiveCount(),
    activeVisualBursts: echoZones.getCollectBurstCount(),
    activeRippleSources: rippleSources.getActiveSources(time).length
  });
}

function wireControls(): void {
  versionLink.textContent = APP_VERSION;
  mainMenuVersionLink.textContent = APP_VERSION;
  renderPlayerChangelog(changelogContent);
  updateAppChrome();

  menuToggle.addEventListener("click", () => {
    if (appState === "mainMenu") return;
    setMenuVisible(!menuVisible);
  });
  resumeButton.addEventListener("click", () => {
    setMenuVisible(false);
  });
  exitToMainMenuButton.addEventListener("click", () => {
    showMainMenu();
  });
  retryTimeTrialButton.addEventListener("click", retryTimeTrial);
  sceneMenuBackdrop.addEventListener("pointerdown", (event) => {
    if (event.target === sceneMenuBackdrop) setMenuVisible(false);
  });
  startTrainingButton.addEventListener("click", () => {
    startGame("training", "menu");
  });
  startArenaButton.addEventListener("click", () => {
    startGame("arena", "menu");
  });
  mainMenuVersionLink.addEventListener("click", () => {
    setChangelogVisible(true);
  });
  versionLink.addEventListener("click", () => {
    setChangelogVisible(true);
  });
  changelogClose.addEventListener("click", () => {
    setChangelogVisible(false);
  });
  changelogBackdrop.addEventListener("pointerdown", (event) => {
    if (event.target === changelogBackdrop) setChangelogVisible(false);
  });
  window.addEventListener("keydown", handleGlobalKeyDown, { capture: true });
  document.addEventListener("pointerlockchange", handlePointerLockChange);

  mobileQuery.addEventListener("change", updateMobileControlsVisibility);
  updateMobileControlsVisibility();
  wireMobileControls();

  pulseButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (!areSceneInputsEnabled()) return;
    player.triggerPulse();
  });

  qualitySelect.addEventListener("change", () => {
    if (!isQualityId(qualitySelect.value)) return;
    cancelScheduledFieldRebuild();
    settings.qualityId = qualitySelect.value;
    enforceFieldInstanceBudget("quality");
    syncFieldScaleControls();
    preset = getQualityPreset(settings);
    settings.bloomStrength = preset.bloomStrength;
    settings.bloomEnabled = settings.bloomStrength > 0;
    bloomSlider.value = String(settings.bloomStrength);
    updateEffectToggle(bloomToggle, settings.bloomEnabled, bloomSlider);
    applyQualityPreset(preset, false);
  });
  skyboxSelect.addEventListener("change", () => {
    if (!isSkyboxId(skyboxSelect.value)) return;
    settings.skyboxId = skyboxSelect.value;
    skybox.setSkybox(settings.skyboxId);
    updateSceneFog(preset);
  });
  fieldPaletteSelect.addEventListener("change", () => {
    if (!isFieldPaletteId(fieldPaletteSelect.value)) return;
    settings.fieldPaletteId = fieldPaletteSelect.value;
    debugEvent("settings.change", "Field palette changed", {
      backendId: "webgl",
      setting: "fieldPalette",
      fieldPalette: settings.fieldPaletteId,
      resolvedFieldPalette: resolveFieldPaletteForProfile(settings.fieldPaletteId, "webgl-reference")
    });
  });

  voxelSizeSlider.addEventListener("input", () => {
    settings.voxelSizeMeters = Number(voxelSizeSlider.value);
    enforceFieldInstanceBudget("voxel-size");
    preset = getQualityPreset(settings);
    syncFieldScaleControls();
    scheduleFieldRebuild();
  });
  arenaRadiusSlider.addEventListener("input", () => {
    settings.arenaRadiusMeters = Number(arenaRadiusSlider.value);
    enforceFieldInstanceBudget("arena-radius");
    preset = getQualityPreset(settings);
    syncFieldScaleControls();
    scheduleFieldRebuild();
  });
  baseSpeedSlider.addEventListener("input", () => {
    updatePlayerSpeedSettingsFromControls("base");
  });
  boostSpeedSlider.addEventListener("input", () => {
    updatePlayerSpeedSettingsFromControls("boost");
  });
  surfaceGripSlider.addEventListener("input", () => {
    settings.surfaceGrip = THREE.MathUtils.clamp(
      Number(surfaceGripSlider.value),
      SURFACE_GRIP_LIMITS.min,
      SURFACE_GRIP_LIMITS.max
    );
    player.setSurfaceGrip(settings.surfaceGrip);
    updateSurfaceGripValue();
    syncTimeTrialSetup();
  });
  leftStickSensitivitySlider.addEventListener("input", () => {
    settings.gamepadSensitivity = {
      ...settings.gamepadSensitivity,
      leftStick: Number(leftStickSensitivitySlider.value)
    };
    player.setGamepadSensitivity(settings.gamepadSensitivity);
    updateGamepadSensitivityValues();
  });
  rightStickSensitivitySlider.addEventListener("input", () => {
    settings.gamepadSensitivity = {
      ...settings.gamepadSensitivity,
      rightStick: Number(rightStickSensitivitySlider.value)
    };
    player.setGamepadSensitivity(settings.gamepadSensitivity);
    updateGamepadSensitivityValues();
  });
  heightSlider.addEventListener("input", () => {
    settings.rippleHeight = Number(heightSlider.value);
  });
  radiusSlider.addEventListener("input", () => {
    settings.rippleRadius = Number(radiusSlider.value);
  });
  depthSlider.addEventListener("input", () => {
    settings.waveMedium.effectiveDepth = Number(depthSlider.value);
    updateDepthSpeedValue();
  });
  particleSlider.addEventListener("input", () => {
    settings.particleDensity = Number(particleSlider.value);
  });
  particleToggle.addEventListener("click", () => {
    settings.particlesEnabled = !settings.particlesEnabled;
    particles.setEnabled(settings.particlesEnabled);
    updateEffectToggle(particleToggle, settings.particlesEnabled, particleSlider);
  });
  bloomSlider.addEventListener("input", () => {
    settings.bloomStrength = THREE.MathUtils.clamp(Number(bloomSlider.value), 0, 0.38);
  });
  bloomToggle.addEventListener("click", () => {
    settings.bloomEnabled = !settings.bloomEnabled;
    updateEffectToggle(bloomToggle, settings.bloomEnabled, bloomSlider);
  });
  perfOverlayToggle.addEventListener("click", () => {
    setPerfOverlayVisible(!perfOverlayVisible);
  });
}

function syncControlValues(): void {
  syncSkyboxOptions();
  qualitySelect.value = settings.qualityId;
  skyboxSelect.value = settings.skyboxId;
  fieldPaletteSelect.value = settings.fieldPaletteId;
  voxelSizeSlider.min = String(VOXEL_SIZE_MIN_METERS);
  voxelSizeSlider.max = String(VOXEL_SIZE_MAX_METERS);
  voxelSizeSlider.step = "0.05";
  voxelSizeSlider.value = String(settings.voxelSizeMeters);
  arenaRadiusSlider.min = String(ARENA_RADIUS_MIN_METERS);
  arenaRadiusSlider.max = String(ARENA_RADIUS_MAX_METERS);
  arenaRadiusSlider.step = "5";
  arenaRadiusSlider.value = String(settings.arenaRadiusMeters);
  syncFieldScaleControls();
  baseSpeedSlider.min = String(PLAYER_SPEED_LIMITS.base.min);
  baseSpeedSlider.max = String(PLAYER_SPEED_LIMITS.base.max);
  baseSpeedSlider.step = String(PLAYER_SPEED_LIMITS.base.step);
  boostSpeedSlider.max = String(PLAYER_SPEED_LIMITS.boost.max);
  boostSpeedSlider.step = String(PLAYER_SPEED_LIMITS.boost.step);
  syncPlayerSpeedControls();
  surfaceGripSlider.min = String(SURFACE_GRIP_LIMITS.min);
  surfaceGripSlider.max = String(SURFACE_GRIP_LIMITS.max);
  surfaceGripSlider.step = String(SURFACE_GRIP_LIMITS.step);
  surfaceGripSlider.value = String(settings.surfaceGrip);
  leftStickSensitivitySlider.min = String(GAMEPAD_SENSITIVITY_LIMITS.min);
  leftStickSensitivitySlider.max = String(GAMEPAD_SENSITIVITY_LIMITS.max);
  leftStickSensitivitySlider.step = String(GAMEPAD_SENSITIVITY_LIMITS.step);
  leftStickSensitivitySlider.value = String(settings.gamepadSensitivity.leftStick);
  rightStickSensitivitySlider.min = String(GAMEPAD_SENSITIVITY_LIMITS.min);
  rightStickSensitivitySlider.max = String(GAMEPAD_SENSITIVITY_LIMITS.max);
  rightStickSensitivitySlider.step = String(GAMEPAD_SENSITIVITY_LIMITS.step);
  rightStickSensitivitySlider.value = String(settings.gamepadSensitivity.rightStick);
  updateGamepadSensitivityValues();
  heightSlider.value = String(settings.rippleHeight);
  radiusSlider.value = String(settings.rippleRadius);
  depthSlider.value = String(settings.waveMedium.effectiveDepth);
  particleSlider.value = String(settings.particleDensity);
  updateEffectToggle(particleToggle, settings.particlesEnabled, particleSlider);
  particles.setEnabled(settings.particlesEnabled);
  bloomSlider.value = String(settings.bloomStrength);
  updateEffectToggle(bloomToggle, settings.bloomEnabled, bloomSlider);
  setPerfOverlayVisible(perfOverlayVisible);
}

function syncSkyboxOptions(): void {
  if (skyboxSelect.options.length > 0) return;

  for (const option of SKYBOX_OPTIONS) {
    const optionElement = document.createElement("option");
    optionElement.value = option.id;
    optionElement.textContent = option.label;
    skyboxSelect.append(optionElement);
  }
}

function enforceFieldInstanceBudget(changedControl: FieldScaleChangedControl): void {
  if (isCourseMode(activePlayMode)) {
    // The guardrail estimates the old full circular field. Track mode clips the
    // rebuild to the ribbon plus skirt; Training reuses that same course path.
    // Coupling arena radius and hex size here makes the UI lie about what the
    // course modes can actually afford.
    return;
  }

  const result = applyFieldInstanceBudget(settings, changedControl, fieldStressModeEnabled);
  if (!result.applied) return;

  debugEvent("field.guardrail", "Clamped field scale to instance budget", {
    changedControl: result.changedControl,
    clampedField: result.clampedField,
    quality: result.quality,
    maxInstances: result.maxInstances,
    estimatedInstancesBefore: result.estimatedInstancesBefore,
    estimatedInstancesAfter: result.estimatedInstancesAfter,
    voxelSizeMetersBefore: roundMetric(result.voxelSizeMetersBefore),
    voxelSizeMetersAfter: roundMetric(result.voxelSizeMetersAfter),
    arenaRadiusMetersBefore: roundMetric(result.arenaRadiusMetersBefore),
    arenaRadiusMetersAfter: roundMetric(result.arenaRadiusMetersAfter)
  }, "warn");
}

function syncFieldScaleControls(): void {
  voxelSizeSlider.value = String(settings.voxelSizeMeters);
  arenaRadiusSlider.value = String(settings.arenaRadiusMeters);
  updateVoxelSizeValue();
  updateArenaRadiusValue();
}

function isFieldStressModeEnabled(): boolean {
  const queryValue = new URLSearchParams(window.location.search).get("stress");
  const storedValue = readLocalStorageValue("rippleStressMode");
  return queryValue === "1" || storedValue === "1";
}

function readLocalStorageValue(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function areSceneInputsEnabled(): boolean {
  return appState === "playing" && !changelogVisible && !timeTrialLocksMovement();
}

function getEffectiveBloomStrength(): number {
  return settings.bloomEnabled ? settings.bloomStrength : 0;
}

function getEffectiveRenderSettings(): typeof settings {
  return settings.bloomEnabled ? settings : { ...settings, bloomStrength: 0 };
}

function updateEffectToggle(button: HTMLButtonElement, enabled: boolean, slider: HTMLInputElement): void {
  updateBinaryToggle(button, enabled);
  slider.disabled = !enabled;
}

function updateBinaryToggle(button: HTMLButtonElement, enabled: boolean): void {
  button.textContent = enabled ? "On" : "Off";
  button.setAttribute("aria-pressed", String(enabled));
}

function handleGamepadUiInput(): void {
  const state = gamepad.getState();
  if (!state.connected) return;
  if (trackPicker.isOpen) return trackPicker.handleGamepad(gamepad);

  // View is the controller-side diagnostics shortcut. It works everywhere so
  // performance tuning never requires reaching back for the keyboard.
  if (gamepad.consumePress(GAMEPAD_BUTTON.view)) {
    setPerfOverlayVisible(!perfOverlayVisible);
    gamepad.playHaptic({ durationMs: 48, strongMagnitude: 0.04, weakMagnitude: 0.12 });
  }

  if (gamepad.consumePress(GAMEPAD_BUTTON.menu)) {
    if (changelogVisible) {
      setChangelogVisible(false);
    } else if (appState !== "mainMenu") {
      setMenuVisible(appState !== "paused");
    }
    gamepad.playHaptic({ durationMs: 54, strongMagnitude: 0.06, weakMagnitude: 0.14 });
    return;
  }

  // B is gameplay braking while the race is live, then returns to conventional
  // Back behavior whenever an overlay owns controller input.
  if (appState !== "playing" && gamepad.consumePress(GAMEPAD_BUTTON.secondary)) {
    if (changelogVisible) {
      setChangelogVisible(false);
    } else if (appState === "paused") {
      setMenuVisible(false);
    }
    return;
  }

  const root = getActiveGamepadMenuRoot();
  if (!root) return;

  const allowNavigation = root !== timeTrialPresentation.resultsElement
    || timeTrialPresentation.allowResultsNavigation(state.leftStick.magnitude);
  if (allowNavigation) {
    const verticalDirection = consumeGamepadNavigationPair("up", "down");
    if (verticalDirection !== 0) {
      moveGamepadFocus(root, verticalDirection);
    }

    const horizontalDirection = consumeGamepadNavigationPair("left", "right");
    if (horizontalDirection !== 0) {
      const adjusted = adjustFocusedGamepadControl(horizontalDirection);
      if (!adjusted && appState === "mainMenu") moveGamepadFocus(root, horizontalDirection);
    }
  }

  if (!gamepad.consumePress(GAMEPAD_BUTTON.primary)) return;
  const focusable = getGamepadFocusableElements(root);
  const activeElement = document.activeElement instanceof HTMLElement
    && focusable.includes(document.activeElement)
    ? document.activeElement
    : focusable[0];
  if (!activeElement) return;

  activeElement.focus({ preventScroll: true });
  if (activeElement instanceof HTMLButtonElement) {
    activeElement.click();
    gamepad.playHaptic({ durationMs: 62, strongMagnitude: 0.05, weakMagnitude: 0.18 });
  }
}

function getActiveGamepadMenuRoot(): HTMLElement | null {
  if (changelogVisible) return changelogDialog;
  if (appState === "mainMenu") return mainMenu;
  if (appState === "paused") return sceneMenu;
  if (isTimeTrialMode() && timeTrial.getSnapshot().status === "finished") return timeTrialPresentation.resultsElement;
  return null;
}

function consumeGamepadNavigationPair(
  negative: GamepadNavigationDirection,
  positive: GamepadNavigationDirection
): number {
  const negativePressed = gamepad.consumeNavigation(negative);
  const positivePressed = gamepad.consumeNavigation(positive);
  return (positivePressed ? 1 : 0) - (negativePressed ? 1 : 0);
}

function moveGamepadFocus(root: HTMLElement, direction: number): void {
  const focusable = getGamepadFocusableElements(root);
  if (focusable.length === 0) return;

  const currentIndex = document.activeElement instanceof HTMLElement
    ? focusable.indexOf(document.activeElement)
    : -1;
  const nextIndex = currentIndex < 0
    ? 0
    : (currentIndex + Math.sign(direction) + focusable.length) % focusable.length;
  const next = focusable[nextIndex];
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" });
}

function getGamepadFocusableElements(root: HTMLElement): HTMLElement[] {
  if (root === mainMenu) {
    // Visual game-menu order matters more than DOM header order here. A fresh
    // A press should start at Training, not unexpectedly open the version log.
    return [startTrainingButton, startTrackButton, startArenaButton, mainMenuVersionLink];
  }

  return Array.from(root.querySelectorAll<HTMLElement>(
    "button:not(:disabled), select:not(:disabled), input[type='range']:not(:disabled)"
  )).filter((element) => !element.hidden && element.closest("[hidden]") === null);
}

function adjustFocusedGamepadControl(direction: number): boolean {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLButtonElement && activeElement.matches("[data-settings-tab]")) {
    const tabs = Array.from(sceneMenu.querySelectorAll<HTMLButtonElement>("[data-settings-tab]"));
    const currentIndex = tabs.indexOf(activeElement);
    if (currentIndex < 0 || tabs.length === 0) return false;
    const nextIndex = (currentIndex + Math.sign(direction) + tabs.length) % tabs.length;
    const next = tabs[nextIndex];
    next.click();
    next.focus({ preventScroll: true });
    return true;
  }

  if (activeElement instanceof HTMLInputElement && activeElement.type === "range") {
    const step = Number(activeElement.step) || 1;
    const min = Number.isFinite(Number(activeElement.min)) ? Number(activeElement.min) : -Infinity;
    const max = Number.isFinite(Number(activeElement.max)) ? Number(activeElement.max) : Infinity;
    const nextValue = THREE.MathUtils.clamp(Number(activeElement.value) + Math.sign(direction) * step, min, max);
    activeElement.value = String(nextValue);
    activeElement.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }

  if (activeElement instanceof HTMLSelectElement) {
    activeElement.selectedIndex = THREE.MathUtils.clamp(
      activeElement.selectedIndex + Math.sign(direction),
      0,
      activeElement.options.length - 1
    );
    activeElement.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  return false;
}

function updateGamepadStatus(): void {
  const state = gamepad.getState();
  const controllerName = state.id.length > 44 ? `${state.id.slice(0, 41)}...` : state.id;
  const nextText = state.connected
    ? `${controllerName} ready - A select - Menu pause`
    : "Controller: press any button to connect";
  if (nextText === lastGamepadStatusText) return;

  lastGamepadStatusText = nextText;
  gamepadStatus.textContent = nextText;
  gamepadStatus.classList.toggle("gamepad-status--connected", state.connected);
}

function getGamepadDiagnosticsPayload(): RippleDebugPayload {
  const state = gamepad.getState();
  return {
    gamepadConnected: state.connected,
    gamepadActive: state.connected && performance.now() - state.lastInputAt <= 1_000,
    gamepadHapticsAvailable: state.hapticsAvailable,
    gamepadLeftStickSensitivity: roundMetric(settings.gamepadSensitivity.leftStick),
    gamepadRightStickSensitivity: roundMetric(settings.gamepadSensitivity.rightStick)
  };
}

function setPerfOverlayVisible(visible: boolean): void {
  perfOverlayVisible = visible;
  // Treat the dense perf panel and the top-left runtime counters as one
  // diagnostics cockpit. The title/badge stay visible for orientation, while
  // F2 or the pause-menu toggle brings the numbers back when tuning.
  const hideDiagnostics = appState === "mainMenu" || !visible;
  statsLine.hidden = hideDiagnostics;
  mediumLine.hidden = hideDiagnostics;
  perfOverlay.hidden = appState === "mainMenu" || !visible;
  updateBinaryToggle(perfOverlayToggle, visible);
}

function handleGlobalKeyDown(event: KeyboardEvent): void {
  if (event.code === "F2") {
    event.preventDefault();
    event.stopImmediatePropagation();
    setPerfOverlayVisible(!perfOverlayVisible);
    return;
  }

  if (event.code === "KeyR" && !event.repeat && isTimeTrialMode() && !changelogVisible) {
    event.preventDefault();
    event.stopImmediatePropagation();
    retryTimeTrial();
    return;
  }

  if (event.code !== "Escape") return;

  // Esc is the one global UI key for the lab. Capture it before the movement
  // rig sees the event so opening the menu cannot leave a phantom input behind.
  event.preventDefault();
  event.stopImmediatePropagation();

  if (changelogVisible) {
    setChangelogVisible(false);
    return;
  }

  if (trackPicker.isOpen) return trackPicker.close();
  if (appState === "mainMenu") return;
  setMenuVisible(appState !== "paused");
}

function handlePointerLockChange(): void {
  const pointerIsLockedToScene = document.pointerLockElement === renderer.domElement;
  if (!pointerIsLockedToScene && pointerLockWasActive && suppressNextPointerUnlockMenu) {
    suppressNextPointerUnlockMenu = false;
  } else if (!pointerIsLockedToScene && pointerLockWasActive && areSceneInputsEnabled()) {
    setMenuVisible(true);
  }
  pointerLockWasActive = pointerIsLockedToScene;
}

function setMenuVisible(visible: boolean, shouldFocus = true): void {
  if (visible && activePlayMode === null) return;
  if (!visible && changelogVisible) {
    setChangelogVisible(false, false);
  }

  menuVisible = visible;
  appState = visible ? "paused" : "playing";
  updateAppChrome();

  if (visible) {
    releaseTouchControls();
    if (document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock();
    }
    // A pause menu should put the safest action under focus first. Resume is
    // also the best keyboard target for users who opened the menu accidentally.
    if (shouldFocus) resumeButton.focus({ preventScroll: true });
  }
}

function setChangelogVisible(visible: boolean, shouldFocus = true): void {
  if (visible && appState === "playing") {
    setMenuVisible(true, false);
  }

  changelogVisible = visible;
  changelogBackdrop.hidden = !visible;
  if (visible) {
    releaseTouchControls();
    if (shouldFocus) changelogDialog.focus({ preventScroll: true });
  } else if (shouldFocus && menuVisible) {
    sceneMenu.focus({ preventScroll: true });
  } else if (shouldFocus && appState === "mainMenu") {
    mainMenuVersionLink.focus({ preventScroll: true });
  }

  updateMobileControlsVisibility();
}

function updateMobileControlsVisibility(): void {
  mobileControls.hidden = !mobileQuery.matches || !areSceneInputsEnabled();
}

function wireMobileControls(): void {
  for (const stick of mobileControls.querySelectorAll<HTMLElement>(".touch-stick")) {
    const knob = requireChild<HTMLElement>(stick, ".touch-stick__knob");
    const kind = stick.dataset.stick === "look" ? "look" : "move";
    stick.addEventListener("pointerdown", (event) => beginTouchStick(event, stick, knob, kind));
    stick.addEventListener("pointermove", updateTouchStick);
    stick.addEventListener("pointerup", endTouchStick);
    stick.addEventListener("pointercancel", endTouchStick);
  }
}

function beginTouchStick(event: PointerEvent, element: HTMLElement, knob: HTMLElement, kind: TouchStickKind): void {
  event.preventDefault();
  if (!areSceneInputsEnabled()) return;
  element.setPointerCapture(event.pointerId);
  const rect = element.getBoundingClientRect();
  const state: TouchStickState = {
    element,
    knob,
    kind,
    originX: rect.left + rect.width / 2,
    originY: rect.top + rect.height / 2,
    lastX: event.clientX,
    lastY: event.clientY
  };
  activeTouchSticks.set(event.pointerId, state);
  applyTouchStick(state, event.clientX, event.clientY);
}

function updateTouchStick(event: PointerEvent): void {
  const state = activeTouchSticks.get(event.pointerId);
  if (!state) return;
  event.preventDefault();
  state.lastX = event.clientX;
  state.lastY = event.clientY;
  applyTouchStick(state, event.clientX, event.clientY);
}

function endTouchStick(event: PointerEvent): void {
  const state = activeTouchSticks.get(event.pointerId);
  if (!state) return;
  activeTouchSticks.delete(event.pointerId);
  state.knob.style.transform = "translate3d(-50%, -50%, 0)";
  if (state.kind === "move") player.setMobileMoveIntent(0, 0);
  if (state.kind === "look") player.setMobileLookIntent(0, 0);
}

function applyTouchStick(state: TouchStickState, clientX: number, clientY: number): void {
  const maxDistance = state.element.clientWidth * 0.32;
  const rawX = clientX - state.originX;
  const rawY = clientY - state.originY;
  const distance = Math.min(maxDistance, Math.hypot(rawX, rawY));
  const angle = Math.atan2(rawY, rawX);
  const x = Math.cos(angle) * distance;
  const y = Math.sin(angle) * distance;
  state.knob.style.transform = `translate3d(calc(-50% + ${x}px), calc(-50% + ${y}px), 0)`;
  if (state.kind === "move") player.setMobileMoveIntent(x / maxDistance, -y / maxDistance);
  if (state.kind === "look") player.setMobileLookIntent(x / maxDistance, y / maxDistance);
}

function releaseTouchControls(): void {
  const releasedSticks = Array.from(activeTouchSticks);
  activeTouchSticks.clear();
  for (const [pointerId, state] of releasedSticks) {
    state.knob.style.transform = "translate3d(-50%, -50%, 0)";
    if (state.element.hasPointerCapture(pointerId)) state.element.releasePointerCapture(pointerId);
  }
  player.setMobileMoveIntent(0, 0);
  player.setMobileLookIntent(0, 0);
}

function requireChild<T extends HTMLElement>(parent: HTMLElement, selector: string): T {
  const element = parent.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required child: ${selector}`);
  return element;
}

function updateDepthSpeedValue(): void {
  // The slider controls effective depth, but the user-facing consequence is
  // propagation speed. Show the derived value right where the tuning happens.
  depthSpeedValue.textContent = `${getBasePropagationSpeedMetersPerSecond(settings.waveMedium).toFixed(1)} m/s`;
}

function updateTuningReadouts(): void {
  updateDepthSpeedValue();
  updateVoxelSizeValue();
  updateArenaRadiusValue();
  updatePlayerSpeedValues();
  updateSurfaceGripValue();
  updateGamepadSensitivityValues();
}

function updateVoxelSizeValue(): void {
  // Below one meter, centimeters are easier to scan than decimals. At or above
  // one meter, keep the decimal form so the baseline still reads as exactly 1m.
  voxelSizeValue.textContent = settings.voxelSizeMeters < 1
    ? `${Math.round(settings.voxelSizeMeters * 100)} cm`
    : `${settings.voxelSizeMeters.toFixed(2)} m`;
}

function updateArenaRadiusValue(): void {
  arenaRadiusValue.textContent = `${Math.round(settings.arenaRadiusMeters)} m`;
}

function updatePlayerSpeedSettingsFromControls(changedSlider: "base" | "boost"): void {
  const requestedBaseSpeed = changedSlider === "base"
    ? Number(baseSpeedSlider.value)
    : settings.playerSpeed.baseSpeedMetersPerSecond;
  const requestedBoostSpeed = Number(boostSpeedSlider.value);

  settings.playerSpeed = normalizePlayerSpeedSettings({
    baseSpeedMetersPerSecond: requestedBaseSpeed,
    boostSpeedMetersPerSecond: requestedBoostSpeed
  });
  player.setSpeedSettings(settings.playerSpeed);
  syncPlayerSpeedControls();
  syncTimeTrialSetup();
}

function syncPlayerSpeedControls(): void {
  // Keep boost meaningfully above base while either visible slider is adjusted.
  const minimumBoostSpeed = getMinimumBoostSpeedMetersPerSecond(
    settings.playerSpeed.baseSpeedMetersPerSecond
  );
  boostSpeedSlider.min = String(minimumBoostSpeed);
  baseSpeedSlider.value = String(settings.playerSpeed.baseSpeedMetersPerSecond);
  boostSpeedSlider.value = String(settings.playerSpeed.boostSpeedMetersPerSecond);
  updatePlayerSpeedValues();
}

function updatePlayerSpeedValues(): void {
  baseSpeedValue.textContent = `${settings.playerSpeed.baseSpeedMetersPerSecond.toFixed(1)} m/s`;
  boostSpeedValue.textContent = `${settings.playerSpeed.boostSpeedMetersPerSecond.toFixed(1)} m/s`;
}

function updateSurfaceGripValue(): void {
  // Grip is shown as a simple baseline multiplier: 100% is the committed
  // default handling, lower is slicker, higher is tighter.
  surfaceGripValue.textContent = `${Math.round(settings.surfaceGrip * 100)}%`;
}

function updateGamepadSensitivityValues(): void {
  // Present sensitivity as a response percentage around the neutral 100%
  // baseline; it is easier to compare at a glance than raw multipliers.
  leftStickSensitivityValue.textContent = `${Math.round(settings.gamepadSensitivity.leftStick * 100)}%`;
  rightStickSensitivityValue.textContent = `${Math.round(settings.gamepadSensitivity.rightStick * 100)}%`;
}

function scheduleFieldRebuild(): void {
  cancelScheduledFieldRebuild();

  // Rebuilding the InstancedMesh can be expensive at small voxel sizes and
  // large arenas. Debouncing keeps slider drags playable while still making the
  // final setting feel responsive once the user pauses for a breath.
  fieldRebuildTimeoutId = window.setTimeout(() => {
    fieldRebuildTimeoutId = 0;
    rebuildFieldGeometry(preset);
  }, FIELD_REBUILD_DEBOUNCE_MS);
}

function cancelScheduledFieldRebuild(): void {
  if (fieldRebuildTimeoutId === 0) return;
  window.clearTimeout(fieldRebuildTimeoutId);
  fieldRebuildTimeoutId = 0;
}

type FieldRebuildOptions = {
  readonly reseedEchoes?: boolean;
};

function rebuildFieldGeometry(
  nextPreset: QualityPreset,
  reason = "field-rebuild",
  options: FieldRebuildOptions = {}
): void {
  const rebuildStartedAt = performance.now();
  if (isCourseMode(activePlayMode)) {
    syncRaceTrackArena(nextPreset, reason);
  }
  rippleField.rebuild(nextPreset, getActiveFieldPlacementClipper());
  syncTimeTrialSetup();
  wakeField.reset(reason);
  updateStageFloor(nextPreset);
  const reseededEchoes = options.reseedEchoes ?? activePlayMode !== null;
  if (reseededEchoes) {
    resetEchoZonesAfterPlayAreaRebuild(simulationTimeSeconds, reason);
  }
  updateShadowResolution(nextPreset.shadowMapSize, nextPreset.fieldRadius);
  resize();
  prewarmRenderPipelines();

  const durationMs = performance.now() - rebuildStartedAt;
  const wakeMetrics = wakeField.getMetrics();
  const buildStats = rippleField.getBuildStats();
  debugEvent("field.rebuild", "Rebuilt hex tile field geometry", {
    durationMs: roundMetric(durationMs),
    mode: activePlayMode ?? "none",
    quality: nextPreset.id,
    hexCount: rippleField.getInstanceCount(),
    fullHexCount: buildStats.fullHexCount,
    culledHexCount: buildStats.culledHexCount,
    clipper: buildStats.clipperLabel,
    hexDiameterMeters: roundMetric(settings.voxelSizeMeters),
    arenaRadiusMeters: roundMetric(settings.arenaRadiusMeters),
    echoZonesReseeded: reseededEchoes,
    sceneRadius: roundMetric(nextPreset.fieldRadius),
    tileSpacing: roundMetric(nextPreset.tileSpacing),
    wakeMode: wakeMetrics.mode,
    wakeTextureSize: wakeMetrics.textureSize
  }, durationMs > GLOBAL_FRAME_HITCH_MS ? "warn" : "info");
}

function resetEchoZonesAfterPlayAreaRebuild(time: number, reason: string): void {
  if (activePlayMode === null) return;

  if (activePlayMode === "training") {
    echoZones.clear();
    trainingRun.reset(reason);
    trainingRun.start(time, player.position, player.getTelemetry(), raceTrack);
    debugEvent("training.reset", "Restarted Training Run after play-area rebuild", {
      reason,
      arenaRadiusMeters: roundMetric(settings.arenaRadiusMeters),
      hexDiameterMeters: roundMetric(settings.voxelSizeMeters)
    }, "info");
    return;
  }

  // Resizing can move either the Arena boundary or the Track walls under
  // existing Echoes. Re-seeding is cleaner than trying to project every live
  // collectible back into a newly shaped play area with stale spacing checks.
  echoZones.clear();
  seedEchoZones(time);

  debugEvent("echo.reset", "Reseeded Echo zones after play-area rebuild", {
    mode: activePlayMode,
    reason,
    activeEchoes: echoZones.getActiveCount(),
    arenaRadiusMeters: roundMetric(settings.arenaRadiusMeters),
    hexDiameterMeters: roundMetric(settings.voxelSizeMeters)
  }, "info");
}

function applyQualityPreset(nextPreset: QualityPreset, initial: boolean): void {
  renderer.shadowMap.enabled = nextPreset.shadowMapSize > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  updateSceneFog(nextPreset);
  bloomPass.strength = getEffectiveBloomStrength();

  if (!initial) {
    wakeField.resizeForPreset(nextPreset, "quality");
    rebuildFieldGeometry(nextPreset);
    particles = particles.resizeBudget(scene, nextPreset.particleBudget, getPixelRatio());
    pulseLights = pulseLights.resize(scene, nextPreset.pulseLightCount);
    prewarmRenderPipelines();
  }

  updateStageFloor(nextPreset);
  updateShadowResolution(nextPreset.shadowMapSize, nextPreset.fieldRadius);
  resize();
  updateAppChrome();
}

function updateSceneFog(nextPreset: QualityPreset): void {
  const activeSkybox = skybox.getActiveOption();
  scene.fog = new THREE.FogExp2(
    activeSkybox.fogColor,
    nextPreset.fogDensity * activeSkybox.fogDensityMultiplier
  );
}

function prewarmRenderPipelines(): void {
  const time = simulationTimeSeconds;

  // Keep startup/rebuild hitches out of the first visible gameplay frame by
  // compiling the field material and running a neutral wake pass immediately
  // after target allocation. The player positions match, so no wake is stamped.
  wakeField.prewarm({
    time,
    delta: 0,
    fieldRadius: preset.fieldRadius,
    playerPosition: player.position,
    previousPlayerPosition: player.position,
    playerVelocity: player.velocity,
    playerSpeed: 0,
    playerGroundContact: 1,
    waveMedium: settings.waveMedium,
    activeRippleSourceCount: rippleSources.getActiveSources(time).length,
    renderedRippleSourceCount: rippleField.getRenderedRippleSourceCount(),
    hexCount: rippleField.getInstanceCount(),
    qualityId: preset.id
  });
  renderer.compile(scene, camera);
}

function updateShadowResolution(size: number, fieldRadius: number): void {
  const mapSize = Math.max(1, size);
  const shadowDistance = Math.max(180, fieldRadius * 2.7);

  for (const source of sceneLightSources) {
    source.light.castShadow = size > 0;
    source.light.shadow.mapSize.set(mapSize, mapSize);
    source.light.shadow.camera.near = 1;
    source.light.shadow.camera.far = shadowDistance;
    source.light.shadow.needsUpdate = true;
  }
}

function createLighting(): void {
  const ambient = new THREE.HemisphereLight(0x87ccff, 0x06111a, 0.82);
  scene.add(ambient);

  const keySource = createSceneLightSource(
    "Cyan key source fixture",
    "Cyan key source spotlight",
    KEY_LIGHT_FIXTURE
  );
  sceneLightSources.push(keySource);
  scene.add(keySource.object, keySource.target);

  const rimSource = createSceneLightSource(
    "Magenta rim source fixture",
    "Magenta rim source spotlight",
    RIM_LIGHT_FIXTURE
  );
  sceneLightSources.push(rimSource);
  scene.add(rimSource.object, rimSource.target);
}

function createSceneLightSource(
  name: string,
  lightName: string,
  fixture: SceneSpotLightFixtureConfig
): SceneLightSource {
  const color = new THREE.Color(fixture.colorHex);
  const hotColor = color.clone().lerp(new THREE.Color(0xffffff), 0.72);
  const object = new THREE.Group();
  object.name = name;

  // These fixtures are the actual key/rim sources. The visible part is now a
  // layered billboard impostor: flat shader cards that always face the camera,
  // overlap into a soft glow volume, and sit on top of real light objects.
  const plasmaVisual = new THREE.Group();
  plasmaVisual.name = `${name} billboard plasma volume`;
  object.add(plasmaVisual);

  const billboardMaterials: THREE.ShaderMaterial[] = [];
  const billboardGeometry = new THREE.PlaneGeometry(1, 1);
  const billboardLayers = [
    {
      name: "outer fog bloom",
      size: 8.8,
      opacity: 0.36,
      coreRadius: 0.18,
      fogPower: 1.15,
      filamentStrength: 0.18,
      timeScale: 0.46,
      depthOffset: -0.04,
      renderOrder: 2
    },
    {
      name: "middle plasma haze",
      size: 5.2,
      opacity: 0.58,
      coreRadius: 0.24,
      fogPower: 1.55,
      filamentStrength: 0.36,
      timeScale: 0.78,
      depthOffset: 0,
      renderOrder: 3
    },
    {
      name: "hot inner corona",
      size: 2.25,
      opacity: 0.86,
      coreRadius: 0.42,
      fogPower: 2.25,
      filamentStrength: 0.62,
      timeScale: 1.14,
      depthOffset: 0.04,
      renderOrder: 4
    }
  ] as const;

  for (const layer of billboardLayers) {
    const material = createPlasmaBillboardMaterial(color, hotColor, layer);
    const billboard = new THREE.Mesh(billboardGeometry, material);
    billboard.name = `${name} ${layer.name} billboard`;
    billboard.scale.setScalar(layer.size * fixture.visualScale);
    billboard.position.z = layer.depthOffset * fixture.visualScale;
    billboard.renderOrder = layer.renderOrder;
    billboard.frustumCulled = false;
    plasmaVisual.add(billboard);
    billboardMaterials.push(material);
  }

  const light = new THREE.SpotLight(
    fixture.colorHex,
    fixture.intensity,
    1,
    SCENE_SPOT_LIGHT_ANGLE_RADIANS,
    SCENE_SPOT_LIGHT_PENUMBRA,
    SCENE_SPOT_LIGHT_DECAY
  );
  light.name = lightName;
  light.position.set(0, 0, 0);
  light.shadow.bias = -0.00018;
  light.shadow.normalBias = 0.018;
  object.add(light);

  const fillLight = new THREE.PointLight(
    fixture.colorHex,
    fixture.intensity * 0.018,
    42 * fixture.visualScale,
    1.9
  );
  fillLight.name = `${name} local plasma glow`;
  fillLight.castShadow = false;
  object.add(fillLight);

  const target = new THREE.Object3D();
  target.name = `${name} aim target`;
  target.position.set(0, 0.35, 0);
  light.target = target;

  return {
    object,
    light,
    fillLight,
    target,
    plasmaVisual,
    billboardMaterials,
    fixture,
    phaseOffset: Math.hypot(
      fixture.sourcePosition.x,
      fixture.sourcePosition.y,
      fixture.sourcePosition.z
    ) * 0.037
  };
}

function createPlasmaBillboardMaterial(
  color: THREE.Color,
  hotColor: THREE.Color,
  layer: {
    readonly opacity: number;
    readonly coreRadius: number;
    readonly fogPower: number;
    readonly filamentStrength: number;
    readonly timeScale: number;
  }
): THREE.ShaderMaterial {
  // This is the practical "volumetric" cheat: radial fog and animated plasma
  // filaments in screen-facing UV space. Multiple layers stack into a glow
  // cloud while keeping the light count and geometry count tiny.
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: color.clone() },
      uHotColor: { value: hotColor.clone() },
      uOpacity: { value: layer.opacity },
      uCoreRadius: { value: layer.coreRadius },
      uFogPower: { value: layer.fogPower },
      uFilamentStrength: { value: layer.filamentStrength },
      uTimeScale: { value: layer.timeScale }
    },
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uHotColor;
      uniform float uOpacity;
      uniform float uCoreRadius;
      uniform float uFogPower;
      uniform float uFilamentStrength;
      uniform float uTimeScale;
      varying vec2 vUv;

      void main() {
        vec2 centeredUv = vUv - vec2(0.5);
        float radius = length(centeredUv) * 2.0;
        float angle = atan(centeredUv.y, centeredUv.x);
        float time = uTime * uTimeScale;

        float fog = exp(-pow(radius * 1.42, uFogPower + 1.0));
        float edgeFade = smoothstep(1.0, 0.18, radius);
        float core = smoothstep(uCoreRadius, 0.0, radius);
        float filamentA = sin(angle * 7.0 + radius * 9.0 - time * 1.8);
        float filamentB = sin(centeredUv.x * 18.0 - centeredUv.y * 11.0 + time * 2.4);
        float filamentC = sin((centeredUv.x + centeredUv.y) * 15.0 + time * 3.1);
        float filaments = smoothstep(1.05, 2.25, filamentA + filamentB + filamentC);
        float breath = 0.88 + 0.12 * sin(time * 3.4 + radius * 5.0);
        float alpha = (fog * 0.72 + core * 0.6 + filaments * uFilamentStrength) *
          edgeFade * uOpacity * breath;
        if (alpha < 0.002) discard;

        vec3 color = mix(uColor * 1.45, uHotColor * 4.6, clamp(core + filaments * 0.65, 0.0, 1.0));
        gl_FragColor = vec4(color, alpha);
      }
    `
  });
}

function updateSceneLightSourceVisuals(time: number): void {
  for (const source of sceneLightSources) {
    const localTime = time + source.phaseOffset;
    for (const material of source.billboardMaterials) {
      material.uniforms.uTime.value = localTime;
    }

    // The impostor planes face the camera every frame. The actual SpotLight and
    // PointLight are siblings, so this visual billboard trick never changes the
    // direction or position of the real illumination.
    source.plasmaVisual.quaternion.copy(camera.quaternion);
    source.plasmaVisual.scale.setScalar(1 + Math.sin(localTime * 2.4) * 0.035);
  }
}

function updateSceneLightSources(nextPreset: QualityPreset): void {
  for (const source of sceneLightSources) {
    const resolved = resolveSceneSpotLightFixture(source.fixture, nextPreset.fieldRadius);
    source.object.position.set(
      resolved.position.x,
      resolved.position.y,
      resolved.position.z
    );
    source.target.position.set(resolved.target.x, resolved.target.y, resolved.target.z);
    source.light.intensity = resolved.intensity;
    source.light.distance = resolved.range;
    source.light.angle = resolved.angleRadians;
    source.light.penumbra = resolved.penumbra;
    source.light.decay = resolved.decay;
    source.light.shadow.camera.far = Math.max(180, nextPreset.fieldRadius * 2.7);
    source.light.shadow.needsUpdate = true;
    source.fillLight.intensity = resolved.intensity * 0.018;
    source.fillLight.distance = Math.max(28, nextPreset.fieldRadius * 0.34);
  }
}

function createStageFloor(): THREE.Mesh {
  const geometry = new THREE.CircleGeometry(1, 192);
  const material = new THREE.MeshStandardMaterial({
    color: 0x06101b,
    metalness: 0.38,
    roughness: 0.48,
    emissive: 0x02070d,
    emissiveIntensity: 0.65
  });
  const floor = new THREE.Mesh(geometry, material);
  floor.name = "Dark reflective stage floor";
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = STAGE_FLOOR_Y;
  floor.receiveShadow = true;
  scene.add(floor);
  return floor;
}

function updateStageFloor(nextPreset: QualityPreset): void {
  // The floor is a unit circle scaled to the active arena. Reusing one mesh is
  // much cheaper than throwing away geometry every time the arena slider moves.
  const floorRadius = nextPreset.fieldRadius + nextPreset.tileSpacing * 0.5;
  stageFloor.scale.set(floorRadius, floorRadius, 1);
  arenaBarrier.setRadius(floorRadius);
  syncCircularArenaShellVisibility();
  updateSceneLightSources(nextPreset);
}

function syncCircularArenaShellVisibility(): void {
  const visible = activePlayMode === "arena";
  stageFloor.visible = visible;
  arenaBarrier.setVisible(visible);
}

function createAvatar(activeAvatarStyle: AvatarStyle = "hoverPod"): PlayerAvatar {
  // Keep the old avatar as a real inactive style path. That makes it easy to
  // restore or cannibalize later without leaving dead code for TypeScript to
  // complain about, because apparently the compiler has opinions too.
  switch (activeAvatarStyle) {
    case "legacyGlowOrb":
      return createLegacyGlowAvatar();
    case "hoverPod":
    default:
      return createHoverPodAvatar();
  }
}

function createHoverPodAvatar(): PlayerAvatar {
  const object = new THREE.Group();
  object.name = "Player hover pod avatar";

  const headingGroup = new THREE.Group();
  headingGroup.name = "Player hover pod facing group";
  object.add(headingGroup);

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x64f6df,
    emissive: 0x0b8b8f,
    emissiveIntensity: 0.66,
    metalness: 0.22,
    roughness: 0.2,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    transmission: 0.08
  });
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.44, 2), bodyMaterial);
  body.name = "Player hover pod glass body";
  body.scale.set(0.95, 0.44, 1.5);
  body.castShadow = true;
  headingGroup.add(body);

  const planformMaterial = new THREE.MeshBasicMaterial({
    color: 0x6dffe7,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const planform = new THREE.Mesh(createHoverPodPlanformGeometry(), planformMaterial);
  planform.name = "Player hover pod luminous forward planform";
  planform.position.y = -0.03;
  headingGroup.add(planform);

  const coreMaterial = new THREE.MeshBasicMaterial({
    color: 0x8ffff0,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), coreMaterial);
  core.name = "Player hover pod internal plasma core";
  core.position.z = 0.18;
  headingGroup.add(core);

  const noseMaterial = new THREE.MeshBasicMaterial({
    color: 0xb8fff2,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.82, 32, 1, true), noseMaterial);
  nose.name = "Player hover pod bright forward nose";
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 0.78;
  headingGroup.add(nose);

  const spineMaterial = new THREE.MeshBasicMaterial({
    color: 0xeaffff,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const forwardSpine = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.32, 12), spineMaterial);
  forwardSpine.name = "Player hover pod forward luminous spine";
  forwardSpine.rotation.x = Math.PI / 2;
  forwardSpine.position.set(0, 0.08, 0.34);
  headingGroup.add(forwardSpine);

  const noseGlint = new THREE.Mesh(
    new THREE.SphereGeometry(0.105, 18, 12),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  noseGlint.name = "Player hover pod forward glint";
  noseGlint.position.z = 1.12;
  headingGroup.add(noseGlint);

  const tailMaterial = new THREE.MeshBasicMaterial({
    color: 0x4dfff1,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const tailGlow = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.18, 32, 1, true), tailMaterial);
  tailGlow.name = "Player hover pod rear plasma tail";
  tailGlow.rotation.x = -Math.PI / 2;
  tailGlow.position.z = -0.7;
  headingGroup.add(tailGlow);

  const rearLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 16, 10),
    new THREE.MeshBasicMaterial({
      color: 0x53ffee,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  rearLamp.name = "Player hover pod rear lamp";
  rearLamp.position.z = -0.58;
  headingGroup.add(rearLamp);

  const thrusterMaterial = new THREE.MeshBasicMaterial({
    color: 0x72fff0,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const leftThruster = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10), thrusterMaterial);
  leftThruster.name = "Player hover pod left rear thruster";
  leftThruster.position.set(-0.28, -0.02, -0.78);
  const rightThruster = leftThruster.clone();
  rightThruster.name = "Player hover pod right rear thruster";
  rightThruster.position.x = 0.28;
  headingGroup.add(leftThruster, rightThruster);

  const finMaterial = new THREE.MeshBasicMaterial({
    color: 0x8dc8ff,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  headingGroup.add(createHoverPodFin(-1, finMaterial), createHoverPodFin(1, finMaterial));

  const orbitTrails = createAvatarOrbitTrails();
  headingGroup.add(orbitTrails.trails, orbitTrails.points);

  const coreLight = new THREE.PointLight(0x8fffe0, 4.8, 19, 1.65);
  coreLight.name = "Player hover pod local field light";
  coreLight.position.y = 0.32;
  object.add(coreLight);

  const floorLight = new THREE.PointLight(0x55cfff, 2.15, 14, 1.45);
  floorLight.name = "Player hover pod low cyan field fill";
  floorLight.position.y = -1.05;
  object.add(floorLight);

  const noseLight = new THREE.PointLight(0xb8fff2, 1.65, 8.5, 1.8);
  noseLight.name = "Player hover pod forward readability light";
  noseLight.position.copy(AVATAR_FORWARD_AXIS).multiplyScalar(1.08);
  noseLight.position.y = 0.08;
  headingGroup.add(noseLight);

  return {
    object,
    update(delta, time, position, movementSpeed, facingYaw) {
      object.position.copy(position);
      headingGroup.rotation.y = facingYaw;

      const breathingGlow = Math.sin(time * 4) * 0.5 + 0.5;
      const movementGlow = THREE.MathUtils.clamp(movementSpeed / 18, 0, 1);

      // The body keeps a directional pod silhouette. The little internal core
      // gets the old magical spin so the avatar still feels alive, not like a
      // flat gameplay marker pretending it is art.
      body.scale.set(0.95 + breathingGlow * 0.025, 0.44 + breathingGlow * 0.015, 1.5 + movementGlow * 0.14);
      planformMaterial.opacity = 0.22 + breathingGlow * 0.05 + movementGlow * 0.09;
      core.rotation.x += delta * 1.7;
      core.rotation.y += delta * 2.4;
      core.rotation.z -= delta * 0.9;
      coreMaterial.opacity = 0.58 + breathingGlow * 0.12;
      bodyMaterial.emissiveIntensity = 0.58 + breathingGlow * 0.22 + movementGlow * 0.18;
      noseMaterial.opacity = 0.55 + breathingGlow * 0.1 + movementGlow * 0.1;
      spineMaterial.opacity = 0.48 + breathingGlow * 0.12 + movementGlow * 0.12;
      tailMaterial.opacity = 0.2 + movementGlow * 0.25 + breathingGlow * 0.07;
      tailGlow.scale.set(0.85 + movementGlow * 0.18, 0.9 + movementGlow * 0.52, 0.85 + movementGlow * 0.18);
      rearLamp.scale.setScalar(0.9 + breathingGlow * 0.18 + movementGlow * 0.2);
      noseGlint.scale.setScalar(0.88 + breathingGlow * 0.22);
      const thrusterScale = 0.9 + breathingGlow * 0.16 + movementGlow * 0.32;
      leftThruster.scale.setScalar(thrusterScale);
      rightThruster.scale.setScalar(thrusterScale);
      thrusterMaterial.opacity = 0.68 + breathingGlow * 0.12 + movementGlow * 0.16;
      finMaterial.opacity = 0.34 + breathingGlow * 0.08 + movementGlow * 0.11;
      updateAvatarHoverTrails(orbitTrails, time, movementGlow);

      // Keep the useful local-light behavior from the old avatar. None of these
      // lights casts shadows; moving point-light shadows would be extremely
      // rude to the dense hex field.
      coreLight.intensity = 4.0 + breathingGlow * 1.0 + movementGlow * 1.55;
      coreLight.distance = 17 + movementGlow * 5;
      floorLight.intensity = 1.7 + breathingGlow * 0.44 + movementGlow * 0.95;
      floorLight.distance = 12 + movementGlow * 4;
      noseLight.intensity = 1.15 + breathingGlow * 0.28 + movementGlow * 0.72;
    }
  };
}

function createHoverPodFin(side: -1 | 1, material: THREE.MeshBasicMaterial): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([
        side * 0.18, -0.07, 0.08,
        side * 0.9, -0.03, -0.35,
        side * 0.3, 0.16, -0.74
      ]),
      3
    )
  );
  geometry.setIndex([0, 1, 2]);
  geometry.computeVertexNormals();

  const fin = new THREE.Mesh(geometry, material);
  fin.name = side < 0 ? "Player hover pod left glow fin" : "Player hover pod right glow fin";
  return fin;
}

function createHoverPodPlanformGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([
        0, 0, 1.16,
        -0.66, 0, -0.1,
        -0.34, 0, -0.72,
        0, 0, -0.5,
        0.34, 0, -0.72,
        0.66, 0, -0.1
      ]),
      3
    )
  );
  geometry.setIndex([
    0, 1, 5,
    1, 2, 3,
    1, 3, 5,
    3, 4, 5
  ]);
  geometry.computeVertexNormals();
  return geometry;
}

function createLegacyGlowAvatar(): PlayerAvatar {
  // Shelved in favor of the hover pod on v0.3.20-ALPHA. Keep this intact rather
  // than deleting it; the glass shell, orbit motes, and local-light tuning are
  // still useful reference parts for later avatar styles.
  const object = new THREE.Group();
  object.name = "Player shelved glow orb avatar";

  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.34, 2),
    new THREE.MeshStandardMaterial({
      color: 0x39ffd7,
      emissive: 0x0c8f88,
      emissiveIntensity: 1.05,
      metalness: 0.18,
      roughness: 0.28
    })
  );
  core.castShadow = true;
  object.add(core);

  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.54, 1),
    new THREE.MeshPhysicalMaterial({
      color: 0x7dffd8,
      emissive: 0x0b4c57,
      emissiveIntensity: 0.38,
      metalness: 0.06,
      roughness: 0.16,
      transparent: true,
      opacity: 0.26,
      depthWrite: false
    })
  );
  shell.name = "Player readable glass shell";
  object.add(shell);

  const orbitTrails = createAvatarOrbitTrails();
  object.add(orbitTrails.trails, orbitTrails.points);

  const coreLight = new THREE.PointLight(0x8fffe0, 4.4, 19, 1.65);
  coreLight.name = "Player bright local field light";
  coreLight.position.y = 0.35;
  object.add(coreLight);

  const floorLight = new THREE.PointLight(0x55cfff, 2.1, 14, 1.45);
  floorLight.name = "Player low cyan field fill";
  floorLight.position.y = -1.05;
  object.add(floorLight);

  return {
    object,
    update(delta, time, position, movementSpeed) {
      object.position.copy(position);
      core.rotation.x += delta * 1.3;
      core.rotation.y += delta * 1.9;
      shell.rotation.x -= delta * 0.55;
      shell.rotation.y += delta * 0.7;
      const breathingGlow = Math.sin(time * 4) * 0.5 + 0.5;
      const movementGlow = THREE.MathUtils.clamp(movementSpeed / 18, 0, 1);
      updateAvatarOrbitTrails(orbitTrails, time, movementGlow);

      // The player should now behave like an actual local light source for the
      // hex field. Keep shadows off for this moving light pair; point-light
      // shadows would be expensive with tens of thousands of instanced cells.
      coreLight.intensity = 3.8 + breathingGlow * 0.9 + movementGlow * 1.4;
      coreLight.distance = 17 + movementGlow * 5;
      floorLight.intensity = 1.65 + breathingGlow * 0.42 + movementGlow * 0.9;
      floorLight.distance = 12 + movementGlow * 4;
    }
  };
}

function createAvatarOrbitTrails(): AvatarOrbitTrails {
  const positions = new Float32Array(AVATAR_ORBIT_MOTE_COUNT * 3);
  const colors = new Float32Array(AVATAR_ORBIT_MOTE_COUNT * 3);
  const alphas = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const sizes = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const twinkles = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const trailVertexCount = AVATAR_ORBIT_MOTE_COUNT * AVATAR_ORBIT_TRAIL_SEGMENTS * 2;
  const trailPositions = new Float32Array(trailVertexCount * 3);
  const trailColors = new Float32Array(trailVertexCount * 3);
  const baseColors = new Float32Array(AVATAR_ORBIT_MOTE_COUNT * 3);
  const baseAngles = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const radii = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const heights = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const speeds = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const phases = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);
  const tilts = new Float32Array(AVATAR_ORBIT_MOTE_COUNT);

  for (let index = 0; index < AVATAR_ORBIT_MOTE_COUNT; index += 1) {
    const offset = index * 3;
    const hueMix = index / Math.max(1, AVATAR_ORBIT_MOTE_COUNT - 1);
    const color = new THREE.Color(0x7dffd8).lerp(new THREE.Color(0x8ea2ff), Math.sin(hueMix * Math.PI) * 0.55);

    // These motes replace the old torus rings. They orbit fast enough to imply
    // a circular path, while the trail geometry provides the visible arc.
    baseAngles[index] = index * 2.399963 + Math.random() * 0.65;
    radii[index] = 0.48 + Math.random() * 0.42;
    heights[index] = -0.12 + Math.random() * 0.82;
    speeds[index] = (index % 2 === 0 ? 1 : -1) * (3.2 + Math.random() * 2.7);
    phases[index] = Math.random() * Math.PI * 2;
    tilts[index] = -0.95 + Math.random() * 1.9;
    alphas[index] = 0.42 + Math.random() * 0.34;
    sizes[index] = 0.58 + Math.random() * 0.54;
    twinkles[index] = Math.random();

    colors[offset] = color.r;
    colors[offset + 1] = color.g;
    colors[offset + 2] = color.b;
    baseColors[offset] = color.r;
    baseColors[offset + 1] = color.g;
    baseColors[offset + 2] = color.b;
  }

  const pointGeometry = new THREE.BufferGeometry();
  pointGeometry.setAttribute("position", createAvatarDynamicAttribute(positions, 3));
  pointGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  pointGeometry.setAttribute("aAlpha", createAvatarDynamicAttribute(alphas, 1));
  pointGeometry.setAttribute("aSize", createAvatarDynamicAttribute(sizes, 1));
  pointGeometry.setAttribute("aTwinkle", new THREE.BufferAttribute(twinkles, 1));

  const trailGeometry = new THREE.BufferGeometry();
  trailGeometry.setAttribute("position", createAvatarDynamicAttribute(trailPositions, 3));
  trailGeometry.setAttribute("color", createAvatarDynamicAttribute(trailColors, 3));

  const points = new THREE.Points(pointGeometry, createAvatarMoteMaterial());
  points.name = "Player orbiting energy motes";
  points.frustumCulled = false;
  points.renderOrder = 6;

  const trails = new THREE.LineSegments(
    trailGeometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.26,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  trails.name = "Player long energy mote trails";
  trails.frustumCulled = false;
  trails.renderOrder = 5;

  return {
    points,
    trails,
    positions,
    alphas,
    sizes,
    trailPositions,
    trailColors,
    baseColors,
    baseAngles,
    radii,
    heights,
    speeds,
    phases,
    tilts
  };
}

function updateAvatarOrbitTrails(orbitTrails: AvatarOrbitTrails, time: number, movementGlow: number): void {
  orbitTrails.points.material.uniforms.uTime.value = time;
  orbitTrails.trails.material.opacity = 0.22 + movementGlow * 0.11;
  const trailStepSeconds = AVATAR_ORBIT_TRAIL_SECONDS / AVATAR_ORBIT_TRAIL_SEGMENTS;

  for (let index = 0; index < AVATAR_ORBIT_MOTE_COUNT; index += 1) {
    const pointOffset = index * 3;
    writeAvatarOrbitPosition(orbitTrails.positions, pointOffset, orbitTrails, index, time);
    orbitTrails.alphas[index] = 0.38 + movementGlow * 0.16 + Math.sin(time * 8.2 + orbitTrails.phases[index]) * 0.08;
    orbitTrails.sizes[index] = 0.58 + movementGlow * 0.22 + Math.sin(time * 5.4 + orbitTrails.phases[index]) * 0.06;

    for (let segment = 0; segment < AVATAR_ORBIT_TRAIL_SEGMENTS; segment += 1) {
      const segmentOffset = (index * AVATAR_ORBIT_TRAIL_SEGMENTS + segment) * 6;
      const olderTime = time - (segment + 1) * trailStepSeconds;
      const newerTime = time - segment * trailStepSeconds;
      writeAvatarOrbitPosition(orbitTrails.trailPositions, segmentOffset, orbitTrails, index, olderTime);
      writeAvatarOrbitPosition(orbitTrails.trailPositions, segmentOffset + 3, orbitTrails, index, newerTime);
      writeAvatarTrailColor(orbitTrails, index, segmentOffset, segment, false);
      writeAvatarTrailColor(orbitTrails, index, segmentOffset + 3, segment, true);
    }
  }

  orbitTrails.points.geometry.attributes.position.needsUpdate = true;
  orbitTrails.points.geometry.attributes.aAlpha.needsUpdate = true;
  orbitTrails.points.geometry.attributes.aSize.needsUpdate = true;
  orbitTrails.trails.geometry.attributes.position.needsUpdate = true;
  orbitTrails.trails.geometry.attributes.color.needsUpdate = true;
}

function updateAvatarHoverTrails(orbitTrails: AvatarOrbitTrails, time: number, movementGlow: number): void {
  orbitTrails.points.material.uniforms.uTime.value = time;
  orbitTrails.trails.material.opacity = 0.24 + movementGlow * 0.18;
  const trailStepSeconds = AVATAR_ORBIT_TRAIL_SECONDS / AVATAR_ORBIT_TRAIL_SEGMENTS;

  for (let index = 0; index < AVATAR_ORBIT_MOTE_COUNT; index += 1) {
    const pointOffset = index * 3;
    writeAvatarHoverTrailPosition(orbitTrails.positions, pointOffset, orbitTrails, index, time, movementGlow);
    orbitTrails.alphas[index] = 0.42 + movementGlow * 0.2 + Math.sin(time * 8.2 + orbitTrails.phases[index]) * 0.08;
    orbitTrails.sizes[index] = 0.62 + movementGlow * 0.24 + Math.sin(time * 5.4 + orbitTrails.phases[index]) * 0.06;

    for (let segment = 0; segment < AVATAR_ORBIT_TRAIL_SEGMENTS; segment += 1) {
      const segmentOffset = (index * AVATAR_ORBIT_TRAIL_SEGMENTS + segment) * 6;
      const olderTime = time - (segment + 1) * trailStepSeconds;
      const newerTime = time - segment * trailStepSeconds;
      writeAvatarHoverTrailPosition(
        orbitTrails.trailPositions,
        segmentOffset,
        orbitTrails,
        index,
        olderTime,
        movementGlow
      );
      writeAvatarHoverTrailPosition(
        orbitTrails.trailPositions,
        segmentOffset + 3,
        orbitTrails,
        index,
        newerTime,
        movementGlow
      );
      writeAvatarTrailColor(orbitTrails, index, segmentOffset, segment, false);
      writeAvatarTrailColor(orbitTrails, index, segmentOffset + 3, segment, true);
    }
  }

  orbitTrails.points.geometry.attributes.position.needsUpdate = true;
  orbitTrails.points.geometry.attributes.aAlpha.needsUpdate = true;
  orbitTrails.points.geometry.attributes.aSize.needsUpdate = true;
  orbitTrails.trails.geometry.attributes.position.needsUpdate = true;
  orbitTrails.trails.geometry.attributes.color.needsUpdate = true;
}

function writeAvatarHoverTrailPosition(
  target: Float32Array,
  offset: number,
  orbitTrails: AvatarOrbitTrails,
  index: number,
  time: number,
  movementGlow: number
): void {
  const phase = orbitTrails.phases[index];
  const angle = orbitTrails.baseAngles[index] + time * orbitTrails.speeds[index] * 0.56 +
    Math.sin(time * 1.8 + phase) * 0.14;
  const tailRank = (index % 6) / 5;
  const radius = orbitTrails.radii[index] * (0.28 + movementGlow * 0.12);
  const tailDepth = 0.24 + tailRank * (0.72 + movementGlow * 0.95);

  // The active avatar wants rear wake motes, not a symmetric halo. Keeping the
  // points in local pod space makes the sparkle tail follow actual player
  // facing when the heading group rotates.
  target[offset] = Math.cos(angle) * radius * 0.82;
  target[offset + 1] = 0.03 + Math.sin(angle * 1.6 + phase) * (0.18 + movementGlow * 0.07) +
    Math.sin(time * 3.2 + phase) * 0.045;
  target[offset + 2] = Math.sin(angle) * radius * 0.28 - tailDepth +
    Math.sin(time * 3.6 + phase) * 0.045;
}

function writeAvatarOrbitPosition(
  target: Float32Array,
  offset: number,
  orbitTrails: AvatarOrbitTrails,
  index: number,
  time: number
): void {
  const angle = orbitTrails.baseAngles[index] + time * orbitTrails.speeds[index] +
    Math.sin(time * 1.8 + orbitTrails.phases[index]) * 0.22;
  const radius = orbitTrails.radii[index] * (1 + Math.sin(time * 2.1 + orbitTrails.phases[index]) * 0.08);
  const flatX = Math.cos(angle) * radius;
  const flatZ = Math.sin(angle) * radius * 0.74;
  const localY = orbitTrails.heights[index] +
    Math.sin(angle * 1.7 + orbitTrails.phases[index]) * 0.2 +
    Math.sin(time * 3.1 + orbitTrails.phases[index]) * 0.08;
  const tilt = orbitTrails.tilts[index];
  const tiltedY = localY * Math.cos(tilt) - flatZ * Math.sin(tilt);
  const tiltedZ = localY * Math.sin(tilt) + flatZ * Math.cos(tilt);

  target[offset] = flatX;
  target[offset + 1] = tiltedY;
  target[offset + 2] = tiltedZ;
}

function writeAvatarTrailColor(
  orbitTrails: AvatarOrbitTrails,
  index: number,
  offset: number,
  segment: number,
  isNewerVertex: boolean
): void {
  const colorOffset = index * 3;
  const age01 = (segment + (isNewerVertex ? 0 : 1)) / (AVATAR_ORBIT_TRAIL_SEGMENTS + 1);
  const intensity = Math.pow(1 - age01, 1.45);

  orbitTrails.trailColors[offset] = orbitTrails.baseColors[colorOffset] * intensity;
  orbitTrails.trailColors[offset + 1] = orbitTrails.baseColors[colorOffset + 1] * intensity;
  orbitTrails.trailColors[offset + 2] = orbitTrails.baseColors[colorOffset + 2] * intensity;
}

function createAvatarMoteMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.5) },
      uTime: { value: 0 }
    },
    vertexShader: `
      uniform float uPixelRatio;
      uniform float uTime;
      attribute float aAlpha;
      attribute float aSize;
      attribute float aTwinkle;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vTwinkle;

      void main() {
        vColor = color;
        vAlpha = aAlpha;
        vTwinkle = 0.62 + 0.38 * sin(uTime * 11.0 + aTwinkle * 6.2831853);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = aSize * uPixelRatio * (118.0 / max(8.0, -mvPosition.z));
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vTwinkle;

      void main() {
        vec2 center = gl_PointCoord - vec2(0.5);
        float dist = length(center);
        float pinCore = smoothstep(0.08, 0.0, dist);
        float mote = smoothstep(0.3, 0.04, dist);
        float alpha = (pinCore * 0.9 + mote * 0.1) * vAlpha * vTwinkle;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vColor * (1.9 + pinCore * 3.8 + vTwinkle * 0.8), alpha);
      }
    `
  });
}

function createAvatarDynamicAttribute(array: Float32Array, itemSize: number): THREE.BufferAttribute {
  return new THREE.BufferAttribute(array, itemSize).setUsage(THREE.DynamicDrawUsage);
}

function updateStats(delta: number, time: number): void {
  frameCount += 1;
  fpsAccumulatorSeconds += delta;
  if (fpsAccumulatorSeconds < 0.35) return;

  const basePropagationSpeed = getBasePropagationSpeedMetersPerSecond(settings.waveMedium);
  const activeSources = rippleSources.getActiveSources(time);
  const newestSource = activeSources[0];
  const rawNewestStartTime = newestSource?.startTime;
  const rawNewestSpeedMultiplier = newestSource?.speedMultiplier;
  const newestStartTime = typeof rawNewestStartTime === "number" && Number.isFinite(rawNewestStartTime)
    ? rawNewestStartTime
    : time;
  const newestSpeedMultiplier =
    typeof rawNewestSpeedMultiplier === "number" && Number.isFinite(rawNewestSpeedMultiplier)
      ? rawNewestSpeedMultiplier
      : 1;
  const newestRingRadius = newestSource
    ? Math.max(0, time - newestStartTime) * basePropagationSpeed * newestSpeedMultiplier
    : 0;

  measuredFps = frameCount / fpsAccumulatorSeconds;
  frameCount = 0;
  fpsAccumulatorSeconds = 0;
  const buildStats = rippleField.getBuildStats();
  const clippedSuffix = buildStats.culledHexCount > 0
    ? ` (${formatCompactCount(buildStats.culledHexCount)} culled)`
    : "";
  statsLine.textContent = `${Math.round(measuredFps)} fps | ${rippleField.getInstanceCount().toLocaleString()} hexes${clippedSuffix} | ${preset.particleBudget.toLocaleString()} particles`;
  mediumLine.textContent = `${getPlayModeLabel()} | ${basePropagationSpeed.toFixed(1)} m/s | ${settings.waveMedium.effectiveDepth.toFixed(1)}m depth | ${formatVoxelSize(settings.voxelSizeMeters)} hex dia | ${settings.arenaRadiusMeters.toFixed(0)}m arena | ${echoZones.getActiveCount()} echoes | ${activeSources.length} pulses | newest ${newestRingRadius.toFixed(1)}m`;
  updatePerfOverlay(activeSources.length);
}

function updatePerfOverlay(activeSourceCount: number): void {
  const renderedSourceCount = rippleField.getRenderedRippleSourceCount();
  const renderedSourceLimit = rippleField.getRenderedRippleSourceLimit();
  const activeParticleCount = particles.getActiveCount();
  const drawCalls = renderer.info.render.calls;
  const triangles = renderer.info.render.triangles;
  const wakeMetrics = wakeField.getMetrics();

  // Keep the overlay data cheap and human-readable. These values are sampled on
  // the same cadence as the HUD, not every frame, so it can stay on while tuning.
  const buildStats = rippleField.getBuildStats();
  perfOverlayQuality.textContent = `${getPlayModeLabel()} / ${preset.label}`;
  perfFrame.textContent = `${(lastFrameUpdateMs + lastFrameRenderMs).toFixed(1)} ms`;
  perfUpdate.textContent = `${lastFrameUpdateMs.toFixed(1)} ms`;
  perfRender.textContent = `${lastFrameRenderMs.toFixed(1)} ms`;
  perfFps.textContent =
    `${Math.round(measuredFps)} | raw ${lastRawDeltaMs.toFixed(1)} ms | sim ${(lastSimulatedDeltaSeconds * 1000).toFixed(1)} ms/${lastSimStepCount}`;
  perfHexes.textContent = buildStats.culledHexCount > 0
    ? `${formatCompactCount(rippleField.getInstanceCount())} | -${formatCompactCount(buildStats.culledHexCount)}`
    : formatCompactCount(rippleField.getInstanceCount());
  perfParticles.textContent = `${formatCompactCount(activeParticleCount)}/${formatCompactCount(preset.particleBudget)}`;
  perfWaves.textContent = `${activeSourceCount} | GPU ${renderedSourceCount}/${renderedSourceLimit}`;
  perfWake.textContent = `${wakeMetrics.mode} | ${wakeMetrics.textureSize}px | ${wakeMetrics.passMs.toFixed(1)} ms`;
  perfRenderer.textContent = `${drawCalls}c | ${formatCompactCount(triangles)} tri | ${getPixelRatio().toFixed(2)}x`;
}

function logEchoDetonationFrame(time: number, delta: number, frameStartedAt: number): void {
  if (time > echoDebugFrameWatchUntil) return;

  const frameMs = performance.now() - frameStartedAt;
  const shouldSample = time - echoDebugLastFrameLogAt >= ECHO_DEBUG_FRAME_SAMPLE_SECONDS;
  const isSlow = frameMs >= ECHO_DEBUG_SLOW_FRAME_MS;
  if (!shouldSample && !isSlow) return;

  echoDebugLastFrameLogAt = time;
  debugEvent("echo.frame", "Frame timing during Echo detonation window", {
    time: roundMetric(time),
    frameMs: roundMetric(frameMs),
    updateMs: roundMetric(lastFrameUpdateMs),
    renderMs: roundMetric(lastFrameRenderMs),
    clockDeltaMs: roundMetric(delta * 1000),
    activeEchoes: echoZones.getActiveCount(),
    activeVisualBursts: echoZones.getCollectBurstCount(),
    activeParticles: particles.getActiveCount(),
    activeRippleSources: rippleSources.getActiveSources(time).length,
    renderedRippleSources: rippleField.getRenderedRippleSourceCount(),
    renderedRippleSourceLimit: rippleField.getRenderedRippleSourceLimit(),
    quality: preset.id,
    hexDiameterMeters: roundMetric(settings.voxelSizeMeters),
    arenaRadiusMeters: roundMetric(settings.arenaRadiusMeters),
    bloomStrength: roundMetric(getEffectiveBloomStrength())
  }, isSlow ? "warn" : "debug");
}

function logGlobalFrameHitch(time: number, delta: number, rawDelta: number, frameStartedAt: number): void {
  if (time < GLOBAL_FRAME_HITCH_WARMUP_SECONDS) return;
  if (document.visibilityState !== "visible") return;

  const frameMs = performance.now() - frameStartedAt;
  const updateMs = lastFrameUpdateMs;
  const renderMs = lastFrameRenderMs;
  const rawClockDeltaMs = rawDelta * 1000;
  const isSlowFrame = frameMs >= GLOBAL_FRAME_HITCH_MS || rawClockDeltaMs >= GLOBAL_FRAME_HITCH_MS;
  if (!isSlowFrame) return;

  // Echo detonation logging only watches a short post-collection window. This
  // broader breadcrumb catches stalls from render pressure, shader compilation,
  // or any other visible-tab hitch that lands outside that narrow window.
  if (time - lastGlobalFrameHitchLogAt < GLOBAL_FRAME_HITCH_LOG_INTERVAL_SECONDS) return;

  lastGlobalFrameHitchLogAt = time;
  const activeSources = rippleSources.getActiveSources(time);
  const wakeMetrics = wakeField.getMetrics();
  const hitchEvent = createGlobalFrameHitchEvent({
    time,
    frameMs,
    updateMs,
    renderMs,
    rawClockDeltaMs,
    cappedClockDeltaMs: delta * 1000,
    thresholdMs: GLOBAL_FRAME_HITCH_MS,
    echoWatchActive: time <= echoDebugFrameWatchUntil,
    activeEchoes: echoZones.getActiveCount(),
    activeVisualBursts: echoZones.getCollectBurstCount(),
    activeParticles: particles.getActiveCount(),
    particleBudget: preset.particleBudget,
    activeRippleSources: activeSources.length,
    renderedRippleSources: rippleField.getRenderedRippleSourceCount(),
    renderedRippleSourceLimit: rippleField.getRenderedRippleSourceLimit(),
    wakeMetrics,
    playMode: activePlayMode ?? "none",
    fullHexCount: rippleField.getBuildStats().fullHexCount,
    culledHexCount: rippleField.getBuildStats().culledHexCount,
    quality: preset.id,
    hexDiameterMeters: settings.voxelSizeMeters,
    arenaRadiusMeters: settings.arenaRadiusMeters,
    bloomStrength: getEffectiveBloomStrength(),
    particleDensity: settings.particleDensity,
    particlesEnabled: settings.particlesEnabled,
    bloomEnabled: settings.bloomEnabled,
    rendererPixelRatio: getPixelRatio(),
    visibilityState: document.visibilityState
  });
  debugEvent(hitchEvent.channel, hitchEvent.message, hitchEvent.payload, "warn");
}

function resize(): void {
  const { width, height } = getViewportSize();
  document.documentElement.style.setProperty("--app-height", `${height}px`);
  const pixelRatio = getPixelRatio();
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  bloomPass.setSize(width, height);
  particles.setPixelRatio(pixelRatio);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
}

function getViewportSize(): { width: number; height: number } {
  const visualViewport = window.visualViewport;
  return {
    width: Math.round(visualViewport?.width ?? window.innerWidth),
    height: Math.round(visualViewport?.height ?? window.innerHeight)
  };
}

function getPixelRatio(): number {
  return Math.min(window.devicePixelRatio || 1, settings.qualityId === "meltdown" ? 2.5 : 2);
}

function reportWebGlRendererMode(): void {
  const courseMode = isCourseMode(activePlayMode);
  const buildStats = rippleField.getBuildStats();
  debugEvent("renderer.mode", "Renderer mode selected", {
    requestedMode: rendererModeSelection.requestedMode,
    selectionSource: rendererModeSelection.source,
    activeBackend: "webgl",
    presentationProfile: "webgl-reference",
    fieldPalette: settings.fieldPaletteId,
    resolvedFieldPalette: resolveFieldPaletteForProfile(settings.fieldPaletteId, "webgl-reference"),
    rolloutStage: RENDERER_ROLLOUT_STAGE,
    rolloutDecisionCode: rendererRolloutDecision.decisionCode,
    rolloutPercent: rendererRolloutDecision.rolloutPercent ?? RENDERER_ROLLOUT_PERCENT,
    cohortBucket: rendererRolloutDecision.cohortBucket,
    cohortEligible: rendererRolloutDecision.checks?.cohortEligible ?? null,
    defaultEligible: false,
    playMode: activePlayMode ?? "none",
    raceTrackEnabled: courseMode,
    trackMaskUploaded: false,
    arenaBarrierEnabled: !courseMode,
    fieldLayoutMode: buildStats.mode === "clipped" ? "track-clipped" : "arena-full",
    culledHexCount: buildStats.culledHexCount,
    trackWallEnabled: courseMode,
    trackWallSegments: courseMode ? raceTrack.getWallSnapshot().segmentCount : 0,
    trainingEnabled: activePlayMode === "training",
    trainingStepIndex: activePlayMode === "training" ? trainingRun.getPresentationSnapshot().stepIndex : 0,
    trainingMarkerVisible: activePlayMode === "training" && trainingRun.getPresentationSnapshot().marker.visible,
    ...getGamepadDiagnosticsPayload(),
    fallbackReason: rendererModeSelection.fallbackReason
  }, "info");
}

function emitWebGlRendererFrameSample(time: number): void {
  if (time - lastRendererFrameSampleAt < 0.5) return;
  lastRendererFrameSampleAt = time;
  const stats = renderRuntime.getStats();
  const buildStats = rippleField.getBuildStats();
  const courseMode = isCourseMode(activePlayMode);
  const training = activePlayMode === "training"
    ? trainingRun.getPresentationSnapshot()
    : null;
  debugEvent("renderer.frameSample", "Renderer frame sample", {
    backendId: stats.backendId,
    presentationProfile: "webgl-reference",
    fieldPalette: settings.fieldPaletteId,
    resolvedFieldPalette: resolveFieldPaletteForProfile(settings.fieldPaletteId, "webgl-reference"),
    rolloutStage: RENDERER_ROLLOUT_STAGE,
    rolloutDecisionCode: rendererRolloutDecision.decisionCode,
    defaultEligible: false,
    playMode: activePlayMode ?? "none",
    raceTrackEnabled: courseMode,
    trackMaskUploaded: false,
    arenaBarrierEnabled: !courseMode,
    fieldLayoutMode: buildStats.mode === "clipped" ? "track-clipped" : "arena-full",
    culledHexCount: buildStats.culledHexCount,
    trackWallEnabled: courseMode,
    trackWallSegments: courseMode ? raceTrack.getWallSnapshot().segmentCount : 0,
    trainingEnabled: training?.enabled ?? false,
    trainingActive: training?.active ?? false,
    trainingComplete: training?.complete ?? false,
    trainingStepId: training?.stepId ?? "",
    trainingStepIndex: training?.stepIndex ?? 0,
    trainingStepCount: training?.stepCount ?? 0,
    trainingMarkerVisible: training?.marker.visible ?? false,
    drawCalls: stats.drawCalls,
    triangles: stats.triangles,
    pixelRatio: stats.pixelRatio,
    updateMs: roundMetric(lastFrameUpdateMs),
    snapshotMs: roundMetric(lastFrameSnapshotMs),
    renderMs: roundMetric(lastFrameRenderMs),
    gpuFrameMs: stats.gpuFrameMs === undefined ? null : roundMetric(stats.gpuFrameMs),
    gpuFrameSequence: stats.gpuFrameSequence ?? null,
    gpuTimerMode: stats.gpuTimerMode ?? "unavailable",
    gpuTimerErrorCount: stats.gpuTimerErrorCount ?? 0,
    ...getGamepadDiagnosticsPayload(),
    deviceLost: stats.deviceLost
  }, "debug");
}

}
