/** Shared, renderer-independent rules for a Track time trial. */

export interface TimeTrialPoint {
  readonly x: number;
  readonly z: number;
}

export interface TimeTrialCourse {
  samplePointAt(fraction: number): TimeTrialPoint;
  getFacingYawAt(fraction: number): number;
  getTrackWidthMeters(): number;
  getSceneUnitsPerMeter(): number;
}

export interface TimeTrialStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type TimeTrialStatus = "inactive" | "countdown" | "racing" | "finished";
export type TimeTrialStorageStatus = "available" | "unavailable" | "invalid";

export interface TimeTrialSnapshot {
  readonly status: TimeTrialStatus;
  readonly countdownSeconds: number;
  /** The current lap, numbered from one. */
  readonly lap: number;
  readonly totalLaps: number;
  /** Checkpoints already passed on the current lap. */
  readonly checkpoint: number;
  readonly totalCheckpoints: number;
  readonly elapsedSeconds: number;
  readonly lapTimesSeconds: readonly number[];
  readonly bestSeconds: number | null;
  readonly isNewBest: boolean;
  readonly storageStatus: TimeTrialStorageStatus;
}

export interface TimeTrialGate {
  readonly kind: "checkpoint" | "finish";
  /** Checkpoints are 1–7; the finish is 8. */
  readonly index: number;
  readonly fraction: number;
  readonly position: TimeTrialPoint;
  readonly facingYaw: number;
  readonly widthSceneUnits: number;
}

export interface TimeTrialEvent {
  readonly type: "start" | "checkpoint" | "lap" | "finish";
  readonly snapshot: TimeTrialSnapshot;
}

export interface TimeTrialOptions {
  /** Omit to use localStorage where available; pass null to disable it. */
  readonly storage?: TimeTrialStorage | null;
  readonly onEvent?: (event: TimeTrialEvent) => void;
}

const TOTAL_LAPS = 3;
const CHECKPOINT_COUNT = 7;
const COUNTDOWN_SECONDS = 3;
const STORAGE_VERSION = 1;
const STORAGE_PREFIX = "ripples.time-trial.v1:";
const CROSSING_ORDER_EPSILON = 1e-10;

export class TimeTrial {
  private readonly storage: TimeTrialStorage | null;
  private readonly onEvent?: (event: TimeTrialEvent) => void;
  private readonly memoryBests = new Map<string, number>();
  private status: TimeTrialStatus = "inactive";
  private countdownSeconds = 0;
  private lap = 1;
  private checkpoint = 0;
  private elapsedSeconds = 0;
  private lapStartSeconds = 0;
  private lapTimesSeconds: number[] = [];
  private bestSeconds: number | null = null;
  private isNewBest = false;
  private storageStatus: TimeTrialStorageStatus;
  private setupKey = "";
  private gates: TimeTrialGate[] = [];
  private previousPosition: TimeTrialPoint = { x: 0, z: 0 };

  constructor(options: TimeTrialOptions = {}) {
    this.storage = options.storage === undefined ? getDefaultStorage() : options.storage;
    this.storageStatus = this.storage ? "available" : "unavailable";
    this.onEvent = options.onEvent;
  }

  start(course: TimeTrialCourse, setupKey: string, playerPosition: TimeTrialPoint): void {
    if (!isPoint(playerPosition)) throw new RangeError("Time trial start position must be finite");

    const widthSceneUnits = course.getTrackWidthMeters() * course.getSceneUnitsPerMeter();
    if (!Number.isFinite(widthSceneUnits) || widthSceneUnits <= 0) {
      throw new RangeError("Time trial course width must be positive and finite");
    }

    const gates: TimeTrialGate[] = [];
    for (let index = 1; index <= CHECKPOINT_COUNT + 1; index += 1) {
      const fraction = index === CHECKPOINT_COUNT + 1 ? 0 : index / (CHECKPOINT_COUNT + 1);
      const position = course.samplePointAt(fraction);
      const facingYaw = course.getFacingYawAt(fraction);
      if (!isPoint(position) || !Number.isFinite(facingYaw)) {
        throw new RangeError("Time trial course gates must be finite");
      }
      gates.push({
        kind: index === CHECKPOINT_COUNT + 1 ? "finish" : "checkpoint",
        index,
        fraction,
        position: copyPoint(position),
        facingYaw,
        widthSceneUnits
      });
    }

    this.gates = gates;
    this.setupKey = setupKey;
    const record = this.readBest(setupKey);
    this.bestSeconds = record.bestSeconds;
    this.storageStatus = record.storageStatus;
    this.status = "countdown";
    this.countdownSeconds = COUNTDOWN_SECONDS;
    this.lap = 1;
    this.checkpoint = 0;
    this.elapsedSeconds = 0;
    this.lapStartSeconds = 0;
    this.lapTimesSeconds = [];
    this.isNewBest = false;
    this.previousPosition = copyPoint(playerPosition);
    this.emit("start");
  }

