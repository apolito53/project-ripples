# Working Memory

Reconstructed from surviving source on 2026-11-07. No earlier memory files
were recovered. Handoff updated 2026-12-11.

The original Time Trial felt good in play. Anthony asked for more tracks,
so handling and the three-lap rules are unchanged. Choose **Time Trial** at
`http://127.0.0.1:5183/` for Ripple Loop, Jetstream, Undertow and Switchback.
The picker shows maps, lap lengths and separate personal bests. The HUD map
shows the pod in white and the next gate in pink. **Change Track** returns
to the picker from results. [Startup modes](README.md#startup-modes) lists
direct links and controls. WebGL remains the default. Use `?renderer=webgpu`
for Classic 3D.

Start with `src/trackLayouts.ts` for splines, width limits and record keys,
`src/trackPicker.ts` for selection and maps, and `src/raceTrack.ts` for
gameplay geometry. Both app loops share `src/timeTrial.ts` and
`src/timeTrialPresentation.ts`. Local `timeTrial.*` events include `trackId`
and `backendId`. Exclude URLs with `smokeRun=` when reading playtest results.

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

The validation steps passed individually via the isolated CLI because nested
`npm` commands need a PATH entry. Time Trial rule and geometry checks plus
both renderer smokes passed. Headless Chrome with simulated gamepad input
finished all four tracks at matching times and ticks on WebGL and WebGPU
(100 m arena radius, 30 m/s base speed). Checked independent records, legacy
key compatibility, retry, pause, touch reset, focus with a held stick, phone
layouts and a Switchback renderer round trip. Local reports and captures live
under ignored `parity-results/time-trial-smoke/`.

Next useful feedback is how the three new layouts drive at normal settings.
Keep the focus on gameplay. See the [code map](CODEBASE_INDEX.md),
[durable decisions](CRYSTALIZED_MEMORY.md), and [tasks](TODO.md).

Pre-existing local edits in `AGENTS.md`, the README's top planning-route line,
and the untracked `SPITBALL.md` are separate work and must remain preserved.
