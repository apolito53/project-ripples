# TODO

Prioritized work for the standalone ripple-field visual lab. Keep this file for
concrete follow-ups that we actually intend to revisit.

## Resume On This Machine

- Dependencies and local startup are restored. `npm.cmd` is still absent on
  the agent shell's PATH; the isolated npm CLI and launch command are recorded
  in [WORKING_MEMORY](WORKING_MEMORY.md). Recheck service health before reuse.
- Dev `5183` and logs `5184` are reserved in the [central registry](../PORT_REGISTRY.md).
  Preview/benchmark `4183` and parity audit `4184` remain unreserved/pending;
  reconcile live listeners and OS exclusions before starting those services.
- Finish the existing local logger against the workspace standard, then verify
  an emitted browser error through collection and retrieval, including a
  receiver-unavailable case. Source inspection found daily JSONL appends without
  disk retention/rotation, wildcard CORS, silently discarded fetch failures,
  and no global `error`/`unhandledrejection` forwarding in `src/`.
  Reuse `src/debugLog.ts` and `scripts/debug-log-server.mjs`: their existing
  browser/server buffers and request-size caps are bounded, and the receiver
  already exposes health, tail, events, and summary endpoints. Restrict local
  origins, bound disk retention, add the missing error coverage and visible
  nonblocking failure status, and document/verify the resulting behavior.

## Current Gameplay

- Playtest the first three-lap Time Trial with Anthony. Assess checkpoint
  readability, course pacing, retry flow, and handling before choosing the next
  game mechanic. The initial loop includes countdown, ordered directional
  gates, lap splits, results, and setup-scoped personal bests on both backends.

## High Priority

- Close the remaining Classic renderer presentation audit without erasing
  WebGPU Core.
  The fixed-tick Arena/Track/Training audit now proves matching semantic state
  and records paired captures under `parity-results/`, while the tracked matrix
  in `devlog/renderer-parity/README.md` separates intentional Core differences
  from Classic parity suspects. Classic now uses true top-and-six-side prism
  geometry, profile-specific lighting/height response, and is the forced-WebGPU
  default; Core remains selectable in place. The expanded closure audit now
  covers Clean jump/Echo/collection, Training advancement/completion, Meltdown
  grazing cameras, every skybox quadrant/below-horizon view, and Track wake
  persistence with exact named-stream particle state. Resolve particle depth,
  skybox/fog, Echo field response, arena curtain,
  stage-floor/fixture, light/shadow, and output-transform decisions in Classic.

- Repeat the accepted `renderer-benchmark-v3-classic-3d-tiles` package on at
  least one integrated/lower-power GPU and one older or different-vendor
  discrete GPU. The clean RTX 4070 Ti Classic baseline is tracked under
  `devlog/benchmark-baselines/rtx-4070-ti-2026-07-14-efda975/`: all 56 samples,
  28 semantic pairs, stock modes, and the 120-second soak passed. Pretty and
  Showoff stayed refresh-capped; the strict Meltdown stability tier was 1, while
  tier 4 still ran about 2.55x faster than WebGL. The clean v2 Core baseline
  remains historical, intentionally incompatible evidence under
  `devlog/benchmark-baselines/rtx-4070-ti-2026-07-12-73df45e/`; the old July 11
  dirty pre-column-stagger result remains superseded.
  Stage 0 keeps `auto` on WebGL and `defaultEligible=false` while those artifacts
  establish cross-adapter confidence. The pause-menu renderer switch now proves
  one-shot same-mode/settings handoff in both directions; reuse that transition
  seam for startup fallback/runtime-loss recovery before considering a 5%
  allowlisted cohort.

- Extend the racing-game prototype after the first Time Trial playtest.
  First pass now has a wide non-crossing track ribbon inside the arena with
  bright glowing walls, heavy off-track dimming, track-scoped Echo placement,
  slide-and-bleed containment, a startup Training/Track/Arena split, track-only
  hex culling, hidden circular-arena shell visuals, and independent Track radius
  / hex-size tuning. Training Run now teaches the current handling kit before
  free driving. The first Time Trial now supplies checkpoint/lap structure,
  timing, saved personal bests, and quick retry. Dedicated track design tooling
  remains a later possibility; current work prioritizes the playable loop over
  further effects tuning.
- Continue replacing brute-force particle density with more deliberate effects.
  Echo detonations now have a first layered poof-disc/glitter pass, but the
  broader particle system still needs a real split between sparkle mass, haze,
  and shader/procedural density.
- Make particle buffer uploads less blunt.
  First pass: continuous aura/wake emission now throttles as the resident buffer
  fills, and static color/twinkle/cloudiness attributes upload only dirty slot
  ranges. Remaining work: dynamic position/alpha/size attributes still update
  broadly every frame, so investigate packed/interleaved buffers or a more
  GPU-driven particle state path before raising budgets again.
- Add a proper arena edge treatment.
  The cube field now fills the circular arena and the player is clamped inside
  it, but the boundary could use a visible rim, edge fade, collision feedback,
  or pulse shimmer so it feels intentional instead of invisible.
- Decide how this lab plugs into `voxel-sandbox-engine`.
  Keep this project standalone for now. Later, harvest visual patterns, shader
  tricks, or control ideas instead of merging the lab directly into the engine.