  /** Call only while playing. Pausing the caller naturally freezes the trial. */
  update(deltaSeconds: number, playerPosition: TimeTrialPoint): void {
    if ((this.status !== "countdown" && this.status !== "racing") ||
        !Number.isFinite(deltaSeconds) || deltaSeconds <= 0 || !isPoint(playerPosition)) return;

    if (this.status === "countdown") {
      const remaining = this.countdownSeconds - deltaSeconds;
      this.countdownSeconds = Math.max(0, remaining);
      // The caller locks movement during the countdown. Do not credit a gate
      // crossed before GO, even if an external force displaced the player.
      this.previousPosition = copyPoint(playerPosition);
      if (remaining > 0) return;
      this.status = "racing";
      this.elapsedSeconds = Math.max(0, -remaining);
      return;
    }

    const frameStartSeconds = this.elapsedSeconds;
    const from = this.previousPosition;
    let lastCrossing = -1;
    // A long frame can pass multiple gates. Only accept them in both gate and
    // segment order, so an earlier intersection cannot be credited afterwards.
    for (let count = 0; count < TOTAL_LAPS * (CHECKPOINT_COUNT + 1); count += 1) {
      const gate = this.gates[this.checkpoint];
      const crossing = gate && getForwardCrossing(from, playerPosition, gate);
      if (crossing === null || crossing === undefined ||
          crossing <= lastCrossing + CROSSING_ORDER_EPSILON) break;

      lastCrossing = crossing;
      this.elapsedSeconds = frameStartSeconds + deltaSeconds * crossing;
      if (gate.kind === "checkpoint") {
        this.checkpoint += 1;
        this.emit("checkpoint");
      } else {
        this.lapTimesSeconds.push(this.elapsedSeconds - this.lapStartSeconds);
        this.lapStartSeconds = this.elapsedSeconds;
        if (this.lap === TOTAL_LAPS) {
          this.status = "finished";
          this.recordBest();
          this.emit("lap");
          this.emit("finish");
          break;
        }
        this.lap += 1;
        this.checkpoint = 0;
        this.emit("lap");
      }
    }

    if (this.status === "racing") this.elapsedSeconds = frameStartSeconds + deltaSeconds;
    this.previousPosition = copyPoint(playerPosition);
  }

  reset(_reason?: string): void {
    this.status = "inactive";
    this.countdownSeconds = 0;
    this.lap = 1;
    this.checkpoint = 0;
    this.elapsedSeconds = 0;
    this.lapStartSeconds = 0;
    this.lapTimesSeconds = [];
    this.bestSeconds = null;
    this.isNewBest = false;
    this.gates = [];
  }

  getSnapshot(): TimeTrialSnapshot {
    return {
      status: this.status,
      countdownSeconds: this.countdownSeconds,
      lap: this.lap,
      totalLaps: TOTAL_LAPS,
      checkpoint: this.checkpoint,
      totalCheckpoints: CHECKPOINT_COUNT,
      elapsedSeconds: this.elapsedSeconds,
      lapTimesSeconds: [...this.lapTimesSeconds],
      bestSeconds: this.bestSeconds,
      isNewBest: this.isNewBest,
      storageStatus: this.storageStatus
    };
  }

  getNextGate(): TimeTrialGate | null {
    if (this.status !== "countdown" && this.status !== "racing") return null;
    const gate = this.gates[this.checkpoint];
    return gate ? { ...gate, position: copyPoint(gate.position) } : null;
  }

