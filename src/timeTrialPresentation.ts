import * as THREE from "three";
import type { RenderTrainingMarkerSnapshot } from "./render/types";
import { formatTimeTrialTime, type TimeTrialGate, type TimeTrialPoint, type TimeTrialSnapshot } from "./timeTrial";
import type { TrackLayout } from "./trackLayouts";
import { createTrackMap } from "./trackPicker";

/** One race display shared by both app loops. */
export class TimeTrialPresentation {
  readonly resultsElement: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly title: HTMLElement;
  private readonly checkpoint: HTMLElement;
  private readonly lapTime: HTMLElement;
  private readonly totalTime: HTMLElement;
  private readonly bestTime: HTMLElement;
  private readonly countdown: HTMLElement;
  private readonly countdownNumber: HTMLElement;
  private readonly announcement: HTMLElement;
  private readonly resultTitle: HTMLElement;
  private readonly resultTime: HTMLElement;
  private readonly resultBest: HTMLElement;
  private readonly splits: HTMLElement;
  private readonly retryButton: HTMLButtonElement;
  private readonly storageNote: HTMLElement;
  private mapScale = 1;
  private podDot?: SVGCircleElement;
  private gateDot?: SVGCircleElement;
  private lastGate = -1;
  private lastSplitKey = "";
  private lastAnnouncement = "";
  private resultsNavigationReady = false;

  constructor(
    readonly element: HTMLElement,
    actions: { onRetry(): void; onExit(): void; onChangeTrack(): void; signal?: AbortSignal }
  ) {
    element.innerHTML = `
      <div class="time-trial__hud">
        <div class="time-trial__map"></div>
        <div class="time-trial__heading"><h2></h2><button class="time-trial__quick-retry" type="button">Retry <kbd>R</kbd></button></div>
        <p class="time-trial__checkpoint"></p>
        <dl class="time-trial__times">
          <div><dt>Lap time</dt><dd data-trial-lap-time></dd></div>
          <div><dt>Total</dt><dd data-trial-total-time></dd></div>
          <div><dt>Personal best</dt><dd data-trial-best-time></dd></div>
        </dl>
      </div>
      <div class="time-trial__countdown" hidden><span>Get ready</span><strong></strong><small>Follow the glowing gates in order</small></div>
      <div class="time-trial__results" role="dialog" aria-modal="true" aria-labelledby="time-trial-result-title" hidden>
        <p class="time-trial__eyebrow">Time Trial · 3 laps</p>
        <h2 id="time-trial-result-title"></h2>
        <div class="time-trial__result-time"></div>
        <p class="time-trial__result-best"></p>
        <ol class="time-trial__splits" aria-label="Lap times"></ol>
        <p class="time-trial__storage-note" hidden></p>
        <div class="time-trial__actions">
          <button class="resume-button" data-trial-retry type="button">Race Again <kbd>R</kbd></button>
          <button class="secondary-menu-button" data-trial-tracks type="button">Change Track</button>
          <button class="secondary-menu-button" data-trial-exit type="button">Main Menu</button>
        </div>
        <p class="time-trial__hint">Controller: A select · Menu pause</p>
      </div>
      <p class="visually-hidden" role="status" aria-live="polite" aria-atomic="true" data-trial-announcement></p>`;
    this.hud = this.find(".time-trial__hud");
    this.title = this.find(".time-trial__heading h2");
    this.checkpoint = this.find(".time-trial__checkpoint");
    this.lapTime = this.find("[data-trial-lap-time]");
    this.totalTime = this.find("[data-trial-total-time]");
    this.bestTime = this.find("[data-trial-best-time]");
    this.countdown = this.find(".time-trial__countdown");
    this.countdownNumber = this.find(".time-trial__countdown strong");
    this.resultsElement = this.find(".time-trial__results");
    this.resultTitle = this.find("#time-trial-result-title");
    this.resultTime = this.find(".time-trial__result-time");
    this.resultBest = this.find(".time-trial__result-best");
    this.splits = this.find(".time-trial__splits");
    this.retryButton = this.find<HTMLButtonElement>("[data-trial-retry]");
    this.storageNote = this.find(".time-trial__storage-note");
    this.announcement = this.find("[data-trial-announcement]");
    const options = actions.signal ? { signal: actions.signal } : undefined;
    this.find(".time-trial__quick-retry").addEventListener("click", actions.onRetry, options);
    this.retryButton.addEventListener("click", actions.onRetry, options);
    this.find("[data-trial-tracks]").addEventListener("click", actions.onChangeTrack, options);
    this.find("[data-trial-exit]").addEventListener("click", actions.onExit, options);
  }