## Medium Priority

- Add a mobile browser presentation pass.
  Include a user-triggered fullscreen button for Android/compatible browsers,
  PWA manifest support for installed-app mode, iOS home-screen metadata, and
  `100dvh`/safe-area CSS so normal browser tabs use as much screen as the
  platform allows.
- Make mobile fullscreen state visible and honest.
  If `requestFullscreen()` is available, expose a clear tap target. If the
  browser cannot enter fullscreen, show a small non-intrusive hint that
  installing/adding to the home screen is the better path.
- Add browser-test hooks for pointer lock, camera orbit, and arena boundary
  behavior.
- Clean up quality presets after the fixed-radius arena change so each mode has
  a clear performance story.
- Split bloom/haze from visible glitter so the player can have atmosphere
  without becoming a glowing blob.
- Improve pulse interaction design: charged pulses, pulse cooldown feel,
  movement-speed influence, and clearer impact timing.
- Add a camera preset or screenshot mode for comparing visual changes quickly.

## Done / Recent Decisions

- Added a pause-menu WebGL/WebGPU segmented control backed by a controlled
  document reload. A versioned one-shot session handoff preserves the active
  mode, renderer-neutral settings, diagnostics visibility, and paused state;
  dedicated browser coverage proves WebGL -> WebGPU -> WebGL restoration while
  Stage-0 `auto` remains WebGL.
- Added named renderer-neutral particle and Echo gameplay streams, exact
  canonical particle-state digests, a reusable deterministic gamepad fixture
  harness, and the exhaustive `audit:render:parity:closure` evidence matrix.
- Integrated main's standard-mapped controller behavior into forced WebGPU and
  added one deterministic Playwright contract for WebGL/WebGPU menu navigation,
  Training alternatives, movement, camera, boost, brake, strafe, pulse, jump,
  sensitivity, diagnostics, and haptic requests. Physical mapping and motor
  output still need one real-controller Chrome acceptance pass.
- Added shared pause-menu category tabs and a renderer-neutral field-palette
  selector. Style Default follows each presentation profile, while Legacy Neon
  deliberately restores color without restoring the retired WebGPU pulse
  lifecycle.
- Added the default Classic WebGPU profile with procedural 3D hex prisms,
  animated tile thickness, real side-face lighting, query/storage/menu policy,
  live session-preserving profile switches, and dedicated browser/parity checks.
- Aligned both WebGPU field styles with WebGL's complete pulse lifecycle:
  source and wake transfer,
  immediate player body wake, pulse-light/shadow fading, late wake settling, and
  per-source expiry. Core keeps its minimalist geometry and additive pulse
  proxy, but no longer amplifies wake displacement or leaves an elevated shelf
  behind the traveling crest. The parity audit records early, middle, late, and
  post-expiry evidence for both field styles.
- Restored the WebGL field's spatial fixture reflections in WebGPU by carrying
  the real cyan key/magenta rim spotlight geometry through the neutral lighting
  snapshot and evaluating the field's MeshStandard metalness/roughness response
  per tile face. Browser checks now require the packed fixture-light contract.
- Preserved the minimalist WebGPU art direction as selectable `core` and added a deterministic fixed-tick
  renderer presentation audit with state matching, repeatability checks, paired
  captures, image metrics, and amplified diffs.
- Restored WebGL/Classic's contact-gated idle pressure trough, animated rim, and
  local glow in Core without replacing its flat-cap material, then added a
  stationary two-phase browser fixture that separates the local response from
  Core's global material shimmer.
- Filled the circular arena with cubes instead of stopping the field at a square
  patch.
- Clamped the player avatar inside the same circular arena used by the cube
  field.
- Capped particle budgets back to the x10 Meltdown scale after the x100 stress
  pass became too brute-force for the intended sparkle-cloud look.
- Published the standalone project to GitHub as `project-ripples`.
- Added a small `F2`/pause-menu performance overlay with frame timing, render
  pressure, active particles, resident budgets, wave-source pressure, pixel
  ratio, bloom state, and quality preset.
- Pooled Echo collection burst meshes/materials/shard buffers so pickup effects
  reset resident resources instead of allocating and disposing burst geometry
  during gameplay.
- Added the first wide race-track ribbon inside the arena, with glowing
  containment walls, off-track dimming, and Echo placement moved onto the course.
- Added a traditional startup main menu that starts either the full Arena
  sandbox or the constrained Track prototype instead of loading directly into
  gameplay.
- Added track-only hex placement clipping so Track mode skips off-course hexes,
  while Arena mode still renders the full circular field.
- Hid the circular arena floor/barrier in Track mode, lifted the full-disc
  radius/hex-size coupling there, and reseeded Echoes after play-area rebuilds.
- Added Training Run as a guided startup mode with a compact objective HUD,
  read-only control telemetry, scripted Echo pickup, and course-wall lesson.
- Added first-class standard-mapped gamepad support for gameplay, camera orbit,
  analog boost, pulses, jumping, zoom, menu navigation, controller-aware
  Training prompts, sparse diagnostics, and restrained haptic feedback.
- Refined the gamepad driving model with camera-relative analog movement,
  right-stick camera priority and facing snap, B-button braking, independent
  bumper strafing, held menu-control repeat, gentler camera return, and separate
  left/right stick sensitivity controls.