  /** The picker can preview any record without changing the active race. */
  readBest(setupKey: string): Pick<TimeTrialSnapshot, "bestSeconds" | "storageStatus"> {
    const bestSeconds = this.memoryBests.get(setupKey) ?? null;
    if (!this.storage) return { bestSeconds, storageStatus: "unavailable" };
    let record: string | null;
    try {
      record = this.storage.getItem(storageKey(setupKey));
    } catch {
      // Never overwrite an unknown record after a storage access failure.
      return { bestSeconds, storageStatus: "unavailable" };
    }
    if (record === null) return { bestSeconds, storageStatus: "available" };
    try {
      const parsed: unknown = JSON.parse(record);
      if (!isBestRecord(parsed)) return { bestSeconds, storageStatus: "invalid" };
      return {
        bestSeconds: bestSeconds === null ? parsed.bestSeconds : Math.min(bestSeconds, parsed.bestSeconds),
        storageStatus: "available"
      };
    } catch {
      return { bestSeconds, storageStatus: "invalid" };
    }
  }

  private recordBest(): void {
    this.isNewBest = this.bestSeconds === null || this.elapsedSeconds < this.bestSeconds;
    if (!this.isNewBest) return;
    this.bestSeconds = this.elapsedSeconds;
    this.memoryBests.set(this.setupKey, this.elapsedSeconds);
    if (!this.storage || this.storageStatus === "unavailable") return;
    try {
      this.storage.setItem(storageKey(this.setupKey), JSON.stringify({
        version: STORAGE_VERSION,
        bestSeconds: this.elapsedSeconds
      }));
      this.storageStatus = "available";
    } catch {
      this.storageStatus = "unavailable";
    }
  }

  private emit(type: TimeTrialEvent["type"]): void {
    this.onEvent?.({ type, snapshot: this.getSnapshot() });
  }
}

/** Format a nonnegative duration to the nearest millisecond. */
export function formatTimeTrialTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--.---";
  const milliseconds = Math.round(seconds * 1000);
  if (!Number.isSafeInteger(milliseconds)) return "--:--.---";
  const minutes = Math.floor(milliseconds / 60000);
  const remainingSeconds = Math.floor(milliseconds / 1000) % 60;
  const remainder = milliseconds % 1000;
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}.${String(remainder).padStart(3, "0")}`;
}

function getForwardCrossing(from: TimeTrialPoint, to: TimeTrialPoint, gate: TimeTrialGate): number | null {
  const forwardX = Math.sin(gate.facingYaw);
  const forwardZ = Math.cos(gate.facingYaw);
  const fromX = from.x - gate.position.x;
  const fromZ = from.z - gate.position.z;
  const toX = to.x - gate.position.x;
  const toZ = to.z - gate.position.z;
  const startDistance = fromX * forwardX + fromZ * forwardZ;
  const endDistance = toX * forwardX + toZ * forwardZ;
  if (startDistance > 0 || endDistance <= 0) return null;
  const crossing = -startDistance / (endDistance - startDistance);
  const x = fromX + (toX - fromX) * crossing;
  const z = fromZ + (toZ - fromZ) * crossing;
  const lateralDistance = Math.abs(x * forwardZ - z * forwardX);
  return lateralDistance <= gate.widthSceneUnits * 0.5 + 1e-9 ? crossing : null;
}

function isPoint(point: TimeTrialPoint): boolean {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.z);
}

function copyPoint(point: TimeTrialPoint): TimeTrialPoint {
  return { x: point.x, z: point.z };
}

function getDefaultStorage(): TimeTrialStorage | null {
  try {
    return (globalThis as { localStorage?: TimeTrialStorage }).localStorage ?? null;
  } catch {
    return null;
  }
}

function storageKey(setupKey: string): string {
  return STORAGE_PREFIX + setupKey;
}

function isBestRecord(value: unknown): value is { version: number; bestSeconds: number } {
  if (!value || typeof value !== "object") return false;
  const record = value as { version?: unknown; bestSeconds?: unknown };
  return record.version === STORAGE_VERSION && typeof record.bestSeconds === "number" &&
    Number.isFinite(record.bestSeconds) && record.bestSeconds >= 0 &&
    Number.isSafeInteger(Math.round(record.bestSeconds * 1000));
}