  setTrack(layout: TrackLayout, fieldRadius: number): void {
    this.mapScale = 100 / fieldRadius;
    this.lastGate = -1;
    this.element.style.setProperty("--track-color", layout.color);
    const map = this.find(".time-trial__map");
    map.innerHTML = createTrackMap(layout);
    this.podDot = map.querySelector<SVGCircleElement>(".track-map__pod")!;
    this.gateDot = map.querySelector<SVGCircleElement>(".track-map__gate")!;
    this.setText(this.find(".time-trial__countdown span"), layout.name);
    this.setText(this.find(".time-trial__eyebrow"), `${layout.name} · 3 laps`);
  }

  update(
    snapshot: TimeTrialSnapshot, visible: boolean, paused: boolean,
    player: TimeTrialPoint, gate: TimeTrialGate | null
  ): void {
    this.element.hidden = !visible || snapshot.status === "inactive";
    const finished = snapshot.status === "finished";
    const resultsWereHidden = this.resultsElement.hidden;
    this.hud.hidden = finished || paused;
    this.countdown.hidden = snapshot.status !== "countdown" || paused;
    this.resultsElement.hidden = !visible || !finished || paused;
    if (this.resultsElement.hidden) this.resultsNavigationReady = false;
    if (this.element.hidden) return;

    if (this.podDot && this.gateDot && gate && !paused) {
      this.moveDot(this.podDot, player);
      if (this.lastGate !== gate.index) {
        this.moveDot(this.gateDot, gate.position);
        this.lastGate = gate.index;
      }
    }

    const currentLapTime = snapshot.elapsedSeconds - snapshot.lapTimesSeconds.reduce((sum, lap) => sum + lap, 0);
    this.setText(this.title, `Lap ${snapshot.lap} / ${snapshot.totalLaps}`);
    const nextGateText = snapshot.checkpoint === snapshot.totalCheckpoints
      ? "Next: finish line"
      : `Next: checkpoint ${snapshot.checkpoint + 1} / ${snapshot.totalCheckpoints}`;
    this.setText(this.checkpoint, nextGateText);
    this.setText(this.lapTime, formatTimeTrialTime(currentLapTime));
    this.setText(this.totalTime, formatTimeTrialTime(snapshot.elapsedSeconds));
    this.setText(this.bestTime, snapshot.bestSeconds === null ? "—" : formatTimeTrialTime(snapshot.bestSeconds));
    const countdownText = String(Math.max(1, Math.ceil(snapshot.countdownSeconds)));
    this.setText(this.countdownNumber, countdownText);

    const message = finished
      ? `${snapshot.isNewBest ? "New personal best!" : "Trial complete."} ${formatTimeTrialTime(snapshot.elapsedSeconds)}`
      : snapshot.status === "countdown"
        ? `Get ready. ${countdownText}`
        : `Lap ${snapshot.lap} of ${snapshot.totalLaps}. ${nextGateText}.`;
    if (message !== this.lastAnnouncement) {
      this.lastAnnouncement = message;
      this.setText(this.announcement, message);
    }

    if (!finished) return;
    this.setText(this.resultTitle, snapshot.isNewBest ? "New Personal Best" : "Trial Complete");
    this.setText(this.resultTime, formatTimeTrialTime(snapshot.elapsedSeconds));
    this.setText(this.resultBest, snapshot.bestSeconds === null
      ? "Your first recorded run"
      : `Personal best · ${formatTimeTrialTime(snapshot.bestSeconds)}`);
    const splitKey = snapshot.lapTimesSeconds.join(":");
    if (splitKey !== this.lastSplitKey) {
      this.lastSplitKey = splitKey;
      this.splits.replaceChildren(...snapshot.lapTimesSeconds.map((time, index) => {
        const item = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = `Lap ${index + 1}`;
        const value = document.createElement("strong");
        value.textContent = formatTimeTrialTime(time);
        item.append(label, value);
        return item;
      }));
    }
    this.storageNote.hidden = snapshot.storageStatus === "available";
    this.setText(this.storageNote, "Personal best is available for this visit. Browser storage could not save it.");
    if (resultsWereHidden && !this.resultsElement.hidden) this.retryButton.focus({ preventScroll: true });
  }

