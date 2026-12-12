import { CatmullRomCurve3, MathUtils, Vector3 } from "three";
import type { LabSettings } from "./labSettings";

export type TrackLayout = {
  readonly id: string;
  readonly name: string;
  readonly tip: string;
  readonly color: string;
  /** Cap the full width as a fraction of the arena radius on tight circuits. */
  readonly widthLimit?: number;
  /** Normalized x/z coordinates in driving order, starting at the finish line. */
  readonly points: readonly (readonly [number, number])[];
};

// Preserve the original spline, width and record identity for existing times,
// Training and the scripted renderer workloads.
export const RIPPLE_LOOP: TrackLayout = {
  id: "ripple-loop",
  name: "Ripple Loop",
  tip: "Carry speed through wide, sweeping turns.",
  color: "#67f6d2",
  points: [
    [0.38, -0.62], [0.66, -0.5], [0.8, -0.2], [0.76, 0.18],
    [0.55, 0.52], [0.2, 0.72], [-0.2, 0.72], [-0.56, 0.52],
    [-0.78, 0.18], [-0.74, -0.22], [-0.48, -0.55], [-0.08, -0.7]
  ]
};

export const TRACK_LAYOUTS: readonly TrackLayout[] = [
  RIPPLE_LOOP,
  {
    id: "jetstream",
    name: "Jetstream",
    tip: "Line up early and boost down the straight.",
    color: "#83c6ff",
    widthLimit: 0.32,
    points: [
      [-0.43, 0.29], [-0.03, 0.29], [0.43, 0.29], [0.66, 0.24],
      [0.79, 0.1], [0.81, -0.09], [0.72, -0.27], [0.46, -0.42],
      [-0.03, -0.56], [-0.31, -0.56], [-0.56, -0.44], [-0.74, -0.24],
      [-0.8, -0.02], [-0.73, 0.16]
    ]
  },
  {
    id: "undertow",
    name: "Undertow",
    tip: "Switch sides through the linked S-bends.",
    color: "#c9a2ff",
    widthLimit: 0.22,
    points: [
      [-0.63, -0.52], [-0.4, -0.61], [-0.18, -0.49], [0.03, -0.26],
      [0.25, -0.19], [0.48, -0.24], [0.68, -0.19], [0.79, 0.06],
      [0.71, 0.33], [0.47, 0.55], [0.21, 0.6], [-0.03, 0.47],
      [-0.22, 0.25], [-0.44, 0.17], [-0.65, 0.12], [-0.77, -0.07],
      [-0.77, -0.31]
    ]
  },
  {
    id: "switchback",
    name: "Switchback",
    tip: "Brake for the hairpins, then open up on the outer arc.",
    color: "#ff99bf",
    widthLimit: 0.18,
    points: [
      [-0.23, -0.8], [0.15, -0.84], [0.5, -0.68], [0.76, -0.4],
      [0.84, -0.12], [0.79, 0.07], [0.6, 0.12], [0.44, 0],
      [0.31, -0.24], [0.19, -0.37], [0.01, -0.37], [-0.09, -0.22],
      [-0.05, -0.05], [0.2, 0.22], [0.43, 0.44], [0.43, 0.65],
      [0.22, 0.8], [-0.09, 0.84], [-0.39, 0.74], [-0.65, 0.53],
      [-0.81, 0.24], [-0.84, -0.04], [-0.76, -0.3], [-0.54, -0.62]
    ]
  }
];

export function resolveTrackLayout(id: string | null): TrackLayout {
  return TRACK_LAYOUTS.find((layout) => layout.id === id) ?? RIPPLE_LOOP;
}

export function createTrackCurve(layout: TrackLayout, radius: number): CatmullRomCurve3 {
  return new CatmullRomCurve3(
    layout.points.map(([x, z]) => new Vector3(x * radius, 0, z * radius)),
    true,
    "centripetal"
  );
}

export function getTrackWidthMeters(layout: TrackLayout, arenaRadiusMeters: number): number {
  const arena01 = MathUtils.clamp((arenaRadiusMeters - 100) / 300, 0, 1);
  const width = MathUtils.lerp(46, 78, arena01);
  // Leave room for the inner wall even at the minimum arena size.
  return layout.widthLimit ? Math.min(width, layout.widthLimit * arenaRadiusMeters) : width;
}

/** Use the same dimensions for the menu and the race without building four fields. */
export function createTimeTrialSetupKey(settings: LabSettings, layout: TrackLayout, fieldRadius: number): string {
  return JSON.stringify([
    `${layout.id}-v1`,
    settings.arenaRadiusMeters,
    fieldRadius,
    getTrackWidthMeters(layout, settings.arenaRadiusMeters),
    fieldRadius / settings.arenaRadiusMeters,
    settings.playerSpeed.baseSpeedMetersPerSecond,
    settings.playerSpeed.boostSpeedMetersPerSecond,
    settings.surfaceGrip
  ]);
}
