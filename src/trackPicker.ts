import { GAMEPAD_BUTTON, type GamepadInput } from "./gamepadInput";
import { getArenaRadiusSceneUnits, type LabSettings } from "./labSettings";
import { formatTimeTrialTime, type TimeTrial } from "./timeTrial";
import { createTimeTrialSetupKey, createTrackCurve, resolveTrackLayout, TRACK_LAYOUTS, type TrackLayout } from "./trackLayouts";

/** The picker and the live map use the same x/z projection as the course. */
export function createTrackMap(layout: TrackLayout): string {
  const curve = createTrackCurve(layout, 100);
  const line = curve.getSpacedPoints(160).map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(" ");
  const start = curve.getPointAt(0);
  const tangent = curve.getTangentAt(0);
  const angle = Math.atan2(tangent.z, tangent.x) * 180 / Math.PI;
  return `<svg class="track-map" viewBox="-110 -110 220 220" aria-hidden="true">
    <polygon class="track-map__road" points="${line}" />
    <polygon class="track-map__line" points="${line}" />
    <path class="track-map__start" d="M 12 0 L -10 -10 L -6 0 L -10 10 Z"
      transform="translate(${start.x} ${start.z}) rotate(${angle})" />
    <circle class="track-map__gate" r="10" />
    <circle class="track-map__pod" r="10" />
  </svg>`;
}

export class TrackPicker {
  private readonly panel: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly menuContent: HTMLElement;
  private readonly startButton: HTMLButtonElement;
  private readonly buttons: HTMLButtonElement[];
  private selectedLayout = resolveTrackLayout(new URLSearchParams(window.location.search).get("track"));
  private navigationReady = false;

  constructor(
    mainMenu: HTMLElement,
    private readonly settings: LabSettings,
    private readonly trial: TimeTrial,
    onStart: () => void,
    signal?: AbortSignal
  ) {
    this.panel = mainMenu.querySelector<HTMLElement>(".track-picker")!;
    this.grid = this.panel.querySelector<HTMLElement>(".track-picker__tracks")!;
    this.menuContent = mainMenu.querySelector<HTMLElement>(".main-menu__content")!;
    this.startButton = mainMenu.querySelector<HTMLButtonElement>("#start-track-button")!;
    this.startButton.addEventListener("click", () => this.open(), { signal });
    this.panel.querySelector(".track-picker__back")!.addEventListener("click", () => this.close(), { signal });
    this.buttons = TRACK_LAYOUTS.map((layout, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "track-card";
      button.dataset.trackId = layout.id;
      button.style.setProperty("--track-color", layout.color);
      button.innerHTML = `
        <span class="track-card__map">${createTrackMap(layout)}</span>
        <span class="track-card__info">
          <span class="track-card__meta">0${index + 1} &nbsp; / &nbsp; <span data-distance></span> per lap</span>
          <strong>${layout.name}</strong>
          <span class="track-card__tip">${layout.tip}</span>
          <span class="track-card__best">Best <b></b></span>
        </span>`;
      button.addEventListener("click", () => {
        this.selectedLayout = layout;
        // Renderer switches copy the current URL, including this selection.
        const url = new URL(window.location.href);
        url.searchParams.set("track", layout.id);
        if (url.searchParams.has("mode")) url.searchParams.set("mode", "track");
        window.history.replaceState(window.history.state, "", url);
        this.close(false);
        onStart();
      }, { signal });
      return button;
    });
    this.grid.replaceChildren(...this.buttons);
    this.panel.addEventListener("keydown", (event) => {
      const x = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
      const y = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
      if (!x && !y) return;
      event.preventDefault();
      this.navigate(x, y);
    }, { signal });
  }

  get selected(): TrackLayout {
    return this.selectedLayout;
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  open(): void {
    const radius = this.settings.arenaRadiusMeters;
    this.buttons.forEach((button, index) => {
      const layout = TRACK_LAYOUTS[index];
      const key = createTimeTrialSetupKey(this.settings, layout, getArenaRadiusSceneUnits(radius));
      const { bestSeconds } = this.trial.readBest(key);
      button.querySelector("b")!.textContent = bestSeconds === null ? "—" : formatTimeTrialTime(bestSeconds);
      const meters = Math.round(createTrackCurve(layout, radius).getLength());
      button.querySelector("[data-distance]")!.textContent = `${meters} m`;
    });
    this.menuContent.hidden = true;
    this.panel.hidden = false;
    this.navigationReady = false;
    this.buttons[TRACK_LAYOUTS.indexOf(this.selectedLayout)].focus();
  }

  close(restoreFocus = true): void {
    this.panel.hidden = true;
    this.menuContent.hidden = false;
    if (restoreFocus) this.startButton.focus();
  }

  handleGamepad(gamepad: GamepadInput): void {
    if (gamepad.consumePress(GAMEPAD_BUTTON.secondary)) {
      this.close();
      return;
    }
    // The driver may still be steering when Change Track opens after a finish.
    if (gamepad.getState().leftStick.magnitude <= 0.2) this.navigationReady = true;
    if (this.navigationReady) {
      const x = Number(gamepad.consumeNavigation("right")) - Number(gamepad.consumeNavigation("left"));
      const y = Number(gamepad.consumeNavigation("down")) - Number(gamepad.consumeNavigation("up"));
      if (x || y) this.navigate(x, y);
    }
    if (gamepad.consumePress(GAMEPAD_BUTTON.primary)) {
      const focused = document.activeElement;
      const target = focused instanceof HTMLButtonElement && this.panel.contains(focused)
        ? focused : this.buttons[TRACK_LAYOUTS.indexOf(this.selectedLayout)];
      target.click();
      gamepad.playHaptic({ durationMs: 62, strongMagnitude: 0.05, weakMagnitude: 0.18 });
    }
  }

  private navigate(x: number, y: number): void {
    const current = this.buttons.findIndex((button) => button === document.activeElement);
    const columns = getComputedStyle(this.grid).gridTemplateColumns.split(" ").length;
    const step = x || y * columns;
    const count = this.buttons.length;
    const next = current < 0 ? 0 : (current + step + count) % count;
    this.buttons[next].focus();
  }
}