  allowResultsNavigation(stickMagnitude: number): boolean {
    // A held steering stick must not move focus as soon as the finish opens.
    // Confirm stays immediately available; only directional menu input waits.
    if (stickMagnitude <= 0.2) this.resultsNavigationReady = true;
    return this.resultsNavigationReady;
  }

  private moveDot(dot: SVGCircleElement, point: TimeTrialPoint): void {
    dot.setAttribute("cx", (point.x * this.mapScale).toFixed(1));
    dot.setAttribute("cy", (point.z * this.mapScale).toFixed(1));
  }

  private find<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = this.element.querySelector<T>(selector);
    if (!element) throw new Error(`Missing Time Trial display element: ${selector}`);
    return element;
  }

  private setText(element: HTMLElement, text: string): void {
    if (element.textContent !== text) element.textContent = text;
  }
}

export function createTimeTrialMarkerSnapshot(
  gate: TimeTrialGate | null,
  sampleHeight: (x: number, z: number) => number
): RenderTrainingMarkerSnapshot | undefined {
  if (!gate) return undefined;
  return {
    visible: true,
    position: { x: gate.position.x, y: sampleHeight(gate.position.x, gate.position.z) + 0.18, z: gate.position.z },
    facingYawRadians: gate.facingYaw,
    halfWidth: gate.widthSceneUnits * 0.5,
    postHeight: 5.6,
    postWidth: 0.32,
    beamY: 5.25,
    beamThickness: 0.28,
    beamDepth: 0.4,
    glowWidth: gate.widthSceneUnits,
    glowHeight: 4.9
  };
}

/** The WebGL counterpart to the neutral gate drawn by the WebGPU marker pass. */
export class TimeTrialWorldMarker {
  private readonly object = new THREE.Group();
  private readonly postMaterial = new THREE.MeshBasicMaterial({ color: 0x42ffd8, transparent: true, opacity: 0.8 });
  private readonly beamMaterial = new THREE.MeshBasicMaterial({ color: 0xff65cf, transparent: true, opacity: 0.8 });
  private readonly glowMaterial = new THREE.MeshBasicMaterial({
    color: 0x42ffd8, transparent: true, opacity: 0.055, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
  });
  private readonly geometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly left = new THREE.Mesh(this.geometry, this.postMaterial);
  private readonly right = new THREE.Mesh(this.geometry, this.postMaterial);
  private readonly beam = new THREE.Mesh(this.geometry, this.beamMaterial);
  private readonly glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.glowMaterial);

  constructor(scene: THREE.Scene) {
    this.object.name = "Time Trial next gate";
    this.object.add(this.left, this.right, this.beam, this.glow);
    this.object.visible = false;
    scene.add(this.object);
  }

  update(marker: RenderTrainingMarkerSnapshot | undefined, time: number): void {
    this.object.visible = marker?.visible ?? false;
    if (!marker) return;
    this.object.position.set(marker.position.x, marker.position.y, marker.position.z);
    this.object.rotation.y = marker.facingYawRadians;
    this.left.position.set(-marker.halfWidth, marker.postHeight * 0.5, 0);
    this.right.position.set(marker.halfWidth, marker.postHeight * 0.5, 0);
    this.left.scale.set(marker.postWidth, marker.postHeight, marker.postWidth);
    this.right.scale.copy(this.left.scale);
    this.beam.position.set(0, marker.beamY, 0);
    this.beam.scale.set(marker.halfWidth * 2, marker.beamThickness, marker.beamDepth);
    this.glow.position.set(0, marker.glowHeight * 0.5, 0);
    this.glow.scale.set(marker.glowWidth, marker.glowHeight, 1);
    this.postMaterial.opacity = 0.74 + Math.sin(time * 2.3) * 0.1;
  }
}
