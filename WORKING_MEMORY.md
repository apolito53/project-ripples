# Working Memory

Source-based continuity reconstructed on 2026-11-07; current handoff updated
2026-11-15 for the first playable Time Trial. No earlier memory-file contents
were recovered.

Anthony chose to prioritize making a game over further effects tuning. Track
mode is now a three-lap Time Trial: three-second countdown, seven ordered
forward checkpoint crossings per lap, lap/total timing, results with splits,
quick retry, and browser-local personal bests. Select **Time Trial** on the
main menu or open `http://127.0.0.1:5183/?mode=track`. `R` retries; controller
A selects Race Again at the finish. Training and Arena remain available.

`src/timeTrial.ts` owns renderer-independent rules. Both `src/main.ts` and
`src/render/webGpuApp.ts` integrate them through their separate app loops;
`src/timeTrialPresentation.ts` shares HUD/results and setup identity. Race time
uses the pause-aware simulation clock. A course-size or speed/grip change
restarts the run and selects a separate best; visual tuning preserves the run.
The next gate is a shared neutral marker rendered by both backends. The
renderer benchmark bypasses the race so its scripted workload remains isolated.

WebGL remains the default and automatic rollout stays at zero. Explicit
WebGPU defaults to Classic 3D; Core remains supported. The main and pause menu
version pills show player-facing notes from `src/playerChangelog.ts`.

Dependencies are installed and local startup works with the available bundled
Node. `npm.cmd` is still absent on the agent shell's PATH. The isolated npm CLI
used for this checkout is
`C:/Users/apoli/.codex/tmp/project-ripples-tools/npm-11.6.2/package/bin/npm-cli.js`.
From the project root, `node <that-path> run dev` starts both services. Dev
`127.0.0.1:5183` and logs `127.0.0.1:5184` are reserved in the
[central registry](../PORT_REGISTRY.md) and running at this handoff; check their
HTTP/health responses before reuse. Preview `4183` and parity audit `4184`
remain unreserved/pending. [Logging instructions](logs/README.md) cover recent
logs; the existing retention, global error forwarding, origin restrictions,
and collector-failure visibility gaps remain in [TODO](TODO.md).

Verification: rule tests, typecheck, production build, presentation-policy,
rollout-policy, and app/logging smoke checks passed. Final stock-Chrome WebGL
and WebGPU gameplay runs completed all 24 gates at matching ticks through the
real movement controller. They verified pause, all retry paths, held-stick
results navigation, GO-boundary movement/timer synchronization, touch capture
release across retry, split/results display, persistence after reload, setup
isolation, visual-setting preservation, Training/Arena entry, and the main-menu
changelog on both backends. The automated fixture used a 100 m course and
30 m/s base speed; it is not a human playtest. Local captures and reports live
under ignored `parity-results/time-trial-smoke/`. These checks do not repeat
the historical long soaks or cross-hardware benchmark acceptance.

The next useful action is Anthony's playtest of the racing loop: course pacing,
checkpoint readability, handling, and retry flow. Do not automatically resume
the older effects backlog. See the [code map](CODEBASE_INDEX.md),
[durable decisions](CRYSTALIZED_MEMORY.md), and [tasks](TODO.md).

Pre-existing local edits in `AGENTS.md`, the README's top planning-route line,
and the untracked `SPITBALL.md` are separate work and must remain preserved.
